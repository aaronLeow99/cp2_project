"""Activity read API for the web (T-W2.01): slug lookup, filters, seat counts, limited view."""

import os
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta, tzinfo
from secrets import token_urlsafe
from typing import Any, Self
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities import service as activity_service
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
PATH = "/api/v1/activities"
SETTINGS = "/api/v1/users/me/settings"
TABLETOP_GAMES = "3a1bae8a-1a2d-4098-93e9-a24e0de77ed6"
SPORTS = "6a1f6a4b-f2aa-4712-8d23-d405e03c7266"
# A window no other test or the demo seed uses, so list filters see only these rows.
WINDOW = datetime(2046, 6, 1, tzinfo=UTC)


@dataclass
class World:
    client: TestClient
    key: str
    host_id: UUID
    viewer_id: UUID
    users: list[UUID] = field(default_factory=list)
    venues: dict[str, UUID] = field(default_factory=dict)

    def headers(self, user_id: UUID) -> dict[str, str]:
        token = issue_access_token(user_id, self.key, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    @property
    def host(self) -> dict[str, str]:
        return self.headers(self.host_id)

    @property
    def viewer(self) -> dict[str, str]:
        return self.headers(self.viewer_id)

    def user(self) -> UUID:
        user_id = uuid4()
        with Session(get_engine()) as session, session.begin():
            session.add(
                User(
                    id=user_id,
                    email=f"{user_id}@example.com",
                    password_hash="fixture",
                    display_name="Read API test account",
                    email_verified_at=datetime.now(UTC),
                )
            )
        self.users.append(user_id)
        return user_id

    def activity(
        self,
        *,
        area: str = "my-sgr-petaling-jaya",
        title: str = "Weeknight doubles",
        category: str = TABLETOP_GAMES,
        day: int = 0,
        fee: int = 0,
        status: str = "published",
        visibility: str = "public",
        level: str = "all_levels",
        starts_at: datetime | None = None,
    ) -> Activity:
        with Session(get_engine(), expire_on_commit=False) as session, session.begin():
            if area not in self.venues:
                area_id = session.scalars(select(Region.id).where(Region.code == area)).one()
                venue = Venue(
                    id=uuid4(),
                    name=f"Read API hall {uuid4()}",
                    address="Jalan SS 2/24, Petaling Jaya",
                    area_id=area_id,
                    location="SRID=4326;POINT(101.62 3.11)",
                )
                session.add(venue)
                session.flush()
                self.venues[area] = venue.id
            start = starts_at or WINDOW + timedelta(days=day, hours=12)
            activity = Activity(
                id=uuid4(),
                organiser_id=self.host_id,
                category_id=UUID(category),
                venue_id=self.venues[area],
                title=title,
                description="",
                time_range=Range(start, start + timedelta(hours=2)),
                min_players=2,
                max_players=8,
                waitlist_capacity=4,
                fee_minor_units=fee,
                status=status,
                visibility=visibility,
                level=level,
                meeting_point="Behind the counter",
            )
            session.add(activity)
        return activity

    def rsvp(
        self, activity: Activity, user_id: UUID, status: str, *, expires: datetime | None = None
    ) -> None:
        with Session(get_engine()) as session, session.begin():
            session.add(
                Rsvp(
                    id=uuid4(),
                    activity_id=activity.id,
                    user_id=user_id,
                    status=status,
                    time_range=activity.time_range,
                    offer_expires_at=(
                        (expires or datetime.now(UTC) + timedelta(hours=1))
                        if status == "offered"
                        else None
                    ),
                )
            )

    def search(self, **params: str) -> list[dict[str, object]]:
        items: list[dict[str, object]] = self.page(**params)["items"]
        return items

    def page(self, **params: str) -> dict[str, Any]:
        query = {
            "from_at": WINDOW.isoformat(),
            "until_at": (WINDOW + timedelta(days=60)).isoformat(),
            "limit": "100",
            **params,
        }
        response = self.client.get(PATH, headers=self.viewer, params=query)
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        return body


def test_browse_region_is_private_and_shared_between_explore_and_home(world: World) -> None:
    pj = world.activity(title="Browse pilot PJ", fee=1000)
    subang = world.activity(area="my-sgr-subang-jaya", title="Browse pilot Subang", day=1)
    kl = world.activity(area="my-kl-bangsar", title="Browse pilot KL", category=SPORTS, day=2)
    world.activity(title="Browse pilot hidden", visibility="invite_only")
    world.activity(title="Browse pilot draft", status="draft")
    world.activity(title="Browse pilot cancelled", status="cancelled")
    codes = ("my", "my-sgr", "my-sgr-petaling-jaya", "my-sbh")
    with Session(get_engine()) as session, session.begin():
        regions = {
            code: id_
            for code, id_ in session.execute(
                select(Region.code, Region.id).where(Region.code.in_(codes))
            ).tuples()
        }
        session.get_one(User, world.viewer_id).home_area_id = regions["my-sgr-petaling-jaya"]

    def both(expected: set[UUID]) -> None:
        wanted = {str(id_) for id_ in expected}
        page = world.page(browse="true", q="Browse pilot")
        assert {item["id"] for item in page["items"]} == wanted
        assert page["total_count"] == len(wanted)
        home = world.client.get(f"{PATH}/home-sections", headers=world.viewer)
        assert home.status_code == 200, home.text
        items = [
            item
            for section in home.json()["sections"]
            for item in section["items"]
            if item["title"].startswith("Browse pilot")
        ]
        assert {item["id"] for item in items} == wanted
        assert all(
            item["meeting_point"] is None and item["venue"]["address"] is None for item in items
        )

    both({pj.id, subang.id, kl.id})
    for code, expected in (
        ("my-sgr", {pj.id, subang.id}),
        ("my-sgr-petaling-jaya", {pj.id}),
        ("my-sbh", set()),
        ("my", {pj.id, subang.id, kl.id}),
        (None, {pj.id, subang.id, kl.id}),
    ):
        id_ = str(regions[code]) if code is not None else None
        response = world.client.patch(
            SETTINGS, headers=world.viewer, json={"browse_region_id": id_}
        )
        assert response.status_code == 200, response.text
        assert response.json()["browse_region_id"] == (None if code == "my" else id_)
        assert world.client.get(SETTINGS, headers=world.host).json()["browse_region_id"] is None
        both(expected)

    unknown = world.client.patch(
        SETTINGS, headers=world.viewer, json={"browse_region_id": str(uuid4())}
    )
    assert unknown.status_code == 422
    legacy = world.page(area_id=str(regions["my-sgr-petaling-jaya"]), q="Browse pilot")
    assert [item["id"] for item in legacy["items"]] == [str(pj.id)]
    assert legacy["total_count"] is None

    home = world.client.get(
        f"{PATH}/home-sections", headers=world.viewer, params={"per_category": 1}
    )
    assert home.status_code == 200, home.text
    sections = {
        section["category_id"]: [item["id"] for item in section["items"]]
        for section in home.json()["sections"]
    }
    assert sections == {SPORTS: [str(kl.id)], TABLETOP_GAMES: [str(pj.id)]}


def test_explore_filters_use_local_time_and_paginate_with_a_total(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Saturday 01:00 in Malaysia is still Friday UTC.
    saturday = datetime(2046, 6, 1, 17, tzinfo=UTC)

    class BeforeWeekend(datetime):
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> Self:
            instant = cls(2046, 6, 1, 8, tzinfo=UTC)
            return instant.astimezone(tz) if tz is not None else instant.replace(tzinfo=None)

    monkeypatch.setattr(activity_service, "datetime", BeforeWeekend)
    early = world.activity(
        title="Browse prices beginner",
        category=SPORTS,
        level="beginner",
        starts_at=saturday,
        fee=1200,
    )
    late = world.activity(
        title="Browse prices advanced",
        category=SPORTS,
        level="advanced",
        starts_at=saturday + timedelta(hours=18),
        fee=700,
    )
    weekday = world.activity(
        title="Browse prices Monday",
        category=SPORTS,
        level="beginner",
        starts_at=saturday + timedelta(days=2),
    )
    world.rsvp(early, world.user(), "confirmed")
    world.rsvp(early, world.user(), "waitlisted")
    common = {"browse": "true", "q": "Browse prices", "category_id": SPORTS}
    params = common | {"weekend": "true"}
    page = world.page(**params, sort="fee_asc", limit="1")
    assert page["total_count"] == 2
    assert [item["id"] for item in page["items"]] == [str(late.id)]
    next_page = world.page(**params, sort="fee_asc", limit="1", cursor=page["next_cursor"])
    assert next_page["total_count"] == 2 and next_page["next_cursor"] is None
    assert [item["id"] for item in next_page["items"]] == [str(early.id)]
    for filters, expected in (
        ({"level": "beginner"}, [early.id]),
        ({"time_of_day": "morning"}, [early.id]),
        ({"time_of_day": "evening"}, [late.id]),
        ({"min_fee_minor_units": "1000", "max_fee_minor_units": "1200"}, [early.id]),
        ({"min_seats_left": "8"}, [late.id]),
        ({"sort": "seats_desc"}, [late.id, early.id]),
        ({"sort": "fee_desc"}, [early.id, late.id]),
    ):
        filtered = world.page(**params, **filters)
        assert filtered["total_count"] == len(expected)
        assert [item["id"] for item in filtered["items"]] == [str(id_) for id_ in expected]
    assert [item["id"] for item in world.search(**common, price="free")] == [str(weekday.id)]


@pytest.fixture
def world() -> Iterator[World]:
    key = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: key
    with TestClient(app) as client:
        state = World(client, key, uuid4(), uuid4())
        state.host_id = state.user()
        state.viewer_id = state.user()
        try:
            yield state
        finally:
            app.dependency_overrides.pop(get_signing_key)
            with Session(get_engine()) as session, session.begin():
                activities = select(Activity.id).where(Activity.organiser_id == state.host_id)
                session.execute(
                    text(
                        "DELETE FROM rsvp_status_history WHERE rsvp_id IN "
                        "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))"
                    ),
                    {"ids": list(session.scalars(activities))},
                )
                session.execute(
                    text("DELETE FROM rsvps WHERE activity_id = ANY(:ids)"),
                    {"ids": list(session.scalars(activities))},
                )
                session.execute(
                    text("DELETE FROM outbox_events WHERE aggregate_id = ANY(:ids)"),
                    {"ids": list(session.scalars(activities))},
                )
                session.execute(delete(Activity).where(Activity.organiser_id == state.host_id))
                session.execute(delete(Venue).where(Venue.id.in_(list(state.venues.values()))))
                session.execute(delete(User).where(User.id.in_(state.users)))


def _get(world: World, reference: str, headers: dict[str, str] | None = None) -> dict[str, object]:
    response = world.client.get(f"{PATH}/{reference}", headers=headers or world.viewer)
    assert response.status_code == 200, response.text
    body: dict[str, object] = response.json()
    return body


# Slug (INV-21)


def test_activity_by_slug_equals_activity_by_uuid(world: World) -> None:
    activity = world.activity()

    by_slug = _get(world, activity.public_slug)
    by_id = _get(world, str(activity.id))

    assert by_slug == by_id
    assert by_slug["public_slug"] == activity.public_slug
    assert len(activity.public_slug) == 10


@pytest.mark.parametrize("reference", ["AAAAAAAAAA", "nope", "a" * 40, "not-a-slug", "abc%20def"])
def test_unknown_or_malformed_reference_is_not_found(world: World, reference: str) -> None:
    response = world.client.get(f"{PATH}/{reference}", headers=world.viewer)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "ACTIVITY_NOT_FOUND"


def test_draft_by_slug_is_hidden_from_everyone_but_its_host(world: World) -> None:
    draft = world.activity(status="draft")

    hidden = world.client.get(f"{PATH}/{draft.public_slug}", headers=world.viewer)

    assert hidden.status_code == 404
    assert _get(world, draft.public_slug, world.host)["status"] == "draft"


def test_created_activity_gets_a_slug_and_a_taken_slug_is_drawn_again(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    taken = world.activity().public_slug
    draws = iter([taken, "Fresh0Slug"])
    monkeypatch.setattr(activity_service, "new_public_slug", lambda: next(draws))
    venue = world.venues["my-sgr-petaling-jaya"]
    start = datetime.now(UTC) + timedelta(days=20)

    response = world.client.post(
        PATH,
        headers=world.host,
        json={
            "category_id": SPORTS,
            "title": "Slug retry",
            "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(hours=1)).isoformat(),
            "min_players": 2,
            "max_players": 10,
            "venue_id": str(venue),
        },
    )

    assert response.status_code == 201, response.text
    assert response.json()["public_slug"] == "Fresh0Slug"


# Filters


def _titles(items: list[dict[str, object]]) -> list[object]:
    return [item["title"] for item in items]


def _region(code: str) -> str:
    with Session(get_engine()) as session:
        return str(session.scalars(select(Region.id).where(Region.code == code)).one())


def test_area_filter_includes_child_areas_of_a_state(world: World) -> None:
    world.activity(area="my-sgr-petaling-jaya", title="PJ doubles", day=1)
    world.activity(area="my-sgr-subang-jaya", title="Subang doubles", day=2)
    world.activity(area="my-kl-bangsar", title="Bangsar doubles", day=3)

    assert _titles(world.search(area_id=_region("my-sgr"))) == ["PJ doubles", "Subang doubles"]
    assert _titles(world.search(area_id=_region("my-sgr-petaling-jaya"))) == ["PJ doubles"]
    assert _titles(world.search(area_id=_region("my"))) == [
        "PJ doubles",
        "Subang doubles",
        "Bangsar doubles",
    ]


def test_unknown_area_is_a_validation_error(world: World) -> None:
    response = world.client.get(PATH, headers=world.viewer, params={"area_id": str(uuid4())})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"


def test_price_filter_splits_free_and_paid(world: World) -> None:
    world.activity(title="Free rally", fee=0, day=1)
    world.activity(title="Court split", fee=1200, day=2)

    assert _titles(world.search(price="free")) == ["Free rally"]
    assert _titles(world.search(price="paid")) == ["Court split"]
    assert (
        world.client.get(PATH, headers=world.viewer, params={"price": "cheap"}).status_code == 422
    )


def test_text_filter_is_a_case_insensitive_title_substring(world: World) -> None:
    world.activity(title="Weeknight Doubles, intermediate", day=1)
    world.activity(title="Futsal 5v5", day=2)
    world.activity(title="100% fun_night", day=3)
    world.activity(title="1000 fun night", day=4)
    world.activity(title="Mei's 50\\50 doubles", day=5)

    assert _titles(world.search(q="  doubles ")) == [
        "Weeknight Doubles, intermediate",
        "Mei's 50\\50 doubles",
    ]
    assert _titles(world.search(q="100%")) == ["100% fun_night"]
    # Unescaped, "1_0" would match "100" in both titles.
    assert _titles(world.search(q="1_0")) == []
    assert _titles(world.search(q="fun_")) == ["100% fun_night"]
    # A bound parameter: quotes and backslashes are text, not SQL or LIKE syntax.
    assert _titles(world.search(q="Mei's 50\\50")) == ["Mei's 50\\50 doubles"]
    assert _titles(world.search(q="' OR '1'='1")) == []
    assert _titles(world.search(q="50\\")) == ["Mei's 50\\50 doubles"]
    for bad in ("a", " a ", "x" * 81):
        response = world.client.get(PATH, headers=world.viewer, params={"q": bad})
        assert response.status_code == 422, bad


def test_filters_combine_with_cursor_pages_and_skip_drafts(world: World) -> None:
    for day in range(5):
        world.activity(title=f"Paged rally {day}", fee=800, day=day)
    world.activity(title="Paged rally draft", fee=800, day=6, status="draft")
    world.activity(title="Paged rally free", fee=0, day=7)
    params = {
        "from_at": WINDOW.isoformat(),
        "until_at": (WINDOW + timedelta(days=60)).isoformat(),
        "q": "paged rally",
        "price": "paid",
        "area_id": _region("my-sgr"),
        "limit": "2",
    }
    titles: list[object] = []
    cursor: str | None = None
    while True:
        page = world.client.get(
            PATH, headers=world.viewer, params={**params, **({"cursor": cursor} if cursor else {})}
        ).json()
        titles += _titles(page["items"])
        cursor = page["next_cursor"]
        if cursor is None:
            break

    assert titles == [f"Paged rally {day}" for day in range(5)]


# Seat counts


def test_seat_counts_are_occupied_and_waitlisted(world: World) -> None:
    activity = world.activity(day=1)
    empty = world.activity(day=2)
    for status in ("confirmed", "confirmed", "offered", "waitlisted", "cancelled"):
        world.rsvp(activity, world.user(), status)

    items = {item["id"]: item for item in world.search()}
    full, none = items[str(activity.id)], items[str(empty.id)]

    assert (full["confirmed_count"], full["waitlist_count"]) == (3, 1)
    assert (none["confirmed_count"], none["waitlist_count"]) == (0, 0)
    detail = _get(world, activity.public_slug)
    assert (detail["confirmed_count"], detail["waitlist_count"]) == (3, 1)


def test_list_runs_the_same_number_of_queries_for_any_page_size(world: World) -> None:
    for day in range(6):
        activity = world.activity(day=day)
        world.rsvp(activity, world.user(), "confirmed")
    statements: list[str] = []

    def count(*args: object) -> None:
        statements.append(str(args[2]))

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", count)
    try:
        statements.clear()
        world.search(limit="1")
        one = len(statements)
        statements.clear()
        world.search(limit="6")
        six = len(statements)
    finally:
        event.remove(engine, "before_cursor_execute", count)

    assert one == six


# Limited view (INV-20)


def _venue(item: dict[str, object]) -> dict[str, object]:
    venue = item["venue"]
    assert isinstance(venue, dict)
    return venue


@pytest.mark.parametrize(
    ("status", "member"),
    [
        (None, False),
        ("waitlisted", False),
        ("cancelled", False),
        ("withdrawn", False),
        ("confirmed", True),
        ("offered", True),
    ],
)
def test_inv20_non_member_sees_no_address(world: World, status: str | None, member: bool) -> None:
    activity = world.activity(day=1)
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, activity.id).meeting_point = "Private door"
    if status is not None:
        world.rsvp(activity, world.viewer_id, status)
    if status == "withdrawn":
        with Session(get_engine()) as session, session.begin():
            booking = session.scalars(select(Rsvp).where(Rsvp.activity_id == activity.id)).one()
            booking.cancellation_reason = "removed_by_host"

    listed = next(item for item in world.search() if item["id"] == str(activity.id))
    detail = _get(world, activity.public_slug)

    assert listed["meeting_point"] is None
    assert detail["meeting_point"] == ("Private door" if member else None)
    assert _get(world, activity.public_slug, world.host)["meeting_point"] == "Private door"
    assert "Private door" not in world.client.get(f"/share/activity/{activity.public_slug}").text
    calendar = world.client.get(f"{PATH}/{activity.public_slug}/ics", headers=world.host)
    assert calendar.status_code == 200
    assert "Private door" not in calendar.text
    for view in (listed, detail):
        venue = _venue(view)
        assert venue["name"] and venue["area_id"]
        assert venue["location_precision"] == ("exact" if member else "area")
        if member:
            assert venue["address"] == "Jalan SS 2/24, Petaling Jaya"
            assert venue["latitude"] == pytest.approx(3.11)
            assert venue["longitude"] == pytest.approx(101.62)
            assert venue["maps_url"] == activity_service.maps_url(
                str(venue["name"]), "Jalan SS 2/24, Petaling Jaya"
            )
        else:
            assert venue["address"] is None
            assert venue["latitude"] == pytest.approx(3.1073)
            assert venue["longitude"] == pytest.approx(101.6067)
            assert venue["maps_url"] is None


@pytest.mark.parametrize("as_host", [False, True])
def test_inv20_nearby_membership_depends_only_on_area_centroid(world: World, as_host: bool) -> None:
    activity = world.activity(day=1)
    headers = world.host if as_host else world.viewer

    def includes(lat: float, lon: float) -> bool:
        result = world.client.get(
            PATH,
            headers=headers,
            params={
                "latitude": lat,
                "longitude": lon,
                "radius_m": 100,
                "from_at": WINDOW.isoformat(),
                "until_at": (WINDOW + timedelta(days=2)).isoformat(),
            },
        )
        assert result.status_code == 200
        return any(item["id"] == str(activity.id) for item in result.json()["items"])

    for point in ("SRID=4326;POINT(101.62 3.11)", "SRID=4326;POINT(101.6067 3.1073)", None):
        with Session(get_engine()) as session, session.begin():
            session.get_one(Venue, activity.venue_id).location = point
        assert includes(3.1073, 101.6067)
        assert not includes(3.11, 101.62)


@pytest.mark.parametrize("expired", [False, True])
def test_inv20_offer_address_access_without_expiry_worker(world: World, expired: bool) -> None:
    activity = world.activity(day=1)
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, activity.id).meeting_point = "By the ramp"
    world.rsvp(
        activity,
        world.viewer_id,
        "offered",
        expires=datetime.now(UTC) + timedelta(minutes=-1 if expired else 1),
    )
    activity_detail = _get(world, activity.public_slug)
    assert activity_detail["meeting_point"] == (None if expired else "By the ramp")
    detail = _venue(activity_detail)
    listing = _venue(next(item for item in world.search() if item["id"] == str(activity.id)))
    suggestions = world.client.get(
        "/api/v1/venues",
        headers=world.viewer,
        params={
            "area_id": str(detail["area_id"]),
        },
    )
    assert suggestions.status_code == 200
    assert bool(suggestions.json()) is not expired
    for venue in (detail, listing):
        assert (venue["address"] is None) is expired
        assert (venue["maps_url"] is None) is expired
    assert detail["id"] == str(activity.venue_id)
    with Session(get_engine()) as session, session.begin():
        (projected,) = activity_service.activity_views(
            session, world.viewer_id, [activity.id], app.state.activity_rsvp_hooks
        )
        assert (projected.venue.address is None) is expired
        assert projected.meeting_point is None


def test_inv20_host_sees_the_address(world: World) -> None:
    activity = world.activity(day=1)
    response = world.client.get(
        PATH,
        headers=world.host,
        params={
            "from_at": WINDOW.isoformat(),
            "until_at": (WINDOW + timedelta(days=60)).isoformat(),
        },
    )

    listed = next(item for item in response.json()["items"] if item["id"] == str(activity.id))
    for view in (listed, _get(world, str(activity.id), world.host)):
        assert _venue(view)["address"] == "Jalan SS 2/24, Petaling Jaya"
        assert _venue(view)["location_precision"] == "exact"
        assert str(_venue(view)["maps_url"]).startswith("https://www.google.com/maps/search/")


def test_inv20_host_and_member_get_area_precision_for_a_venue_without_a_point(world: World) -> None:
    activity = world.activity(day=1)
    world.rsvp(activity, world.viewer_id, "confirmed")
    with Session(get_engine()) as session, session.begin():
        session.get_one(Venue, activity.venue_id).location = None

    for headers in (world.host, world.viewer):
        venue = _venue(_get(world, activity.public_slug, headers))
        assert venue["location_precision"] == "area"
        assert venue["address"] == "Jalan SS 2/24, Petaling Jaya"
        assert venue["latitude"] == pytest.approx(3.1073)
        assert venue["longitude"] == pytest.approx(101.6067)


# Activity page fields (T-W2.06)


def test_maps_url_is_one_search_query_for_name_and_address() -> None:
    url = activity_service.maps_url("Dewan SS2 & Court 3", "Jalan SS 2/24, Petaling Jaya")

    assert url == (
        "https://www.google.com/maps/search/?api=1&query="
        "Dewan+SS2+%26+Court+3%2C+Jalan+SS+2%2F24%2C+Petaling+Jaya"
    )


def test_organiser_name_is_the_hosts_display_name_on_detail_and_list(world: World) -> None:
    with Session(get_engine()) as session, session.begin():
        session.get_one(User, world.host_id).display_name = "Nurul Aisyah binti Rahman"
    activity = world.activity(day=1)

    listed = next(item for item in world.search() if item["id"] == str(activity.id))
    detail = _get(world, activity.public_slug)

    assert listed["organiser_name"] == detail["organiser_name"] == "Nurul Aisyah binti Rahman"


@pytest.mark.parametrize(
    ("activity_status", "rsvp_status", "member"),
    [
        ("cancelled", "withdrawn", False),
        ("cancelled", "cancelled", False),
        ("completed", "confirmed", True),
        ("completed", "waitlisted", False),
    ],
)
def test_a_former_participant_reads_a_past_activity_with_the_same_inv20_limits(
    world: World, activity_status: str, rsvp_status: str, member: bool
) -> None:
    activity = world.activity(day=1, status=activity_status)
    world.rsvp(activity, world.viewer_id, rsvp_status)

    detail = _get(world, activity.public_slug)

    assert detail["status"] == activity_status
    venue = _venue(detail)
    assert (venue["address"] is not None) is member
    assert (venue["maps_url"] is not None) is member


@pytest.mark.parametrize("activity_status", ["cancelled", "completed"])
def test_a_past_activity_stays_hidden_from_users_who_never_joined(
    world: World, activity_status: str
) -> None:
    activity = world.activity(day=1, status=activity_status)

    response = world.client.get(f"{PATH}/{activity.public_slug}", headers=world.viewer)

    assert response.status_code == 404
    assert _get(world, activity.public_slug, world.host)["status"] == activity_status


def test_a_draft_stays_hidden_even_from_a_user_with_an_rsvp(world: World) -> None:
    draft = world.activity(day=1, status="draft")
    world.rsvp(draft, world.viewer_id, "cancelled")

    response = world.client.get(f"{PATH}/{draft.public_slug}", headers=world.viewer)

    assert response.status_code == 404
