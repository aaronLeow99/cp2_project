"""Profile API, host placeholder and authorized media."""

import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, timezone
from io import BytesIO
from pathlib import Path
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from PIL.WebPImagePlugin import WebPImageFile
from sqlalchemy import delete, event, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.checkin.models import AttendanceLabel
from gatherx.modules.media.storage import LocalStorage
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User, UsernameHistory, UserSettings
from gatherx.modules.users.schemas import ProfileMediaKind
from gatherx.worker.dispatch import drain_outbox

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
TABLETOP_GAMES = UUID("3a1bae8a-1a2d-4098-93e9-a24e0de77ed6")
SPORTS = UUID("6a1f6a4b-f2aa-4712-8d23-d405e03c7266")
# Every activity gets its own day, so one user's bookings never overlap.
SOON = datetime.now(UTC).replace(hour=10, minute=0, second=0, microsecond=0) + timedelta(days=30)
HIDDEN = {"error": {"code": "PROFILE_NOT_FOUND", "message": "Profile not found"}}


@dataclass
class World:
    client: TestClient
    key: str
    users: list[UUID] = field(default_factory=list)
    activities: list[UUID] = field(default_factory=list)
    venue_id: UUID = field(default_factory=uuid4)
    days: int = 0

    def headers(self, user_id: UUID) -> dict[str, str]:
        token = issue_access_token(user_id, self.key, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def user(
        self,
        *,
        name: str = "Profile Fixture",
        visibility: str | None = None,
        status: str = "active",
        area: str | None = None,
        location: str | None = None,
    ) -> tuple[UUID, str]:
        user_id = uuid4()
        username = f"u{user_id.hex[:12]}"
        with Session(get_engine()) as session, session.begin():
            area_id, location_id = (
                session.scalars(select(Region.id).where(Region.code == code)).one()
                if code
                else None
                for code in (area, location)
            )
            session.add(
                User(
                    id=user_id,
                    email=f"{user_id}@example.com",
                    password_hash="fixture",
                    display_name=name,
                    username=username,
                    bio="Plays on weeknights",
                    account_status=status,
                    email_verified_at=datetime.now(UTC),
                    home_area_id=area_id,
                    profile_location_id=location_id,
                )
            )
            session.flush()
            if visibility is not None:
                session.add(UserSettings(user_id=user_id, profile_visibility=visibility))
        self.users.append(user_id)
        return user_id, username

    def gave_up(self, user_id: UUID, *, days_ago: float) -> str:
        """A username this account changed away from."""
        old = f"o{uuid4().hex[:12]}"
        with Session(get_engine()) as session, session.begin():
            session.add(
                UsernameHistory(
                    old_username=old,
                    user_id=user_id,
                    changed_at=datetime.now(UTC) - timedelta(days=days_ago),
                )
            )
        return old

    def activity(
        self,
        host: UUID,
        *,
        days_ago: int | None = None,
        start: datetime | None = None,
        title: str = "Weeknight doubles",
        category: UUID = TABLETOP_GAMES,
        visibility: str = "public",
        status: str = "published",
    ) -> Activity:
        self.days += 1
        if start is None:
            start = (
                datetime.now(UTC).replace(hour=10, minute=0, second=0, microsecond=0)
                - timedelta(days=days_ago, minutes=self.days)
                if days_ago is not None
                else SOON + timedelta(days=self.days)
            )
        with Session(get_engine(), expire_on_commit=False) as session, session.begin():
            if session.get(Venue, self.venue_id) is None:
                area_id = session.scalars(
                    select(Region.id).where(Region.code == "my-sgr-petaling-jaya")
                ).one()
                session.add(
                    Venue(
                        id=self.venue_id,
                        name=f"Profile hall {self.venue_id}",
                        address="Jalan SS 2/24, Petaling Jaya",
                        area_id=area_id,
                        location="SRID=4326;POINT(101.62 3.11)",
                    )
                )
                session.flush()
            activity = Activity(
                id=uuid4(),
                organiser_id=host,
                category_id=category,
                venue_id=self.venue_id,
                title=title,
                description="",
                time_range=Range(start, start + timedelta(hours=2)),
                min_players=2,
                max_players=8,
                waitlist_capacity=4,
                fee_minor_units=0,
                status=status,
                visibility=visibility,
            )
            session.add(activity)
        self.activities.append(activity.id)
        self.book(activity, host, "confirmed", organiser=True)
        return activity

    def book(
        self,
        activity: Activity,
        user_id: UUID,
        status: str = "confirmed",
        *,
        organiser: bool = False,
        reason: str | None = None,
        cancelled_at: datetime | None = None,
        label: str | None = None,
        source: str = "organiser",
    ) -> UUID:
        rsvp_id = uuid4()
        with Session(get_engine()) as session, session.begin():
            session.add(
                Rsvp(
                    id=rsvp_id,
                    activity_id=activity.id,
                    user_id=user_id,
                    status=status,
                    is_organiser=organiser,
                    time_range=activity.time_range,
                    confirmed_at=(
                        activity.starts_at - timedelta(days=1)
                        if cancelled_at is not None
                        else datetime.now(UTC)
                        if status == "confirmed"
                        else None
                    ),
                    cancelled_at=cancelled_at,
                    cancellation_reason=reason,
                    offer_expires_at=(
                        datetime.now(UTC) + timedelta(hours=1) if status == "offered" else None
                    ),
                )
            )
            session.flush()
            if label is not None:
                session.add(
                    AttendanceLabel(
                        id=uuid4(),
                        rsvp_id=rsvp_id,
                        label=label,
                        label_version=1,
                        source=source,
                        verified_at=datetime.now(UTC),
                        created_at=datetime.now(UTC),
                    )
                )
        return rsvp_id

    def get(
        self, path: str, viewer: UUID | None = None, **params: object
    ) -> tuple[int, dict[str, object]]:
        headers = self.headers(viewer) if viewer else {}
        response = self.client.get(f"/api/v1{path}", headers=headers, params=params)
        return response.status_code, response.json()


@pytest.fixture
def world() -> Iterator[World]:
    key = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: key
    with TestClient(app) as client:
        state = World(client, key)
        try:
            yield state
        finally:
            app.dependency_overrides.pop(get_signing_key)
            with Session(get_engine()) as session, session.begin():
                ids = {"ids": state.activities}
                for statement in (
                    "DELETE FROM chat_user_state WHERE activity_id = ANY(:ids)",
                    "DELETE FROM chat_messages WHERE activity_id = ANY(:ids)",
                    "DELETE FROM notifications WHERE user_id = ANY(:users)",
                    "DELETE FROM attendance_labels WHERE rsvp_id IN "
                    "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))",
                    # A host correction through the API also records an attendance event.
                    "DELETE FROM attendance_events WHERE rsvp_id IN "
                    "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))",
                    "DELETE FROM rsvp_status_history WHERE rsvp_id IN "
                    "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))",
                    "DELETE FROM rsvps WHERE activity_id = ANY(:ids)",
                    "DELETE FROM outbox_events WHERE aggregate_id = ANY(:ids)",
                ):
                    session.execute(text(statement), {**ids, "users": state.users})
                session.execute(delete(Activity).where(Activity.id.in_(state.activities)))
                session.execute(delete(Venue).where(Venue.id == state.venue_id))
                session.execute(delete(User).where(User.id.in_(state.users)))


def _without_request_id(body: dict[str, object]) -> dict[str, object]:
    error = body["error"]
    assert isinstance(error, dict)
    return {"error": {key: value for key, value in error.items() if key != "request_id"}}


def _titles(page: dict[str, object]) -> list[object]:
    items = page["items"]
    assert isinstance(items, list)
    return [item["title"] for item in items]


# Visibility gate

OPEN = {
    ("everyone", "self"),
    ("everyone", "member"),
    ("everyone", "other"),
    ("everyone", "anonymous"),
    ("members", "self"),
    ("members", "member"),
    ("private", "self"),
}


@pytest.mark.parametrize("visibility", ["everyone", "members", "private"])
@pytest.mark.parametrize("viewer_kind", ["self", "member", "other", "anonymous"])
@pytest.mark.parametrize("endpoint", ["", "/stats", "/history"])
def test_each_visibility_opens_for_the_viewers_it_allows(
    world: World, visibility: str, viewer_kind: str, endpoint: str
) -> None:
    owner, name = world.user(visibility=visibility)
    mate, _ = world.user()
    stranger, _ = world.user()
    activity = world.activity(owner, days_ago=3)
    world.book(activity, mate)
    viewer = {"self": owner, "member": mate, "other": stranger, "anonymous": None}[viewer_kind]

    status, body = world.get(f"/users/{name}{endpoint}", viewer)

    if (visibility, viewer_kind) in OPEN:
        assert status == 200, body
        assert "email" not in body
    else:
        assert status == 404
        assert _without_request_id(body) == HIDDEN

    # D-39: for 90 days a former username answers the same, with the current one in the header.
    old = world.gave_up(owner, days_ago=89.99)
    old_status, old_body = world.get(f"/users/{old.upper()}{endpoint}", viewer)
    assert old_status == status
    assert old_body == body if status == 200 else _without_request_id(old_body) == HIDDEN


def test_a_hidden_unknown_and_deactivated_profile_answer_the_same(world: World) -> None:
    hidden, hidden_name = world.user(visibility="private")
    gone, gone_name = world.user(status="deactivated")
    renamed, _ = world.user()
    stranger, _ = world.user()
    names = (
        hidden_name,
        gone_name,
        "nobody_here",
        world.gave_up(hidden, days_ago=1),
        world.gave_up(gone, days_ago=1),
        world.gave_up(renamed, days_ago=90),
    )
    for name in names:
        for path in ("", "/stats", "/history"):
            status, body = world.get(f"/users/{name}{path}", stranger)
            assert (status, _without_request_id(body)) == (404, HIDDEN), (name, path)


def test_the_badge_list_is_gone(world: World) -> None:
    """ADR 0026: no badges, so there is no route for them, even for the owner."""
    owner, name = world.user()
    status, _ = world.get(f"/users/{name}/badges", owner)
    assert status == 404


def test_the_header_shows_public_fields_and_the_owner_alone_sees_the_setting(
    world: World,
) -> None:
    owner, name = world.user(name="Aina Binti Ali", area="my-sgr-petaling-jaya")
    stranger, _ = world.user()

    status, mine = world.get(f"/users/{name.upper()}", owner)
    _, theirs = world.get(f"/users/{name}", stranger)
    _, public = world.get(f"/users/{name}")

    assert status == 200
    assert mine["display_name"] == "Aina Binti Ali"
    assert mine["relation"] == "self" and mine["profile_visibility"] == "everyone"
    assert theirs["relation"] == "other" and theirs["profile_visibility"] is None
    assert public["relation"] == "anonymous"
    for body in (mine, theirs, public):
        assert body["home_area_name"] == "Petaling Jaya"
        assert body["bio"] == "Plays on weeknights"
        assert body["avatar_url"] is None and body["banner_url"] is None
        assert set(body) == {
            "username",
            "display_name",
            "bio",
            "avatar_url",
            "banner_url",
            "member_since",
            "home_area_name",
            "location_name",
            "relation",
            "profile_visibility",
        }


def test_inv16_the_location_is_a_region_name_for_those_who_may_open_the_profile(
    world: World,
) -> None:
    """ADR 0027: optional, separate from the home area, and never coordinates."""
    area, area_name = world.user(area="my-kl-city-centre", location="my-sgr-petaling-jaya")
    _, state_name = world.user(location="my-jhr")
    _, unset_name = world.user(area="my-kl-city-centre")
    _, hidden_name = world.user(visibility="private", location="my-jhr")

    locations = {
        name: world.get(f"/users/{name}")[1]["location_name"]
        for name in (area_name, state_name, unset_name)
    }
    assert locations == {area_name: "Petaling Jaya", state_name: "Johor", unset_name: None}
    status, body = world.get(f"/users/{hidden_name}")
    assert (status, _without_request_id(body)) == (404, HIDDEN)

    with Session(get_engine()) as session:
        point = session.scalars(
            select(Region.centroid).where(Region.code == "my-sgr-petaling-jaya")
        ).one()
    assert point is not None  # the region has coordinates; the profile must not carry them
    for viewer in (area, None):
        answer = str(world.get(f"/users/{area_name}", viewer)[1]).lower()
        assert not any(word in answer for word in ("latitude", "longitude", "centroid", "point"))
        assert point.lower() not in answer


def test_members_means_sharing_an_activity_past_or_upcoming_and_a_waitlist_is_not_sharing(
    world: World,
) -> None:
    owner, name = world.user(visibility="members")
    upcoming_mate, _ = world.user()
    past_mate, _ = world.user()
    waiting, _ = world.user()
    world.book(world.activity(owner), upcoming_mate)
    world.book(world.activity(owner, days_ago=9), past_mate, label="attended")
    world.book(world.activity(owner), waiting, "waitlisted")

    assert world.get(f"/users/{name}", upcoming_mate)[0] == 200
    assert world.get(f"/users/{name}", past_mate)[0] == 200
    assert world.get(f"/users/{name}", waiting)[0] == 404


# Stats


def test_stats_count_only_verified_attendance_by_malaysia_day(world: World) -> None:
    owner, name = world.user()
    host, _ = world.user()
    # 17:30 UTC on a past day is 01:30 the next day in Malaysia.
    base = datetime.now(UTC).replace(hour=17, minute=30, second=0, microsecond=0)
    late = world.activity(host, start=base - timedelta(days=20), category=SPORTS)
    other = world.activity(host, start=base - timedelta(days=21, hours=9), category=TABLETOP_GAMES)
    world.book(late, owner, label="attended")
    world.book(other, owner, label="attended")
    # None of these count: no label, a timeout, an absence, an attendance nobody verified, and
    # one only the check-in recorded (the charts count what the host confirmed, PR 5).
    world.book(world.activity(host, days_ago=34), owner, label="attended", source="checkin")
    world.book(world.activity(host, days_ago=30), owner)
    world.book(world.activity(host, days_ago=31), owner, label="unknown", source="timeout")
    world.book(world.activity(host, days_ago=32), owner, label="no_show")
    world.book(world.activity(host, days_ago=33), owner, label="attended", source="system")

    status, stats = world.get(f"/users/{name}/stats", owner)

    assert status == 200
    malaysia = (base - timedelta(days=20)).astimezone(UTC) + timedelta(hours=8)
    days = {entry["date"]: entry["count"] for entry in stats["heatmap"]}  # type: ignore[attr-defined]
    assert days[malaysia.date().isoformat()] == 1
    assert sum(days.values()) == 2
    assert {c["category_id"] for c in stats["categories"]} == {str(SPORTS), str(TABLETOP_GAMES)}  # type: ignore[attr-defined]
    assert all(date.fromisoformat(day) for day in days)


def test_the_heatmap_keeps_day_139_drops_day_140_and_follows_a_host_correction(
    world: World,
) -> None:
    owner, name = world.user()
    host, _ = world.user()
    malaysia = timezone(timedelta(hours=8))
    today = datetime.now(malaysia).date()

    def noon(days_ago: int) -> datetime:
        return datetime.combine(today - timedelta(days=days_ago), time(12), malaysia)

    # 20 weeks are 140 days: today and the 139 before it.
    world.book(world.activity(host, start=noon(139), category=SPORTS), owner, label="attended")
    world.book(world.activity(host, start=noon(140), category=SPORTS), owner, label="attended")
    # Ended 2 hours ago, so the host may still correct it (24 hours after the end).
    recent = world.activity(host, start=datetime.now(UTC) - timedelta(hours=4))
    booking = world.book(recent, owner, label="attended")
    with Session(get_engine()) as session, session.begin():
        # Joined before the start, as a real join is: the host's attendance list needs that.
        session.execute(
            text("UPDATE rsvps SET confirmed_at = :at WHERE id = :id"),
            {"at": recent.starts_at - timedelta(days=1), "id": booking},
        )
        version = session.scalar(
            text("SELECT version FROM activities WHERE id = :id"), {"id": recent.id}
        )

    def charts() -> tuple[dict[str, int], dict[str, int]]:
        stats = world.get(f"/users/{name}/stats", owner)[1]
        heatmap, categories = stats["heatmap"], stats["categories"]
        assert isinstance(heatmap, list) and isinstance(categories, list)
        return (
            {day["date"]: day["count"] for day in heatmap},
            {row["category_id"]: row["count"] for row in categories},
        )

    days, mix = charts()
    assert (today - timedelta(days=139)).isoformat() in days
    assert (today - timedelta(days=140)).isoformat() not in days
    assert sum(days.values()) == 2  # day 139 and the recent one
    # The radar counts all time, so day 140 is there.
    assert mix == {str(SPORTS): 2, str(TABLETOP_GAMES): 1}

    corrected = world.client.put(
        f"/api/v1/activities/{recent.id}/attendance",
        headers=world.headers(host),
        json={
            "action": "verify",
            "activity_version": version,
            "rsvp_id": str(booking),
            "label_version": 1,
            "label": "no_show",
            "correction_reason": "Did not come after all",
        },
    )
    assert corrected.status_code == 200 and corrected.json() == {"updated": 1}
    days, mix = charts()
    assert sum(days.values()) == 1
    assert mix == {str(SPORTS): 2}


def test_nonpublic_attendance_is_counted_only_for_the_owner(world: World) -> None:
    owner, name = world.user()
    member, _ = world.user()
    stranger, _ = world.user()
    host, _ = world.user()
    unlisted = world.activity(host, days_ago=5, visibility="unlisted")
    invite_only = world.activity(host, days_ago=6, category=SPORTS, visibility="invite_only")
    world.book(unlisted, owner, label="attended")
    world.book(invite_only, owner, label="attended")
    world.book(unlisted, member)

    profile = f"/users/{name}"
    assert world.get(profile, member)[1]["relation"] == "member"
    assert world.get(profile, stranger)[1]["relation"] == "other"
    empty: dict[str, object] = {"heatmap": [], "categories": [], "show_up_rate": None}
    for viewer in (member, stranger, None):
        assert world.get(f"{profile}/stats", viewer) == (200, empty)

    status, own = world.get(f"{profile}/stats", owner)
    assert status == 200
    heatmap = own["heatmap"]
    assert isinstance(heatmap, list)
    assert [day["count"] for day in heatmap] == [1, 1]
    assert own["categories"] == [
        {"category_id": str(TABLETOP_GAMES), "count": 1},
        {"category_id": str(SPORTS), "count": 1},
    ]


def test_others_stats_count_only_public_ended_verified_attendance(world: World) -> None:
    owner, name = world.user()
    viewer, _ = world.user()
    host, _ = world.user()
    ended = world.activity(host, days_ago=5, status="completed")
    ongoing = world.activity(host, start=datetime.now(UTC) - timedelta(hours=1), category=SPORTS)
    unverified = world.activity(host, days_ago=6, category=SPORTS)
    cancelled = world.activity(host, days_ago=7, category=SPORTS, status="cancelled")
    world.book(ended, owner, label="attended")
    world.book(ongoing, owner, label="attended")
    world.book(unverified, owner, label="attended", source="system")
    world.book(cancelled, owner, label="attended")

    status, stats = world.get(f"/users/{name}/stats", viewer)
    assert status == 200
    heatmap = stats["heatmap"]
    assert isinstance(heatmap, list)
    assert [day["count"] for day in heatmap] == [1]
    assert stats["categories"] == [{"category_id": str(TABLETOP_GAMES), "count": 1}]


def test_the_show_up_rate_is_for_the_owner_and_needs_three_verified_outcomes(
    world: World,
) -> None:
    owner, name = world.user()
    member, _ = world.user()
    viewer, _ = world.user()
    host, _ = world.user()
    past = world.activity(host, days_ago=5)
    world.book(past, owner, label="attended")
    world.book(past, member)
    world.book(world.activity(host, days_ago=6, visibility="unlisted"), owner, label="attended")
    world.book(world.activity(host, days_ago=10), owner, label="unknown", source="timeout")
    world.book(world.activity(host, days_ago=11), owner, label="attended", source="system")
    world.book(world.activity(host, days_ago=12, status="cancelled"), owner, label="attended")
    removed = world.activity(host, days_ago=16)
    world.book(removed, owner, "cancelled", reason="removed_by_host", label="attended")
    world.book(world.activity(host, days_ago=13), owner, "waitlisted", label="no_show")
    world.book(world.activity(host, days_ago=14), owner, "offered", label="no_show")
    world.book(
        world.activity(host, start=datetime.now(UTC) - timedelta(hours=1)),
        owner,
        label="attended",
        source="checkin",
    )
    early = world.activity(host, days_ago=15)
    world.book(
        early,
        owner,
        "cancelled",
        cancelled_at=early.starts_at - timedelta(hours=1),
        label="no_show",
    )
    assert world.get(f"/users/{name}/stats", owner)[1]["show_up_rate"] is None

    late = world.activity(host, days_ago=9, status="completed")
    world.book(
        late, owner, "cancelled", cancelled_at=late.ends_at + timedelta(minutes=1), label="no_show"
    )

    stats = world.get(f"/users/{name}/stats", owner)[1]
    assert stats["show_up_rate"] == {"rate": pytest.approx(2 / 3), "attended": 2, "no_show": 1}
    # The owner's charts leave out what the rate leaves out: the cancelled activity and the
    # booking the host removed, though both carry a host-confirmed "attended" label. Two remain.
    heatmap, categories = stats["heatmap"], stats["categories"]
    assert isinstance(heatmap, list) and isinstance(categories, list)
    assert sum(day["count"] for day in heatmap) == 2
    assert sum(row["count"] for row in categories) == 2
    for visitor in (member, viewer, None):
        assert world.get(f"/users/{name}/stats", visitor)[1]["show_up_rate"] is None


def test_a_hosts_own_seat_never_counts(world: World) -> None:
    owner, name = world.user()
    activity = world.activity(owner, days_ago=4)
    with Session(get_engine()) as session, session.begin():
        rsvp_id = session.scalars(select(Rsvp.id).where(Rsvp.activity_id == activity.id)).one()
        session.add(
            AttendanceLabel(
                id=uuid4(),
                rsvp_id=rsvp_id,
                label="attended",
                label_version=1,
                source="organiser",
                created_at=datetime.now(UTC),
            )
        )
    assert world.get(f"/users/{name}/stats", owner)[1]["heatmap"] == []


# History


def test_others_see_only_hosted_and_verified_public_past_activities_without_outcomes(
    world: World,
) -> None:
    owner, name = world.user()
    viewer, _ = world.user()
    host, _ = world.user()
    world.activity(owner, days_ago=2, title="Hosted")
    world.book(world.activity(host, days_ago=3, title="Attended"), owner, label="attended")
    world.book(world.activity(host, days_ago=4, title="Absent"), owner, label="no_show")
    world.book(
        world.activity(host, days_ago=5, title="Timed out"),
        owner,
        label="unknown",
        source="timeout",
    )
    world.book(world.activity(host, days_ago=6, title="Unverified"), owner)
    world.book(world.activity(host, days_ago=7, title="Left"), owner, "cancelled")
    world.book(
        world.activity(host, days_ago=8, title="Unlisted", visibility="unlisted"),
        owner,
        label="attended",
    )
    world.book(world.activity(host, title="Upcoming"), owner)
    world.book(
        world.activity(host, days_ago=11, title="Cancelled", status="cancelled"),
        owner,
        label="attended",
    )

    _, theirs = world.get(f"/users/{name}/history", viewer)
    _, anonymous = world.get(f"/users/{name}/history")

    assert _titles(theirs) == ["Hosted", "Attended"] == _titles(anonymous)
    assert all(item["outcome"] is None for item in theirs["items"])  # type: ignore[attr-defined]


def test_the_owner_sees_every_booking_with_its_outcome(world: World) -> None:
    owner, name = world.user()
    host, _ = world.user()
    world.activity(owner, days_ago=1, title="Hosted")
    world.book(world.activity(host, days_ago=2, title="Came"), owner, label="attended")
    world.book(world.activity(host, days_ago=3, title="Missed"), owner, label="no_show")
    world.book(
        world.activity(host, days_ago=4, title="Lapsed"), owner, label="unknown", source="timeout"
    )
    world.book(world.activity(host, days_ago=5, title="Waiting"), owner, "waitlisted")
    world.book(world.activity(host, days_ago=6, title="Backed out"), owner, "cancelled")
    world.book(
        world.activity(host, days_ago=7, title="Removed"),
        owner,
        "cancelled",
        reason="removed_by_host",
    )
    world.book(world.activity(host, days_ago=8, title="Not yet marked"), owner)
    world.book(world.activity(host, title="Coming"), owner)

    _, page = world.get(f"/users/{name}/history", owner)

    outcomes = {item["title"]: item["outcome"] for item in page["items"]}  # type: ignore[attr-defined]
    assert outcomes == {
        "Coming": "going",
        "Hosted": "hosted",
        "Came": "attended",
        "Missed": "no_show",
        "Lapsed": "unknown",
        "Waiting": "waitlisted",
        "Backed out": "cancelled",
        "Removed": "removed",
        "Not yet marked": "pending",
    }


def test_history_pages_without_gaps_or_repeats_and_rejects_a_foreign_cursor(
    world: World,
) -> None:
    owner, name = world.user()
    for index in range(7):
        world.activity(owner, days_ago=index + 1, title=f"Game {index}")
    seen: list[object] = []
    cursor: str | None = None
    for _ in range(4):
        params: dict[str, object] = {"limit": 3}
        if cursor:
            params["cursor"] = cursor
        _, page = world.get(f"/users/{name}/history", owner, **params)
        seen += _titles(page)
        cursor = page["next_cursor"]  # type: ignore[assignment]
        if cursor is None:
            break
    assert seen == [f"Game {index}" for index in range(7)]

    assert world.get(f"/users/{name}/history", owner, cursor="garbage")[0] == 422
    assert world.get(f"/users/{name}/history", owner, limit=0)[0] == 422
    assert world.get(f"/users/{name}/history", owner, limit=51)[0] == 422


def test_profile_reads_run_the_same_number_of_queries_for_any_page_size(world: World) -> None:
    owner, name = world.user()
    host, _ = world.user()
    for index in range(6):
        world.book(world.activity(host, days_ago=index + 1), owner, label="attended")
    statements: list[str] = []

    def count(*args: object) -> None:
        statements.append(str(args[2]))

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", count)
    try:
        counts = []
        for limit in (1, 6):
            statements.clear()
            world.get(f"/users/{name}/history", owner, limit=limit)
            counts.append(len(statements))
    finally:
        event.remove(engine, "before_cursor_execute", count)

    assert counts[0] == counts[1]


# Host placeholder


def _organiser(world: World, activity: Activity, viewer: UUID | None) -> dict[str, object]:
    status, body = world.get(f"/activities/{activity.id}", viewer)
    assert status == 200, body
    return {"name": body["organiser_name"], "hidden": body["organiser_hidden"]}


def _listed(world: World, activity: Activity, viewer: UUID) -> dict[str, object]:
    status, page = world.get(
        "/activities",
        viewer,
        from_at=(activity.starts_at - timedelta(hours=1)).isoformat(),
        until_at=(activity.starts_at + timedelta(hours=3)).isoformat(),
        limit=100,
    )
    assert status == 200, page
    item = next(item for item in page["items"] if item["id"] == str(activity.id))  # type: ignore[attr-defined]
    return {"name": item["organiser_name"], "hidden": item["organiser_hidden"]}


def test_a_private_host_is_a_placeholder_outside_the_activity_and_real_inside(
    world: World,
) -> None:
    host, _ = world.user(name="Siti Nurhaliza", visibility="private")
    member, _ = world.user()
    waiting, _ = world.user()
    stranger, _ = world.user()
    activity = world.activity(host)
    world.book(activity, member)
    world.book(activity, waiting, "waitlisted")
    real = {"name": "Siti Nurhaliza", "hidden": False}
    hidden = {"name": "Host", "hidden": True}

    assert _organiser(world, activity, host) == real
    assert _organiser(world, activity, member) == real
    assert _organiser(world, activity, waiting) == hidden
    assert _organiser(world, activity, stranger) == hidden
    assert _listed(world, activity, stranger) == hidden
    assert _listed(world, activity, member) == real


def test_an_offered_seat_is_inside_until_it_expires(world: World) -> None:
    host, _ = world.user(name="Siti Nurhaliza", visibility="private")
    offered, _ = world.user()
    activity = world.activity(host)
    world.book(activity, offered, "offered")
    assert _organiser(world, activity, offered)["hidden"] is False
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text(
                "UPDATE rsvps SET offer_expires_at = now() - interval '1 minute' WHERE user_id = :u"
            ),
            {"u": offered},
        )
    assert _organiser(world, activity, offered)["hidden"] is True


