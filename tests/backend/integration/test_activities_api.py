import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.users.models import User, UserRole

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
PATH = "/api/v1/activities"
FUTSAL = "498d10d3-df01-4dec-a2bc-2c181696f57c"
START = datetime(2040, 1, 7, 10, tzinfo=UTC)
END = START + timedelta(hours=1)


@dataclass(frozen=True)
class Actors:
    client: TestClient
    owner: dict[str, str]
    other: dict[str, str]
    participant: dict[str, str]
    venue_name: str


@pytest.fixture
def actors() -> Iterator[Actors]:
    key = token_urlsafe(48)
    user_ids = [uuid4() for _ in range(3)]
    venue_name = f"Activity test {uuid4()}"
    with Session(get_engine()) as session, session.begin():
        for user_id, role in zip(user_ids, ("organiser", "organiser", "participant"), strict=True):
            session.add(
                User(
                    id=user_id,
                    email=f"{user_id}@example.com",
                    password_hash="fixture",
                    display_name="Activity test account",
                    email_verified_at=datetime.now(UTC),  # as backfilled by migration 0012
                )
            )
            session.flush()
            session.add(UserRole(user_id=user_id, role=role))
    app.dependency_overrides[get_signing_key] = lambda: key
    headers = [
        {"Authorization": f"Bearer {issue_access_token(user_id, key, datetime.now(UTC))}"}
        for user_id in user_ids
    ]
    try:
        with TestClient(app) as client:
            yield Actors(client, headers[0], headers[1], headers[2], venue_name)
    finally:
        app.dependency_overrides.pop(get_signing_key)
        with Session(get_engine()) as session, session.begin():
            session.execute(
                text("""
                DELETE FROM scheduled_tasks WHERE activity_id IN (
                    SELECT id FROM activities WHERE organiser_id = ANY(:owners)
                )
                """),
                {"owners": user_ids},
            )
            session.execute(
                text("""
                DELETE FROM outbox_events WHERE aggregate_type = 'activity' AND aggregate_id IN (
                    SELECT id FROM activities WHERE organiser_id = ANY(:owners)
                )
                """),
                {"owners": user_ids},
            )
            session.execute(delete(Activity).where(Activity.organiser_id.in_(user_ids)))
            session.execute(delete(Venue).where(Venue.name == venue_name))
            session.execute(delete(User).where(User.id.in_(user_ids)))


def _draft(actor: Actors, longitude: float = 101.68) -> dict[str, object]:
    return {
        "category_id": FUTSAL,
        "title": "Evening futsal",
        "starts_at": START.isoformat(),
        "ends_at": END.isoformat(),
        "min_players": 2,
        "max_players": 8,
        "venue": {
            "name": actor.venue_name,
            "address": "Test court",
            "latitude": 3.13,
            "longitude": longitude,
        },
    }


def _create(actor: Actors, payload: dict[str, object]) -> dict[str, object]:
    result = actor.client.post(PATH, headers=actor.owner, json=payload)
    assert result.status_code == 201, result.text
    body: dict[str, object] = result.json()
    return body


def test_activity_lifecycle_checks_ownership_and_version(actors: Actors) -> None:
    client = actors.client
    # D-12: any verified account can host; there is no organiser role check.
    assert client.post(PATH, headers=actors.participant, json=_draft(actors)).status_code == 201
    created = _create(actors, _draft(actors))
    path = f"{PATH}/{created['id']}"
    assert (created["status"], created["version"], created["currency"]) == ("draft", 1, "MYR")
    assert client.get(path, headers=actors.owner).status_code == 200
    assert client.get(path, headers=actors.participant).status_code == 404
    assert (
        client.patch(path, headers=actors.other, json={"version": 1, "title": "Other"}).status_code
        == 404
    )
    invalid = client.patch(path, headers=actors.owner, json={"version": 1, "min_players": 9})
    assert invalid.status_code == 422
    assert client.get(path, headers=actors.owner).json()["version"] == 1

    updated = client.patch(path, headers=actors.owner, json={"version": 1, "title": "New title"})
    assert updated.status_code == 200
    assert updated.json()["version"] == 2
    stale = client.post(f"{path}/publish", headers=actors.owner, json={"version": 1})
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "STALE_ACTIVITY_VERSION"
    published = client.post(f"{path}/publish", headers=actors.owner, json={"version": 2})
    assert published.status_code == 200
    assert (published.json()["status"], published.json()["version"]) == ("published", 3)
    assert client.get(path, headers=actors.participant).json()["title"] == "New title"

    cancelled = client.post(f"{path}/cancel", headers=actors.owner, json={"version": 3})
    assert cancelled.status_code == 200
    assert (cancelled.json()["status"], cancelled.json()["version"]) == ("cancelled", 4)
    assert cancelled.json()["cancelled_at"] is not None
    assert client.get(path, headers=actors.participant).status_code == 404
    assert client.get(path, headers=actors.owner).json()["status"] == "cancelled"
    denied = client.patch(path, headers=actors.owner, json={"version": 4, "title": "Denied"})
    assert denied.status_code == 409 and denied.json()["error"]["code"] == "ACTIVITY_CANCELLED"


