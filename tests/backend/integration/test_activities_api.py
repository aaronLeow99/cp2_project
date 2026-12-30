import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response as ApiResponse
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Venue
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
SPORTS = "6a1f6a4b-f2aa-4712-8d23-d405e03c7266"
START = datetime.now(UTC) + timedelta(days=28)
END = START + timedelta(hours=1)


@dataclass(frozen=True)
class Actors:
    client: TestClient
    owner: dict[str, str]
    other: dict[str, str]
    participant: dict[str, str]
    venue_name: str
    other_id: UUID


@pytest.fixture
def actors() -> Iterator[Actors]:
    key = token_urlsafe(48)
    user_ids = [uuid4() for _ in range(3)]
    venue_name = f"Activity test {uuid4()}"
    with Session(get_engine()) as session, session.begin():
        for user_id in user_ids:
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
    app.dependency_overrides[get_signing_key] = lambda: key
    headers = [
        {"Authorization": f"Bearer {issue_access_token(user_id, key, datetime.now(UTC))}"}
        for user_id in user_ids
    ]
    try:
        with TestClient(app) as client:
            yield Actors(client, headers[0], headers[1], headers[2], venue_name, user_ids[1])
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
            bookings = "SELECT id FROM rsvps WHERE user_id = ANY(:owners)"
            session.execute(
                text(f"""
                DELETE FROM outbox_events WHERE aggregate_type = 'rsvp'
                AND aggregate_id IN ({bookings})
                """),
                {"owners": user_ids},
            )
            for statement in (
                f"DELETE FROM scheduled_tasks WHERE rsvp_id IN ({bookings})",
                f"DELETE FROM attendance_labels WHERE rsvp_id IN ({bookings})",
                f"DELETE FROM attendance_events WHERE rsvp_id IN ({bookings})",
                f"DELETE FROM rsvp_status_history WHERE rsvp_id IN ({bookings})",
                "DELETE FROM rsvp_request_receipts WHERE user_id = ANY(:owners)",
                "DELETE FROM rsvps WHERE user_id = ANY(:owners)",
            ):
                session.execute(text(statement), {"owners": user_ids})
            session.execute(delete(Activity).where(Activity.organiser_id.in_(user_ids)))
            session.execute(delete(Venue).where(Venue.created_by.in_(user_ids)))
            session.execute(delete(User).where(User.id.in_(user_ids)))