def test_a_cancelled_activity_keeps_the_name_for_those_who_held_a_seat(world: World) -> None:
    host, _ = world.user(name="Siti Nurhaliza", visibility="private")
    member, _ = world.user()
    stranger, _ = world.user()
    activity = world.activity(host, status="cancelled")
    rsvp_id = world.book(activity, member, "withdrawn", reason="activity_cancelled")
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("UPDATE rsvps SET cancelled_with_seat = true WHERE id = :id"), {"id": rsvp_id}
        )
    assert _organiser(world, activity, member)["hidden"] is False
    # A stranger cannot open a cancelled activity at all, so there is no name to hide.
    assert world.get(f"/activities/{activity.id}", stranger)[0] == 404


def test_a_members_host_is_shown_to_people_who_ever_shared_an_activity_with_them(
    world: World,
) -> None:
    host, _ = world.user(name="Wei Ming", visibility="members")
    old_mate, _ = world.user()
    stranger, _ = world.user()
    world.book(world.activity(host, days_ago=40), old_mate, label="attended")
    elsewhere = world.activity(host)
    assert _organiser(world, elsewhere, old_mate) == {"name": "Wei Ming", "hidden": False}
    assert _listed(world, elsewhere, old_mate) == {"name": "Wei Ming", "hidden": False}
    assert _organiser(world, elsewhere, stranger) == {"name": "Host", "hidden": True}


