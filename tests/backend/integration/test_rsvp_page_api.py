"""T-W3.02: join attribution (source, impression_id, O1 consent) and `ActivityView.viewer`."""

import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import RsvpStatusHistory
from gatherx.modules.users.models import User, UserRole

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]

HOST, ADA, BEN, CAI, DAN = range(5)


@dataclass
class World:
    client: TestClient
    users: list[UUID]
    secret: str
    category: UUID
    venue: UUID
    slots: int = 0

    def headers(self, actor: int, key: str | None = None) -> dict[str, str]:
        token = issue_access_token(self.users[actor], self.secret, datetime.now(UTC))
        headers = {"Authorization": f"Bearer {token}"}
        if key is not None:
            headers["Idempotency-Key"] = key
        return headers

    def activity(
        self, *, max_players: int = 2, waitlist: int = 1, skill: tuple[int, int] = (1, 5)
    ) -> UUID:
        activity_id = uuid4()
        # Each activity gets its own slot, so one user's bookings never overlap (INV-03).
        self.slots += 1
        starts = datetime.now(UTC) + timedelta(days=2, hours=3 * self.slots)
        with Session(get_engine()) as session, session.begin():
            session.add(
                Activity(
                    id=activity_id,
                    organiser_id=self.users[HOST],
                    category_id=self.category,
                    venue_id=self.venue,
                    title="Viewer test",
                    description="",
                    status="published",
                    time_range=Range(starts, starts + timedelta(hours=2)),
                    min_players=1,
                    max_players=max_players,
                    waitlist_capacity=waitlist,
                    fee_minor_units=0,
                    skill_min=skill[0],
                    skill_max=skill[1],
                )
            )
        return activity_id

    def join(self, actor: int, activity: UUID, **body: object) -> Any:
        return self.client.post(
            f"/api/v1/activities/{activity}/rsvps",
            headers=self.headers(actor, f"join-{uuid4()}"),
            json={"version": 1, **body},
        )

    def leave(self, actor: int, rsvp: dict[str, Any]) -> Any:
        return self.client.post(
            f"/api/v1/rsvps/{rsvp['id']}/cancel",
            headers=self.headers(actor),
            json={"version": rsvp["version"]},
        )

    def viewer(self, actor: int, activity: UUID) -> dict[str, Any]:
        response = self.client.get(f"/api/v1/activities/{activity}", headers=self.headers(actor))
        assert response.status_code == 200, response.text
        viewer: dict[str, Any] = response.json()["viewer"]
        return viewer

    def consent(self, actor: int) -> str:
        response = self.client.post(
            "/api/v1/consents",
            headers=self.headers(actor),
            json={"consent_type": "research", "consent_version": "test-1"},
        )
        assert response.status_code == 201, response.text
        consent_id: str = response.json()["id"]
        return consent_id

    def impression(self, actor: int, activity: UUID) -> UUID:
        """One served impression of this activity for this user, as For You stores it."""
        request_id, impression_id = uuid4(), uuid4()
        now = datetime.now(UTC)
        with Session(get_engine()) as session, session.begin():
            session.execute(
                text("""
                INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version,
                    config_hash, feature_schema, candidate_count, context, generated_at)
                VALUES (:id, 'test', :user, 'test-v0', repeat('0', 64), 'test', 1, '{}', :now)
                """),
                {"id": request_id, "user": self.users[actor], "now": now},
            )
            session.execute(
                text("""
                INSERT INTO recommendation_candidates (recommendation_request_id, activity_id,
                    rank, score, features)
                VALUES (:request, :activity, 1, 1.0, '{}')
                """),
                {"request": request_id, "activity": activity},
            )
            session.execute(
                text("""
                INSERT INTO recommendation_impressions (id, recommendation_request_id,
                    activity_id, position, relevance_score, final_score, served_at)
                VALUES (:id, :request, :activity, 1, 1.0, 1.0, :now)
                """),
                {"id": impression_id, "request": request_id, "activity": activity, "now": now},
            )
        return impression_id

    def join_rows(self, rsvp_id: str) -> list[tuple[str | None, UUID | None]]:
        with Session(get_engine()) as session:
            rows = session.execute(
                select(RsvpStatusHistory.source, RsvpStatusHistory.impression_id)
                .where(
                    RsvpStatusHistory.rsvp_id == UUID(rsvp_id), RsvpStatusHistory.reason == "join"
                )
                .order_by(RsvpStatusHistory.created_at, RsvpStatusHistory.id)
            ).all()
        return [(row[0], row[1]) for row in rows]