def test_discovery_filters_half_open_time_and_distance_and_pages_by_id(actors: Actors) -> None:
    client = actors.client
    first = _create(actors, _draft(actors))
    payload = _draft(actors)
    payload.pop("venue")
    venue = first["venue"]
    assert isinstance(venue, dict)
    payload["venue_id"] = venue["id"]
    second = _create(actors, payload)
    far = _create(actors, _draft(actors, longitude=103.5))
    private = _create(actors, payload)

    for activity in (first, second, far):
        path = f"{PATH}/{activity['id']}/publish"
        assert client.post(path, headers=actors.owner, json={"version": 1}).status_code == 200

    params: dict[str, str | int | float] = {
        "category_id": FUTSAL,
        "from_at": START.isoformat(),
        "until_at": END.isoformat(),
        "latitude": 3.13,
        "longitude": 101.68,
        "radius_m": 500,
        "limit": 1,
    }
    page = client.get(PATH, headers=actors.participant, params=params)
    assert page.status_code == 200, page.text
    cursor = page.json()["next_cursor"]
    assert cursor
    next_page = client.get(PATH, headers=actors.participant, params={**params, "cursor": cursor})
    assert next_page.status_code == 200, next_page.text
    ids = [page.json()["items"][0]["id"], next_page.json()["items"][0]["id"]]
    assert ids == sorted([str(first["id"]), str(second["id"])])
    assert next_page.json()["next_cursor"] is None

    adjacent = client.get(
        PATH,
        headers=actors.participant,
        params={
            **params,
            "from_at": END.isoformat(),
            "until_at": (END + timedelta(hours=1)).isoformat(),
        },
    )
    assert adjacent.status_code == 200 and adjacent.json()["items"] == []
    assert (
        client.get(PATH, headers=actors.participant, params={"latitude": 3.13}).status_code == 422
    )
    assert (
        client.get(PATH, headers=actors.participant, params={"cursor": "invalid"}).status_code
        == 422
    )
    mine = client.get(PATH, headers=actors.participant, params={"mine": "true"})
    assert mine.status_code == 200 and mine.json()["items"] == []
    owned = client.get(PATH, headers=actors.owner, params={"mine": "true"})
    assert owned.status_code == 200
    assert {item["id"] for item in owned.json()["items"]} == {
        first["id"],
        second["id"],
        far["id"],
        private["id"],
    }
    other_owned = client.get(PATH, headers=actors.other, params={"mine": "true"})
    assert other_owned.status_code == 200 and other_owned.json()["items"] == []


def test_concurrent_activity_updates_only_accept_one_version(actors: Actors) -> None:
    activity = _create(actors, _draft(actors))
    path = f"{PATH}/{activity['id']}"
    barrier = Barrier(2)

    def update(title: str) -> tuple[int, str]:
        with TestClient(app) as client:
            barrier.wait(timeout=10)
            response = client.patch(path, headers=actors.owner, json={"version": 1, "title": title})
            if response.status_code == 200:
                return response.status_code, title
            return response.status_code, str(response.json()["error"]["code"])

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(update, "First title")
        second = pool.submit(update, "Second title")
        results = [first.result(timeout=15), second.result(timeout=15)]
    assert sorted(status for status, _ in results) == [200, 409]
    assert (409, "STALE_ACTIVITY_VERSION") in results
    winner = next(value for status, value in results if status == 200)
    saved = actors.client.get(path, headers=actors.owner).json()
    assert saved["version"] == 2 and saved["title"] == winner


def test_creation_validates_timezone_and_existing_references(actors: Actors) -> None:
    for values in ({"starts_at": "2040-01-07T10:00:00"}, {"category_id": str(uuid4())}):
        response = actors.client.post(PATH, headers=actors.owner, json={**_draft(actors), **values})
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_FAILED"
    result = actors.client.get(PATH, headers=actors.owner, params={"mine": "true"})
    assert result.status_code == 200 and result.json()["items"] == []