def test_an_everyone_host_and_a_host_without_settings_are_always_named(world: World) -> None:
    named, _ = world.user(name="Open Host", visibility="everyone")
    default, _ = world.user(name="Default Host")
    stranger, _ = world.user()
    for host, name in ((named, "Open Host"), (default, "Default Host")):
        activity = world.activity(host)
        assert _organiser(world, activity, stranger) == {"name": name, "hidden": False}


def test_a_private_host_keeps_the_real_name_in_their_own_chat(world: World) -> None:
    host, _ = world.user(name="Siti Nurhaliza", visibility="private")
    member, _ = world.user()
    stranger, _ = world.user()
    activity = world.activity(host)
    world.book(activity, member)
    sent = world.client.post(
        f"/api/v1/activities/{activity.id}/messages",
        headers=world.headers(host),
        json={"client_message_id": str(uuid4()), "body": "See you at 8"},
    )
    assert sent.status_code == 201, sent.text
    assert sent.json()["sender_name"] == "Siti Nurhaliza"

    page = world.client.get(
        f"/api/v1/activities/{activity.id}/messages", headers=world.headers(member)
    ).json()
    text_messages = [m for m in page["items"] if m["kind"] == "text"]
    assert [m["sender_name"] for m in text_messages] == ["Siti Nurhaliza"]
    assert text_messages[0]["sender_is_organiser"] is True
    assert "sender_hidden" not in text_messages[0]

    outside = world.client.get(
        f"/api/v1/activities/{activity.id}/messages", headers=world.headers(stranger)
    )
    assert outside.status_code in (403, 404)
    assert "Siti" not in outside.text
    assert _listed(world, activity, stranger) == {"name": "Host", "hidden": True}
    assert _organiser(world, activity, stranger) == {"name": "Host", "hidden": True}