def _draft(actor: Actors, longitude: float = 101.68) -> dict[str, object]:
    return {
        "category_id": SPORTS,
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


def test_creator_scoped_venues_do_not_disclose_other_hosts(actors: Actors) -> None:
    client = actors.client
    created = _create(actors, _draft(actors))
    original = created["venue"]
    assert isinstance(original, dict)
    published = client.post(
        f"{PATH}/{created['id']}/publish", headers=actors.owner, json={"version": 1}
    )
    assert published.status_code == 200
    for reference in (created["id"], created["public_slug"]):
        detail = client.get(f"{PATH}/{reference}", headers=actors.other)
        assert detail.status_code == 200
        venue = detail.json()["venue"]
        assert venue["id"] == original["id"]
        assert venue["address"] is None and venue["maps_url"] is None
        assert venue["location_precision"] == "area"
    query = {"area_id": original["area_id"]}
    path = "/api/v1/venues"
    suggestions = client.get(path, headers=actors.other, params=query)
    assert suggestions.status_code == 200 and suggestions.json() == []
    draft = _draft(actors)
    draft.pop("venue")
    hidden = client.post(PATH, headers=actors.other, json={**draft, "venue_id": original["id"]})
    missing = client.post(PATH, headers=actors.other, json={**draft, "venue_id": str(uuid4())})
    assert hidden.status_code == missing.status_code == 404
    assert hidden.json()["error"]["code"] == missing.json()["error"]["code"]
    data = {**query, "name": actors.venue_name, "address": "Another address"}
    other = client.post(path, headers=actors.other, json=data)
    assert other.status_code == 200
    assert other.json()["id"] != original["id"]
    assert other.json()["address"] == "Another address"
    reused = client.post(PATH, headers=actors.other, json=_draft(actors))
    assert reused.status_code == 201
    assert reused.json()["venue"]["id"] == other.json()["id"]
    assert reused.json()["venue"]["address"] == "Another address"
    suggestions = client.get(path, headers=actors.other, params=query)
    assert other.json()["address_conflict"] is False
    assert suggestions.json() == [
        {key: other.json()[key] for key in ("id", "area_id", "name", "address")}
    ]
    rejected = client.patch(
        f"{PATH}/{reused.json()['id']}",
        headers=actors.other,
        json={"venue_id": original["id"], "version": 1},
    )
    assert rejected.status_code == 404


def test_owned_venue_list_excludes_the_confirmed_participants_foreign_venue(actors: Actors) -> None:
    client = actors.client
    created = _create(actors, _draft(actors))
    original = created["venue"]
    assert isinstance(original, dict)
    published = client.post(
        f"{PATH}/{created['id']}/publish", headers=actors.owner, json={"version": 1}
    )
    assert published.status_code == 200, published.text
    joined = _join(actors, actors.other, created["id"])
    assert joined.status_code == 201, joined.text
    assert joined.json()["status"] == "confirmed"

    query = {"area_id": original["area_id"]}
    path = "/api/v1/venues"
    own = client.post(
        path,
        headers=actors.other,
        json={**query, "name": actors.venue_name, "address": "My court"},
    )
    assert own.status_code == 200, own.text
    owned = {key: own.json()[key] for key in ("id", "area_id", "name", "address")}
    foreign = {key: original[key] for key in ("id", "area_id", "name", "address")}
    expected = sorted([owned, foreign], key=lambda venue: venue["id"])

    for params in (query, {**query, "owned_only": "false"}):
        suggestions = client.get(path, headers=actors.other, params=params)
        assert suggestions.status_code == 200, suggestions.text
        assert suggestions.json() == expected
    suggestions = client.get(path, headers=actors.other, params={**query, "owned_only": "true"})
    assert suggestions.status_code == 200, suggestions.text
    assert suggestions.json() == [owned]
    for params in ({"q": actors.venue_name}, {**query, "q": actors.venue_name}, {}):
        searched = client.get(path, headers=actors.other, params=params)
        assert searched.status_code == 200
        assert searched.json() == expected
    assert client.get(path, headers=actors.other, params={"q": "My court"}).json() == [owned]
    assert client.get(path, headers=actors.other, params={"q": "Test court"}).json() == [foreign]
    for params in ({"q": actors.venue_name, "owned_only": True}, {"owned_only": True}):
        assert client.get(path, headers=actors.other, params=params).json() == [owned]
    assert (
        client.get(path, headers=actors.participant, params={"q": actors.venue_name}).json() == []
    )


def test_expired_offer_cannot_authorize_venue_writes(actors: Actors) -> None:
    original = _create(actors, _draft(actors))
    venue = original["venue"]
    assert isinstance(venue, dict)
    with Session(get_engine()) as session, session.begin():
        activity = session.get_one(Activity, UUID(str(original["id"])))
        session.add(
            Rsvp(
                id=uuid4(),
                activity_id=activity.id,
                user_id=actors.other_id,
                status="offered",
                time_range=activity.time_range,
                offer_expires_at=datetime.now(UTC) - timedelta(minutes=1),
            )
        )
    payload = _draft(actors)
    own = actors.client.post(PATH, headers=actors.other, json=payload)
    assert own.status_code == 201
    payload.pop("venue")
    create = actors.client.post(
        PATH, headers=actors.other, json=payload | {"venue_id": venue["id"]}
    )
    patch = actors.client.patch(
        f"{PATH}/{own.json()['id']}",
        headers=actors.other,
        json={"venue_id": venue["id"], "version": 1},
    )
    assert create.status_code == patch.status_code == 404


def test_create_key_is_atomic_and_account_scoped(actors: Actors) -> None:
    headers = {**actors.owner, "Idempotency-Key": str(uuid4())}
    payload = _draft(actors)
    barrier = Barrier(2)

    def create() -> str:
        barrier.wait()
        response = actors.client.post(PATH, headers=headers, json=payload)
        assert response.status_code == 201, response.text
        return str(response.json()["id"])

    with ThreadPoolExecutor(2) as pool:
        first, second = list(pool.map(lambda _: create(), range(2)))
    assert first == second
    conflict = actors.client.post(PATH, headers=headers, json={**payload, "title": "Changed"})
    assert conflict.status_code == 422
    assert conflict.json()["error"]["code"] == "VALIDATION_FAILED"
    another_key = actors.client.post(
        PATH, headers={**headers, "Idempotency-Key": str(uuid4())}, json=payload
    )
    other_account = actors.client.post(PATH, headers={**headers, **actors.other}, json=payload)
    assert another_key.status_code == other_account.status_code == 201
    assert len({first, another_key.json()["id"], other_account.json()["id"]}) == 3
    published = actors.client.post(f"{PATH}/{first}/publish", headers=headers, json={"version": 1})
    assert published.status_code == 200
    replay = actors.client.post(PATH, headers=headers, json=payload)
    assert replay.status_code == 201
    assert replay.json()["id"] == first
    assert replay.json()["status"] == "published"


def test_create_and_venue_error_contract() -> None:
    documents = app.openapi()["paths"]
    create = documents[PATH]["post"]
    header = next(p for p in create["parameters"] if p["name"] == "Idempotency-Key")
    assert header["in"] == "header" and not header["required"]
    for operation, statuses in (
        (create, ("401", "403", "404", "422", "503")),
        (documents["/api/v1/venues"]["get"], ("401", "403", "422", "503")),
        (documents["/api/v1/venues"]["post"], ("401", "403", "422", "503")),
    ):
        for status in statuses:
            schema = operation["responses"][status]["content"]["application/json"]["schema"]
            assert schema["$ref"] == "#/components/schemas/ErrorEnvelope"


def test_activity_lifecycle_checks_ownership_and_version(actors: Actors) -> None:
    client = actors.client
    assert client.post(PATH, headers=actors.participant, json=_draft(actors)).status_code == 201
    created = _create(actors, _draft(actors))
    path = f"{PATH}/{created['id']}"
    assert (created["status"], created["version"], created["currency"]) == (
        "draft",
        1,
        "MYR",
    )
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


def test_discovery_filters_half_open_time_and_distance_and_pages_by_id(
    actors: Actors,
) -> None:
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
        "category_id": SPORTS,
        "from_at": START.isoformat(),
        "until_at": END.isoformat(),
        "latitude": 3.13,
        "longitude": 101.686,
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


def _publish(
    actors: Actors, activity: dict[str, object], host_plays: bool | None = None
) -> ApiResponse:
    body: dict[str, object] = {"version": activity["version"]}
    if host_plays is not None:
        body["host_plays"] = host_plays
    response: ApiResponse = actors.client.post(
        f"{PATH}/{activity['id']}/publish", headers=actors.owner, json=body
    )
    return response


def _join(actors: Actors, headers: dict[str, str], activity_id: object) -> ApiResponse:
    activity = actors.client.get(f"{PATH}/{activity_id}", headers=headers).json()
    body: dict[str, object] = {"version": activity["version"]}
    # Sports asks a participant for a level; the host's own level is not asked (T-W8.04).
    if activity["viewer"]["role"] != "host":
        body["level"] = "beginner"
    response: ApiResponse = actors.client.post(
        f"{PATH}/{activity_id}/rsvps",
        headers={**headers, "Idempotency-Key": token_urlsafe(12)},
        json=body,
    )
    return response


def _host_seats(activity_id: object) -> list[tuple[str, bool]]:
    with Session(get_engine()) as session:
        rows = session.execute(
            text("SELECT status, is_organiser FROM rsvps WHERE activity_id = :id"),
            {"id": activity_id},
        )
        return [(status, host) for status, host in rows if host]


def _cancel_rsvp(actors: Actors, rsvp: dict[str, object]) -> ApiResponse:
    response: ApiResponse = actors.client.post(
        f"/api/v1/rsvps/{rsvp['id']}/cancel",
        headers={**actors.owner, "Idempotency-Key": token_urlsafe(12)},
        json={"version": rsvp["version"]},
    )
    return response


def test_host_seat_counts_toward_capacity_and_cannot_be_left(actors: Actors) -> None:
    client = actors.client
    created = _create(actors, {**_draft(actors), "max_players": 2})
    path = f"{PATH}/{created['id']}"
    published = _publish(actors, created, host_plays=True)
    assert published.status_code == 200, published.text
    assert published.json()["confirmed_count"] == 1
    assert _host_seats(created["id"]) == [("confirmed", True)]

    joined = _join(actors, actors.participant, created["id"])
    assert joined.status_code == 201, joined.text
    assert joined.json()["status"] == "confirmed"
    # Two places: the host's seat and one participant fill the activity.
    full = _join(actors, actors.other, created["id"])
    assert full.status_code == 409
    assert full.json()["error"]["code"] == "ACTIVITY_FULL"

    mine = client.get(
        "/api/v1/users/me/rsvps", headers=actors.owner, params={"activity_id": created["id"]}
    ).json()["items"]
    assert len(mine) == 1
    left = _cancel_rsvp(actors, mine[0])
    assert left.status_code == 409
    assert left.json()["error"]["code"] == "HOST_CANNOT_LEAVE"

    attendance = client.get(f"{path}/attendance", headers=actors.owner)
    assert attendance.status_code == 200, attendance.text
    assert mine[0]["id"] not in {entry["rsvp_id"] for entry in attendance.json()["items"]}
    assert len(attendance.json()["items"]) == 1

    again = _publish(actors, published.json(), host_plays=True)
    assert again.status_code == 409
    assert _host_seats(created["id"]) == [("confirmed", True)]

    version = client.get(path, headers=actors.owner).json()["version"]
    cancelled = client.post(f"{path}/cancel", headers=actors.owner, json={"version": version})
    assert cancelled.status_code == 200
    assert _host_seats(created["id"]) == [("withdrawn", True)]


def test_publish_without_host_seat_books_nothing(actors: Actors) -> None:
    for host_plays in (None, False):
        created = _create(actors, _draft(actors))
        published = _publish(actors, created, host_plays=host_plays)
        assert published.status_code == 200, published.text
        assert published.json()["confirmed_count"] == 0
        assert _host_seats(created["id"]) == []


def test_host_seat_time_conflict_leaves_the_draft_unpublished(actors: Actors) -> None:
    client = actors.client
    elsewhere = client.post(PATH, headers=actors.other, json=_draft(actors))
    assert elsewhere.status_code == 201
    assert _publish_as(actors, actors.other, elsewhere.json()).status_code == 200
    assert _join(actors, actors.owner, elsewhere.json()["id"]).status_code == 201

    created = _create(actors, _draft(actors))
    conflict = _publish(actors, created, host_plays=True)
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "RSVP_TIME_CONFLICT"
    draft = client.get(f"{PATH}/{created['id']}", headers=actors.owner).json()
    assert (draft["status"], draft["version"]) == ("draft", created["version"])
    assert _host_seats(created["id"]) == []


def test_host_joining_own_activity_through_the_rsvp_api_holds_a_host_seat(
    actors: Actors,
) -> None:
    created = _create(actors, _draft(actors))
    assert _publish(actors, created).status_code == 200
    joined = _join(actors, actors.owner, created["id"])
    assert joined.status_code == 201, joined.text
    assert _host_seats(created["id"]) == [("confirmed", True)]
    left = _cancel_rsvp(actors, joined.json())
    assert left.status_code == 409
    assert left.json()["error"]["code"] == "HOST_CANNOT_LEAVE"
    attendance = actors.client.get(f"{PATH}/{created['id']}/attendance", headers=actors.owner)
    assert attendance.status_code == 200 and attendance.json()["items"] == []


def test_overlapping_concurrent_publishes_seat_the_host_once(actors: Actors) -> None:
    drafts = [_create(actors, _draft(actors)) for _ in range(2)]
    barrier = Barrier(2)

    def publish(draft: dict[str, object]) -> tuple[int, str]:
        with TestClient(app) as client:
            barrier.wait(timeout=10)
            response = client.post(
                f"{PATH}/{draft['id']}/publish",
                headers=actors.owner,
                json={"version": draft["version"], "host_plays": True},
            )
            if response.status_code == 200:
                return 200, "published"
            return response.status_code, str(response.json()["error"]["code"])

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [
            future.result(timeout=15) for future in [pool.submit(publish, d) for d in drafts]
        ]
    assert sorted(results) == [(200, "published"), (409, "RSVP_TIME_CONFLICT")]
    statuses = sorted(
        actors.client.get(f"{PATH}/{d['id']}", headers=actors.owner).json()["status"]
        for d in drafts
    )
    assert statuses == ["draft", "published"]
    seats = [seat for d in drafts for seat in _host_seats(d["id"])]
    assert seats == [("confirmed", True)]


def _publish_as(
    actors: Actors, headers: dict[str, str], activity: dict[str, object]
) -> ApiResponse:
    response: ApiResponse = actors.client.post(
        f"{PATH}/{activity['id']}/publish",
        headers=headers,
        json={"version": activity["version"]},
    )
    return response


def test_create_gear_is_atomic_and_replayed_with_the_activity(actors: Actors) -> None:
    client = actors.client
    headers = actors.owner | {"Idempotency-Key": "activity-with-gear"}
    gear = [{"kind": "personal", "label": "Shoes"}, {"kind": "shared", "label": "Net"}]
    body = _draft(actors) | {"gear_items": gear}
    for bad in (
        [{"kind": "shared", "label": f"Shared {i}"} for i in range(21)],
        [{"kind": "personal", "label": "Net"}, {"kind": "shared", "label": " net "}],
        [{"kind": "personal", "label": " "}, {"kind": "shared", "label": "Net"}],
    ):
        denied = client.post(PATH, headers=headers, json=body | {"gear_items": bad})
        assert denied.status_code == 422
    valid = client.post(PATH, headers=headers, json=body)
    assert valid.status_code == 201, valid.text
    replay = client.post(PATH, headers=headers, json=body)
    assert replay.status_code == 201 and replay.json()["id"] == valid.json()["id"]
    root = f"{PATH}/{valid.json()['id']}/gear"
    draft = client.get(root, headers=headers).json()
    assert draft["can_manage"] and not draft["can_use"]
    assert [item["label"] for item in draft["items"]] == ["Shoes", "Net"]
    changed = client.post(PATH, headers=headers, json=body | {"gear_items": gear[:1]})
    assert changed.status_code == 422
    removed = client.delete(f"{root}/{draft['items'][1]['id']}", headers=headers)
    assert removed.status_code == 204
    assert len(client.get(root, headers=headers).json()["items"]) == 1


@pytest.mark.parametrize(
    "fields",
    [
        {"title": " A "},
        {"title": "A" * 81},
        {"description": "D" * 1001},
        {"min_players": 0},
        {"min_players": 101, "max_players": 101},
        {"min_players": 1, "max_players": 1},
        {"max_players": 101},
        {"waitlist_capacity": 51},
        {"fee_minor_units": 99},
        {"fee_minor_units": 50_001},
        {"payment_note": "P" * 501},
        {"meeting_point": "M" * 201},
        {"tags": ["badminton", "badminton"]},
        {"tags": ["badminton", "basketball", "futsal", "football", "tennis", "volleyball"]},
        {"tags": ["karaoke"]},
        {"tags": ["unlisted-code"]},
    ],
)
def test_form_write_rejects_out_of_range_fields(actors: Actors, fields: dict[str, object]) -> None:
    client = actors.client
    assert client.post(PATH, headers=actors.owner, json=_draft(actors) | fields).status_code == 422
    activity = _create(actors, _draft(actors))
    assert (
        client.patch(
            f"{PATH}/{activity['id']}", headers=actors.owner, json={"version": 1} | fields
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    ("defer", "duration"),
    [
        (timedelta(minutes=14), timedelta(hours=1)),
        (timedelta(days=181), timedelta(hours=1)),
        (timedelta(days=2), timedelta(hours=12, minutes=1)),
    ],
)
def test_form_write_checks_time_bounds(
    actors: Actors, defer: timedelta, duration: timedelta
) -> None:
    start = datetime.now(UTC) + defer
    times = {"starts_at": start.isoformat(), "ends_at": (start + duration).isoformat()}
    client = actors.client
    assert client.post(PATH, headers=actors.owner, json=_draft(actors) | times).status_code == 422
    activity = _create(actors, _draft(actors))
    assert (
        client.patch(
            f"{PATH}/{activity['id']}", headers=actors.owner, json={"version": 1} | times
        ).status_code
        == 422
    )


def test_form_can_create_and_publish_without_a_minimum_player_count(actors: Actors) -> None:
    draft = _create(actors, _draft(actors) | {"min_players": 1})
    assert draft["min_players"] == 1
    published = _publish(actors, draft)
    assert published.status_code == 200, published.text
    assert published.json()["min_players"] == 1


@pytest.mark.parametrize(("seconds", "status"), [(885, 200), (839, 422)])
def test_publish_start_lead_allows_one_minute_of_grace(
    actors: Actors, seconds: int, status: int
) -> None:
    draft = _create(actors, _draft(actors))
    start = datetime.now(UTC) + timedelta(seconds=seconds)
    with Session(get_engine()) as session, session.begin():
        activity = session.get_one(Activity, UUID(str(draft["id"])))
        activity.time_range = Range(start, start + timedelta(hours=1))
    result = _publish(actors, draft)
    assert result.status_code == status, result.text


@pytest.mark.parametrize(("field", "size"), [("name", 121), ("address", 301)])
def test_venue_write_bounds_apply_to_both_entry_points(
    actors: Actors, field: str, size: int
) -> None:
    body = _draft(actors)
    venue = body["venue"]
    assert isinstance(venue, dict)
    assert (
        actors.client.post(
            PATH, headers=actors.owner, json=body | {"venue": venue | {field: "x" * size}}
        ).status_code
        == 422
    )
    created = _create(actors, body)["venue"]
    assert isinstance(created, dict)
    request = {"name": actors.venue_name, "address": "Place", "area_id": created["area_id"]}
    assert (
        actors.client.post(
            "/api/v1/venues", headers=actors.owner, json=request | {field: "x" * size}
        ).status_code
        == 422
    )


def test_publication_rechecks_start_but_legacy_draft_can_be_read_and_edited(actors: Actors) -> None:
    created = _create(actors, _draft(actors))
    activity_id = UUID(str(created["id"]))
    with Session(get_engine()) as session, session.begin():
        draft = session.get_one(Activity, activity_id)
        draft.title = "A" * 81
        draft.description = "D" * 1001
        draft.max_players = 101
        draft.min_players = 1
    path = f"{PATH}/{activity_id}"
    response = actors.client.get(path, headers=actors.owner)
    assert response.status_code == 200
    assert len(response.json()["title"]) == 81
    patched = actors.client.patch(
        path,
        headers=actors.owner,
        json={
            "version": 1,
            "meeting_point": "  Side gate  ",
            "title": "A" * 81,
            "max_players": 101,
        },
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["meeting_point"] == "Side gate"
    cleared = actors.client.patch(
        path, headers=actors.owner, json={"version": 2, "meeting_point": None}
    )
    assert cleared.status_code == 200 and cleared.json()["meeting_point"] is None
    assert _publish(actors, cleared.json()).status_code == 422
    with Session(get_engine()) as session, session.begin():
        draft = session.get_one(Activity, activity_id)
        draft.title = "Revised"
        draft.description = ""
        draft.min_players, draft.max_players = (2, 8)
        now = datetime.now(UTC)
        draft.time_range = Range(now + timedelta(minutes=10), now + timedelta(hours=1))
    assert _publish(actors, cleared.json()).status_code == 422


def test_published_payment_note_changes_and_clears(actors: Actors) -> None:
    client = actors.client
    draft = _create(
        actors, _draft(actors) | {"fee_minor_units": 500, "payment_note": "Pay at desk"}
    )
    assert _publish(actors, draft).status_code == 200
    path = f"{PATH}/{draft['id']}"
    assert client.get(path, headers=actors.other).json()["payment_note"] is None
    for version, changes, note in (
        (2, {"payment_note": "Bring exact change"}, "Bring exact change"),
        (3, {"payment_note": None}, None),
        (4, {"payment_note": "Pay after play"}, "Pay after play"),
        (5, {"fee_minor_units": 0, "payment_note": "Should be cleared"}, None),
    ):
        result = client.patch(path, headers=actors.owner, json={"version": version} | changes)
        assert result.status_code == 200, result.text
        assert result.json()["payment_note"] == note
    assert (
        client.patch(path, headers=actors.owner, json={"version": 6, "title": None}).status_code
        == 422
    )


def test_tags_catalogue_search_and_category_change(actors: Actors) -> None:
    client = actors.client
    catalog = client.get("/api/v1/activity-tags")
    assert catalog.status_code == 200
    labels = [tag for tag in catalog.json() if tag["code"] == "basketball"]
    assert labels[0]["categories"] == ["sports"]
    assert set(labels[0]["labels"]) == {"en", "zh-CN", "ms"}
    by_code = {tag["code"]: tag for tag in catalog.json()}
    assert len(by_code) == len(catalog.json())
    assert by_code["swimming"]["labels"] == {"en": "Swimming", "zh-CN": "游泳", "ms": "Renang"}
    assert by_code["swimming"]["categories"] == ["sports"]
    assert by_code["yoga"]["labels"] == {"en": "Yoga", "zh-CN": "瑜伽", "ms": "Yoga"}
    assert by_code["yoga"]["categories"] == ["fitness-wellness"]
    assert by_code["drawing"]["labels"]["zh-CN"] == "素描"
    assert by_code["painting"]["labels"]["ms"] == "Seni catan"
    assert by_code["baking"]["labels"]["ms"] == "Membuat kek dan roti"
    published = _create(actors, _draft(actors) | {"tags": ["basketball", "indoors"]})
    assert _publish(actors, published).status_code == 200
    for word in ("Basket", "篮球", "keran", "Bola keranjang"):
        result = client.get(PATH, headers=actors.other, params={"q": word})
        assert result.status_code == 200, result.text
        assert published["id"] in {item["id"] for item in result.json()["items"]}

    for word in ("asketball", "ranjang"):
        result = client.get(PATH, headers=actors.other, params={"q": word})
        assert result.status_code == 200
        assert published["id"] not in {item["id"] for item in result.json()["items"]}
    theatre = _create(
        actors,
        _draft(actors)
        | {
            "category_id": "72d6bda6-575c-4f08-a8ef-800a59dfae6d",
            "title": "Community showcase",
            "tags": ["theatre"],
        },
    )
    assert _publish(actors, theatre).status_code == 200
    tea = _create(
        actors,
        _draft(actors)
        | {
            "category_id": "975bbe7b-94c9-4fd6-af3e-6e4ea78617b9",
            "title": "Community tasting",
            "tags": ["tea"],
        },
    )
    assert _publish(actors, tea).status_code == 200
    for word in ("tea", "eatre", "Teat"):
        result = client.get(PATH, headers=actors.other, params={"q": word})
        assert result.status_code == 200
        found = {item["id"] for item in result.json()["items"]}
        assert (theatre["id"] in found) == (word == "Teat")
        assert (tea["id"] in found) == (word == "tea")

    draft = _create(actors, _draft(actors) | {"tags": ["badminton", "indoors"]})
    edited = client.patch(
        f"{PATH}/{draft['id']}",
        headers=actors.owner,
        json={"version": 1, "category_id": "72d6bda6-575c-4f08-a8ef-800a59dfae6d"},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["tags"] == ["indoors"]


def test_create_quotas_count_each_idempotency_key_once(actors: Actors) -> None:
    client = actors.client
    body = _draft(actors)
    first = None
    for index in range(10):
        headers = actors.owner | {"Idempotency-Key": f"activity-{index}"}
        response = client.post(PATH, headers=headers, json=body)
        assert response.status_code == 201, response.text
        assert client.post(PATH, headers=headers, json=body).json()["id"] == response.json()["id"]
        if first is None:
            first = response.json()
    assert (
        client.post(
            PATH, headers=actors.owner | {"Idempotency-Key": "activity-11"}, json=body
        ).status_code
        == 429
    )
    assert first is not None
    venue = first["venue"]
    body = {"area_id": venue["area_id"], "name": actors.venue_name, "address": venue["address"]}
    # The repeated inline venue used one slot. Only new venue names count now.
    for index in range(19):
        headers = actors.owner | {"Idempotency-Key": f"venue-{index}"}
        named = body | {"name": f"{actors.venue_name} {index}"}
        assert client.post("/api/v1/venues", headers=headers, json=named).status_code == 200
        assert client.post("/api/v1/venues", headers=headers, json=named).status_code == 200
    assert (
        client.post(
            "/api/v1/venues",
            headers=actors.owner | {"Idempotency-Key": "another-venue"},
            json=body | {"name": "One venue too many"},
        ).status_code
        == 429
    )
    assert client.post("/api/v1/venues", headers=actors.other, json=body).status_code == 200


def test_venue_replacement_leaves_other_hosts_and_past_activities_on_original(
    actors: Actors,
) -> None:
    client = actors.client
    original = _create(actors, _draft(actors))
    assert _publish(actors, original).status_code == 200
    assert _join(actors, actors.other, original["id"]).status_code == 201
    venue = original["venue"]
    assert isinstance(venue, dict)
    old_id = venue["id"]
    draft = _create(actors, _draft(actors))
    past = _create(actors, _draft(actors))
    cancelled = _create(actors, _draft(actors))
    assert (
        client.post(
            f"{PATH}/{cancelled['id']}/cancel", headers=actors.owner, json={"version": 1}
        ).status_code
        == 200
    )
    with Session(get_engine()) as session, session.begin():
        previous = session.get_one(Activity, UUID(str(past["id"])))
        now = datetime.now(UTC)
        previous.time_range = Range(now - timedelta(hours=2), now - timedelta(hours=1))
        previous.status = "completed"

    shared_body = _draft(actors)
    shared_body.pop("venue")
    other = client.post(PATH, headers=actors.other, json=shared_body | {"venue_id": old_id})
    assert other.status_code == 201, other.text
    assert _publish_as(actors, actors.other, other.json()).status_code == 200
    foreign_id = other.json()["id"]
    assert _join(actors, actors.participant, foreign_id).status_code == 201
    venue_url = f"/api/v1/venues/{old_id}/address"

    duplicate = client.post(
        "/api/v1/venues",
        headers=actors.owner,
        json={"area_id": venue["area_id"], "name": venue["name"], "address": "New location"},
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["id"] == old_id and duplicate.json()["address_conflict"] is True
    assert duplicate.json()["existing_address"] == venue["address"]
    assert (
        client.patch(venue_url, headers=actors.other, json={"address": "New location"}).status_code
        == 404
    )

    first = client.patch(venue_url, headers=actors.owner, json={"address": "New location"})
    assert first.status_code == 200
    preview = first.json()
    assert preview["requires_confirmation"]
    assert {row["id"] for row in preview["affected_activities"]} == {draft["id"], original["id"]}
    assert foreign_id not in first.text
    old_confirmation = {row["id"]: row["version"] for row in preview["affected_activities"]}

    assert (
        client.patch(
            f"{PATH}/{draft['id']}",
            headers=actors.owner,
            json={"version": 1, "title": "Edited draft"},
        ).status_code
        == 200
    )
    stale = client.patch(
        venue_url,
        headers=actors.owner,
        json={"address": "New location", "confirm": old_confirmation},
    ).json()
    assert stale["requires_confirmation"]
    assert foreign_id not in str(stale)
    final = client.patch(
        venue_url,
        headers=actors.owner,
        json={
            "address": "New location",
            "confirm": {row["id"]: row["version"] for row in stale["affected_activities"]},
        },
    )
    assert final.status_code == 200, final.text
    result = final.json()
    assert not result["requires_confirmation"]
    assert result["venue"]["id"] != old_id and result["venue"]["address"] == "New location"
    assert foreign_id not in final.text

    for item in (past["id"], cancelled["id"], foreign_id):
        headers = actors.other if item == foreign_id else actors.owner
        assert (
            client.get(f"{PATH}/{item}", headers=headers).json()["venue"]["address"]
            == venue["address"]
        )
    assert (
        client.get(f"{PATH}/{original['id']}", headers=actors.owner).json()["venue"]["address"]
        == "New location"
    )
    visible = client.get(
        "/api/v1/venues", headers=actors.other, params={"area_id": venue["area_id"]}
    ).json()
    assert all(item["id"] != old_id for item in visible)
    shared = client.get("/api/v1/venues", headers=actors.other, params={"q": "New location"})
    assert shared.status_code == 200
    assert {item["id"] for item in shared.json()} == {result["venue"]["id"]}
    assert (
        client.get("/api/v1/venues", headers=actors.participant, params={"q": venue["name"]}).json()
        == []
    )
    assert (
        client.post(PATH, headers=actors.other, json=shared_body | {"venue_id": old_id}).status_code
        == 404
    )
    assert (
        client.patch(
            f"{PATH}/{foreign_id}", headers=actors.other, json={"version": 2, "venue_id": old_id}
        ).status_code
        == 200
    )

    with Session(get_engine()) as session:
        schedules = dict(
            session.execute(
                select(Activity.id, Activity.schedule_version).where(
                    Activity.id.in_(
                        [original["id"], draft["id"], foreign_id, past["id"], cancelled["id"]]
                    )
                )
            )
            .tuples()
            .all()
        )
        assert schedules[UUID(str(original["id"]))] == 2
        assert all(
            schedules[UUID(str(item))] == 1
            for item in (draft["id"], foreign_id, past["id"], cancelled["id"])
        )
        notices = session.scalars(
            text(
                "SELECT payload->>'activity_id' FROM outbox_events"
                " WHERE payload->>'reason' = 'venue_changed'"
                " AND payload->>'activity_id' IN (:own, :other)"
            ),
            {"own": original["id"], "other": foreign_id},
        ).all()
        assert notices == [original["id"]]
        assert session.get_one(Venue, UUID(result["venue"]["id"])).location is None


def test_concurrent_venue_replacements_keep_one_active_name(actors: Actors) -> None:
    client = actors.client
    draft = _create(actors, _draft(actors))
    venue = draft["venue"]
    assert isinstance(venue, dict)
    path = f"/api/v1/venues/{venue['id']}/address"
    confirm = {str(draft["id"]): 1}
    barrier = Barrier(2)

    def replace(address: str) -> int:
        barrier.wait(timeout=10)
        response: ApiResponse = client.patch(
            path, headers=actors.owner, json={"address": address, "confirm": confirm}
        )
        return response.status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(replace, ["Address two", "Address three"])) == [200, 409]
    with Session(get_engine()) as session:
        matching = session.scalars(
            select(Venue).where(Venue.name == venue["name"], Venue.superseded_at.is_(None))
        ).all()
        assert len(matching) == 1
