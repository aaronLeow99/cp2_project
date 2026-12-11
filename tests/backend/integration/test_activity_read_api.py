"""Activity read API for the web (T-W2.01): slug lookup, filters, seat counts, limited view."""

import os
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities import service as activity_service
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.users.models import User, UserRole

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
PATH = "/api/v1/activities"
BADMINTON = "c619b919-e3e0-4168-b1d6-a2361830a622"
FUTSAL = "498d10d3-df01-4dec-a2bc-2c181696f57c"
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

    def user(self, role: str = "participant") -> UUID:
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
            session.flush()
            session.add(UserRole(user_id=user_id, role=role))
        self.users.append(user_id)
        return user_id

    def activity(
        self,
        *,
        area: str = "my-sgr-petaling-jaya",
        title: str = "Weeknight doubles",
        category: str = BADMINTON,
        day: int = 0,
        fee: int = 0,
        status: str = "published",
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
            start = WINDOW + timedelta(days=day, hours=12)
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
                skill_min=1,
                skill_max=5,
                status=status,
            )
            session.add(activity)
        return activity


@pytest.fixture
def world() -> Iterator[World]:
    key = token_urlsafe(48)
    app.dependency_overrides[get_signing_key] = lambda: key
    with TestClient(app) as client:
        state = World(client, key, uuid4(), uuid4())
        state.host_id = state.user("organiser")
        state.viewer_id = state.user()
        try:
            yield state
        finally:
            app.dependency_overrides.pop(get_signing_key)
            with Session(get_engine()) as session, session.begin():
                activities = select(Activity.id).where(Activity.organiser_id == state.host_id)
                session.execute(
                    text("DELETE FROM rsvp_status_history WHERE rsvp_id IN "
                         "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))"),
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
    start = WINDOW + timedelta(days=20)

    response = world.client.post(
        PATH,
        headers=world.host,
        json={
            "category_id": FUTSAL,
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