def test_the_share_preview_carries_no_host_name(world: World) -> None:
    host, _ = world.user(name="Siti Nurhaliza", visibility="private")
    activity = world.activity(host)
    response = world.client.get(f"/api/v1/share/activity/{activity.public_slug}")
    assert response.status_code == 200
    assert "Siti" not in response.text
    page = world.client.get(f"/share/activity/{activity.public_slug}")
    assert "Siti" not in page.text


def test_activity_lists_run_the_same_number_of_queries_with_private_hosts(world: World) -> None:
    viewer, _ = world.user()
    activities = []
    for index in range(6):
        host, _ = world.user(name=f"Host {index}", visibility="private" if index % 2 else "members")
        activities.append(world.activity(host, days_ago=None))
    statements: list[str] = []

    def count(*args: object) -> None:
        statements.append(str(args[2]))

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", count)
    try:
        counts = []
        for size in (1, 6):
            statements.clear()
            status, page = world.get(
                "/activities",
                viewer,
                from_at=SOON.isoformat(),
                until_at=(SOON + timedelta(days=40)).isoformat(),
                limit=size,
            )
            assert status == 200 and len(page["items"]) == size  # type: ignore[arg-type]
            counts.append(len(statements))
    finally:
        event.remove(engine, "before_cursor_execute", count)

    assert counts[0] == counts[1]