@pytest.fixture
def world() -> Iterator[World]:
    secret = token_urlsafe(48)
    users = [uuid4() for _ in range(5)]
    venue = uuid4()
    with Session(get_engine()) as session, session.begin():
        category = session.scalars(select(Category.id).where(Category.code == "futsal")).one()
        area = session.scalars(select(Region.id).where(Region.code == "my-kl-city-centre")).one()
        session.add_all(
            User(
                id=user_id,
                email=f"{user_id.hex}@example.com",
                password_hash="fixture",
                display_name=f"Viewer test {index}",
                # CAI never verified the email address.
                email_verified_at=None if index == CAI else datetime.now(UTC),
            )
            for index, user_id in enumerate(users)
        )
        session.flush()
        session.add_all(UserRole(user_id=user_id, role="participant") for user_id in users)
        session.add(
            Venue(
                id=venue,
                name=f"Viewer venue {venue}",
                address="1 Test Road",
                area_id=area,
                created_by=users[HOST],
            )
        )
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            yield World(client, users, secret, category, venue)
    finally:
        app.dependency_overrides.pop(get_signing_key)


# Join attribution -------------------------------------------------------------------------


def test_join_with_consent_stores_source_and_own_impression(world: World) -> None:
    activity = world.activity()
    world.consent(ADA)
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source="for_you", impression_id=str(impression))
    assert joined.status_code == 201, joined.text
    assert world.join_rows(joined.json()["id"]) == [("for_you", impression)]


def test_an_impression_not_served_to_this_user_for_this_activity_is_dropped(world: World) -> None:
    activity, other = world.activity(), world.activity()
    world.consent(ADA)
    world.consent(BEN)
    someone_elses = world.impression(BEN, activity)
    another_activity = world.impression(ADA, other)
    first = world.join(ADA, activity, source="for_you", impression_id=str(someone_elses))
    assert first.status_code == 201, first.text
    assert world.join_rows(first.json()["id"]) == [("for_you", None)]
    unknown = world.join(BEN, other, source="search", impression_id=str(another_activity))
    assert unknown.status_code == 201, unknown.text
    assert world.join_rows(unknown.json()["id"]) == [("search", None)]


def test_without_research_consent_no_attribution_is_stored(world: World) -> None:
    activity = world.activity()
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source="for_you", impression_id=str(impression))
    assert joined.status_code == 201, joined.text
    assert world.join_rows(joined.json()["id"]) == [(None, None)]


def test_withdrawing_research_consent_clears_join_attribution(world: World) -> None:
    activity = world.activity()
    consent = world.consent(ADA)
    impression = world.impression(ADA, activity)
    joined = world.join(ADA, activity, source="for_you", impression_id=str(impression))
    assert world.join_rows(joined.json()["id"]) == [("for_you", impression)]
    withdrawn = world.client.delete(f"/api/v1/consents/{consent}", headers=world.headers(ADA))
    assert withdrawn.status_code == 204, withdrawn.text
    assert world.join_rows(joined.json()["id"]) == [(None, None)]
    with Session(get_engine()) as session:
        assert (
            session.scalar(
                text("SELECT count(*) FROM recommendation_impressions WHERE id = :id"),
                {"id": impression},
            )
            == 0
        )


def test_each_join_keeps_its_own_source(world: World) -> None:
    activity = world.activity()
    world.consent(ADA)
    first = world.join(ADA, activity, source="for_you")
    assert world.leave(ADA, first.json()).status_code == 200
    again = world.client.post(
        f"/api/v1/activities/{activity}/rsvps",
        headers=world.headers(ADA, "rejoin"),
        json={"version": 1, "source": "explore"},
    )
    assert again.status_code == 201, again.text
    assert again.json()["id"] == first.json()["id"]  # a re-join reuses the RSVP row (§7.2)
    assert world.join_rows(first.json()["id"]) == [("for_you", None), ("explore", None)]


def test_the_old_join_body_still_works_and_unknown_values_are_refused(world: World) -> None:
    activity = world.activity()
    old = world.join(ADA, activity)  # {"version": 1}, as the frozen Android app sends
    assert old.status_code == 201, old.text
    assert world.join_rows(old.json()["id"]) == [(None, None)]
    for body in ({"source": "billboard"}, {"impression_id": "not-a-uuid"}, {"extra": 1}):
        refused = world.join(BEN, activity, **body)
        assert refused.status_code == 422, body


# ActivityView.viewer -----------------------------------------------------------------------