# Settings


def test_profile_visibility_is_a_setting_the_owner_changes(world: World) -> None:
    owner, name = world.user()
    stranger, _ = world.user()
    url = "/api/v1/users/me/settings"
    assert (
        world.client.get(url, headers=world.headers(owner)).json()["profile_visibility"]
        == "everyone"
    )

    changed = world.client.patch(
        url, headers=world.headers(owner), json={"profile_visibility": "private"}
    )
    assert changed.status_code == 200
    assert changed.json()["profile_visibility"] == "private"
    assert world.get(f"/users/{name}", stranger)[0] == 404
    assert world.get(f"/users/{name}", owner)[0] == 200

    bad = world.client.patch(
        url, headers=world.headers(owner), json={"profile_visibility": "friends"}
    )
    assert bad.status_code == 422


@pytest.mark.parametrize(
    "path",
    ["/users/me", "/users/me/settings", "/users/me/rsvps", "/notifications", "/chats"],
)
def test_the_other_signed_in_endpoints_still_refuse_a_request_without_a_token(
    world: World, path: str
) -> None:
    status, body = world.get(path)
    assert status == 401
    assert body["error"]["code"] == "AUTH_REQUIRED"  # type: ignore[index]


@pytest.fixture
def media_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    monkeypatch.setenv("MEDIA_ROOT", str(tmp_path))
    get_settings.cache_clear()
    try:
        yield tmp_path
    finally:
        get_settings.cache_clear()


def picture(
    format_: str = "PNG", size: tuple[int, int] = (20, 20), *, with_exif: bool = False
) -> bytes:
    output = BytesIO()
    with Image.new("RGB", size, "red") as image:
        if with_exif:
            exif = Image.Exif()
            exif[270] = "original description"
            exif[34853] = {1: "N", 2: (1.0, 2.0, 3.0)}
            image.save(output, format_, exif=exif)
        else:
            image.save(output, format_)
    return output.getvalue()


@pytest.mark.parametrize(
    ("kind", "format_", "size"),
    [
        ("avatar", "JPEG", (400, 400)),
        ("banner", "PNG", (1500, 500)),
        ("banner", "WEBP", (1500, 500)),
    ],
)
def test_inv23_media_reencodes_allowed_content_and_removes_exif(
    world: World, media_root: Path, kind: str, format_: str, size: tuple[int, int]
) -> None:
    owner, name = world.user()
    original = picture(format_, with_exif=True)
    with Image.open(BytesIO(original)) as source:
        assert source.getexif()[34853]
    uploaded = world.client.post(
        f"/api/v1/users/me/{kind}",
        headers=world.headers(owner),
        files={"file": ("untrusted.txt", original, "text/plain")},
    )
    assert uploaded.status_code == 200
    url = uploaded.json()["url"]
    assert world.get(f"/users/{name}", owner)[1][f"{kind}_url"] == url
    served = world.client.get(url)
    assert served.status_code == 200
    assert served.headers["content-type"] == "image/webp"
    assert served.headers["x-content-type-options"] == "nosniff"
    with Image.open(BytesIO(served.content)) as result:
        assert result.format == "WEBP"
        assert result.size == size
        assert not result.getexif()
    filename = url.rsplit("/", 1)[-1]
    assert UUID(filename.removesuffix(".webp")).version == 4
    assert list((media_root / kind).iterdir()) == [media_root / kind / filename]