def test_viewer_roles_and_actions_follow_the_booking(world: World) -> None:
    activity = world.activity(max_players=1, waitlist=1)
    assert world.viewer(HOST, activity) == {
        "role": "host",
        "rsvp": None,
        "actions": ["manage"],
        "join_blocked": None,
    }
    assert world.viewer(ADA, activity) == {
        "role": "visitor",
        "rsvp": None,
        "actions": ["join"],
        "join_blocked": None,
    }
    member = world.join(ADA, activity).json()
    viewer = world.viewer(ADA, activity)
    assert (viewer["role"], viewer["actions"]) == ("member", ["leave"])
    assert (viewer["rsvp"]["id"], viewer["rsvp"]["version"]) == (member["id"], member["version"])
    assert world.viewer(BEN, activity)["actions"] == ["join_waitlist"]
    queued = world.join(BEN, activity).json()
    viewer = world.viewer(BEN, activity)
    assert (viewer["role"], viewer["actions"], viewer["rsvp"]["status"]) == (
        "waitlisted",
        ["leave"],
        "waitlisted",
    )
    # The seat frees: BEN is offered it, with a deadline.
    assert world.leave(ADA, member).status_code == 200
    viewer = world.viewer(BEN, activity)
    assert (viewer["role"], viewer["actions"]) == ("offered", ["accept_offer", "decline_offer"])
    assert viewer["rsvp"]["id"] == queued["id"]
    assert viewer["rsvp"]["offer_expires_at"] is not None
    # ADA left; the seat is offered and the waitlist has room again.
    assert world.viewer(ADA, activity)["actions"] == ["join_waitlist"]


def test_waitlist_position_is_computed_when_read(world: World) -> None:
    activity = world.activity(max_players=1, waitlist=3)
    member = world.join(ADA, activity).json()
    assert world.viewer(ADA, activity)["rsvp"]["position"] is None
    first = world.join(BEN, activity).json()
    world.join(DAN, activity)
    assert world.viewer(BEN, activity)["rsvp"]["position"] == 1
    assert world.viewer(DAN, activity)["rsvp"]["position"] == 2
    # Someone ahead leaves the waitlist: the next read moves DAN up.
    assert world.leave(BEN, first).status_code == 200
    assert world.viewer(DAN, activity)["rsvp"]["position"] == 1
    # The seat frees and DAN is offered it: an offer has no queue position.
    assert world.leave(ADA, member).status_code == 200
    viewer = world.viewer(DAN, activity)
    assert (viewer["role"], viewer["rsvp"]["position"]) == ("offered", None)


def test_viewer_is_in_lists_too(world: World) -> None:
    activity = world.activity()
    world.join(ADA, activity)
    page = world.client.get(
        "/api/v1/activities", headers=world.headers(ADA), params={"limit": 100}
    ).json()
    mine = next(item for item in page["items"] if item["id"] == str(activity))
    assert mine["viewer"]["role"] == "member"


def test_join_blocked_says_why(world: World) -> None:
    full = world.activity(max_players=1, waitlist=0)
    world.join(ADA, full)
    assert world.viewer(BEN, full) == {
        "role": "visitor",
        "rsvp": None,
        "actions": [],
        "join_blocked": "full",
    }
    assert world.viewer(CAI, world.activity())["join_blocked"] == "email_not_verified"
    # Without a rating only an open-level activity can be joined; with one, it must fit.
    advanced = world.activity(skill=(3, 5))
    assert world.viewer(BEN, advanced)["join_blocked"] == "level"
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text(
                "INSERT INTO user_interests (user_id, category_id, self_skill) VALUES (:u, :c, 4)"
            ),
            {"u": world.users[BEN], "c": world.category},
        )
    assert world.viewer(BEN, advanced)["actions"] == ["join"]
    started = world.activity()
    member = world.join(ADA, started).json()
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("""
            UPDATE activities SET time_range = tstzrange(now() - interval '1 hour',
                now() + interval '1 hour') WHERE id = :id
            """),
            {"id": started},
        )
    assert world.viewer(BEN, started)["join_blocked"] == "started"
    assert world.viewer(ADA, started)["actions"] == []  # no leaving once it has started
    assert member["status"] == "confirmed"


def test_a_withdrawn_member_sees_why_a_cancelled_activity_cannot_be_joined(world: World) -> None:
    activity = world.activity()
    world.join(ADA, activity)
    cancelled = world.client.post(
        f"/api/v1/activities/{activity}/cancel", headers=world.headers(HOST), json={"version": 1}
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["viewer"]["role"] == "host"
    assert world.viewer(ADA, activity) == {
        "role": "visitor",
        "rsvp": None,
        "actions": [],
        "join_blocked": "cancelled",
    }