def test_inv23_animated_webp_uses_its_first_frame(world: World, media_root: Path) -> None:
    owner, _ = world.user()
    animated = BytesIO()
    with Image.new("RGB", (20, 20), "red") as red, Image.new("RGB", (20, 20), "blue") as blue:
        red.save(animated, "WEBP", save_all=True, append_images=[blue], duration=100)
    uploaded = world.client.post(
        "/api/v1/users/me/avatar",
        headers=world.headers(owner),
        files={"file": ("animated.webp", animated.getvalue())},
    )
    assert uploaded.status_code == 200
    with Image.open(BytesIO(world.client.get(uploaded.json()["url"]).content)) as result:
        assert isinstance(result, WebPImageFile) and result.n_frames == 1
        pixel = result.getpixel((200, 200))
        assert isinstance(pixel, tuple) and pixel[0] > 240


def test_inv23_bad_formats_dimensions_and_file_sizes_leave_no_files(
    world: World, media_root: Path
) -> None:
    owner, _ = world.user()
    for kind, payload, status in (
        ("avatar", b"plain text", 415),
        ("avatar", picture("GIF"), 415),
        ("avatar", picture(size=(4097, 1)), 413),
        ("avatar", picture(size=(4000, 3100)), 413),
        ("banner", picture(size=(8193, 1)), 413),
        ("avatar", b"x" * (1024**2 + 1), 413),
        ("banner", b"x" * (2 * 1024**2 + 1), 413),
    ):
        response = world.client.post(
            f"/api/v1/users/me/{kind}",
            headers=world.headers(owner),
            files={"file": ("claimed.png", payload, "image/png")},
        )
        assert response.status_code == status, response.text
    assert list(media_root.iterdir()) == []


@pytest.mark.parametrize("kind", ["avatar", "banner"])
def test_media_conditional_read_rechecks_visibility(
    world: World, media_root: Path, kind: str
) -> None:
    owner, name = world.user()
    viewer, _ = world.user()
    unrelated, _ = world.user()
    activity = world.activity(owner, days_ago=None)
    world.book(activity, viewer)
    upload = world.client.post(
        f"/api/v1/users/me/{kind}",
        headers=world.headers(owner),
        files={"file": ("image.png", picture())},
    )
    assert upload.status_code == 200
    url = upload.json()["url"]
    settings = "/api/v1/users/me/settings"
    assert (
        world.client.patch(
            settings, json={"profile_visibility": "members"}, headers=world.headers(owner)
        ).status_code
        == 200
    )
    first = world.client.get(url, headers=world.headers(viewer))
    assert first.status_code == 200
    assert first.headers["cache-control"] == "private, no-cache"
    assert world.client.get(url).status_code == 404
    assert world.client.get(url, headers=world.headers(unrelated)).status_code == 404
    conditional = {
        **world.headers(viewer),
        "If-None-Match": first.headers["etag"],
        "X-Request-ID": "media-conditional-test",
    }
    unchanged = world.client.get(url, headers=conditional)
    assert unchanged.status_code == 304
    assert unchanged.content == b""
    assert unchanged.headers["etag"] == first.headers["etag"]
    assert (
        world.client.patch(
            settings, json={"profile_visibility": "private"}, headers=world.headers(owner)
        ).status_code
        == 200
    )
    hidden = world.client.get(url, headers=conditional)
    missing = world.client.get(f"/media/{kind}/{uuid4()}.webp", headers=conditional)
    assert hidden.status_code == missing.status_code == 404
    assert hidden.json() == missing.json()
    assert "etag" not in hidden.headers
    assert hidden.headers["cache-control"] == missing.headers["cache-control"]
    assert world.get(f"/users/{name}", viewer)[0] == 404
    assert world.client.get(url, headers=world.headers(owner)).status_code == 200


def test_media_replacement_and_delete_remove_old_files(world: World, media_root: Path) -> None:
    owner, name = world.user()
    endpoint = "/api/v1/users/me/avatar"
    owner_headers = world.headers(owner)
    urls = []
    for _ in range(2):
        upload = world.client.post(
            endpoint, headers=owner_headers, files={"file": ("image.png", picture())}
        )
        assert upload.status_code == 200
        urls.append(upload.json()["url"])
    old, current = urls
    assert old != current
    assert not (media_root / old.removeprefix("/media/")).exists()
    assert (media_root / current.removeprefix("/media/")).is_file()
    assert world.client.get(old, headers=owner_headers).status_code == 404
    assert world.get(f"/users/{name}", owner)[1]["avatar_url"] == current
    for _ in range(2):
        assert world.client.delete(endpoint, headers=owner_headers).status_code == 204
    assert list((media_root / "avatar").iterdir()) == []
    assert world.client.get(current, headers=owner_headers).status_code == 404
    assert world.get(f"/users/{name}", owner)[1]["avatar_url"] is None


def test_media_removal_queues_cleanup_after_a_disk_error(
    world: World,
    media_root: Path,
    monkeypatch: pytest.MonkeyPatch,
    drain_until_idle: Callable[[Callable[[], object], str], None],
) -> None:
    owner, _ = world.user()
    endpoint = "/api/v1/users/me/avatar"
    headers = world.headers(owner)
    upload = world.client.post(endpoint, headers=headers, files={"file": ("photo.png", picture())})
    assert upload.status_code == 200
    url = upload.json()["url"]
    stored = media_root / url.removeprefix("/media/")

    def fail_delete(_storage: LocalStorage, _kind: ProfileMediaKind, _file_id: UUID) -> None:
        raise OSError("Temporary disk error")

    with monkeypatch.context() as patch:
        patch.setattr(LocalStorage, "delete", fail_delete)
        assert world.client.delete(endpoint, headers=headers).status_code == 204
    assert stored.is_file()
    assert world.client.get(url, headers=headers).status_code == 404
    # Rows other tests left due may fill a dispatch call before this one's cleanup event.
    drain_until_idle(drain_outbox, "media.file_deleted")
    assert not stored.exists()
