"""PR 6 (ADR 0026 decision 4): activity levels and RSVP levels.

A participant gives their own level when joining or entering the waitlist of a category that asks
for one. It never blocks anything, only the participant and the host see it (INV-29), and the
participant may change it until the start without telling the host.
"""

import json
import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Category
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User
from gatherx.outbox import service as outbox_service
from gatherx.realtime.schemas import RsvpUpdated
from gatherx.worker import dispatch as worker

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]

ROOT = "/api/v1"
HOST, ADA, BEN, CAI, DAN, EVE, FAY = range(7)
LEVELS = ("beginner", "intermediate", "advanced")


@dataclass
class World:
    client: TestClient
    users: list[UUID]
    usernames: list[str]
    secret: str
    venue_name: str
    slots: int = 0

    def headers(self, actor: int, key: str | None = None) -> dict[str, str]:
        token = issue_access_token(self.users[actor], self.secret, datetime.now(UTC))
        headers = {"Authorization": f"Bearer {token}"}
        if key is not None:
            headers["Idempotency-Key"] = key
        return headers

    def category(self, code: str) -> str:
        with Session(get_engine()) as session:
            return str(session.scalars(select(Category.id).where(Category.code == code)).one())

    def activity(
        self,
        *,
        code: str = "sports",
        level: str = "all_levels",
        max_players: int = 4,
        waitlist: int = 2,
        visibility: str = "public",
    ) -> dict[str, Any]:
        """A published activity hosted by HOST, in its own time slot (INV-03)."""
        self.slots += 1
        starts = datetime(2041, 3, 1, 2, tzinfo=UTC) + timedelta(hours=3 * self.slots)
        created = self.client.post(
            f"{ROOT}/activities",
            headers=self.headers(HOST),
            json={
                "category_id": self.category(code),
                "title": "Level test",
                "starts_at": starts.isoformat(),
                "ends_at": (starts + timedelta(hours=2)).isoformat(),
                "min_players": 2,
                "max_players": max_players,
                "waitlist_capacity": waitlist,
                "level": level,
                "visibility": visibility,
                "venue": {
                    "name": self.venue_name,
                    "address": "1 Level Road",
                    "latitude": 3.13,
                    "longitude": 101.68,
                },
            },
        )
        assert created.status_code == 201, created.text
        body = created.json()
        published = self.client.post(
            f"{ROOT}/activities/{body['id']}/publish",
            headers=self.headers(HOST),
            json={"version": body["version"], "host_plays": True},
        )
        assert published.status_code == 200, published.text
        result: dict[str, Any] = published.json()
        return result

    def join(
        self,
        actor: int,
        activity: dict[str, Any],
        level: str | None = None,
        key: str | None = None,
    ) -> Response:
        body: dict[str, object] = {"version": activity["version"]}
        if level is not None:
            body["level"] = level
        response: Response = self.client.post(
            f"{ROOT}/activities/{activity['id']}/rsvps",
            headers=self.headers(actor, key or f"join-{uuid4()}"),
            json=body,
        )
        return response

    def joined(self, actor: int, activity: dict[str, Any], level: str | None) -> dict[str, Any]:
        response = self.join(actor, activity, level)
        assert response.status_code == 201, response.text
        result: dict[str, Any] = response.json()
        return result

    def set_level(self, actor: int, rsvp_id: str, level: str) -> Response:
        response: Response = self.client.put(
            f"{ROOT}/rsvps/{rsvp_id}/level", headers=self.headers(actor), json={"level": level}
        )
        return response

    def roster(self, actor: int, activity: dict[str, Any]) -> list[dict[str, Any]]:
        response = self.client.get(
            f"{ROOT}/activities/{activity['id']}/rsvps", headers=self.headers(actor)
        )
        assert response.status_code == 200, response.text
        items: list[dict[str, Any]] = response.json()["items"]
        return items

    def detail(self, actor: int, activity: dict[str, Any]) -> dict[str, Any]:
        response = self.client.get(
            f"{ROOT}/activities/{activity['id']}", headers=self.headers(actor)
        )
        assert response.status_code == 200, response.text
        result: dict[str, Any] = response.json()
        return result

    def cancel(self, actor: int, rsvp: dict[str, Any]) -> dict[str, Any]:
        response = self.client.post(
            f"{ROOT}/rsvps/{rsvp['id']}/cancel",
            headers=self.headers(actor),
            json={"version": rsvp["version"]},
        )
        assert response.status_code == 200, response.text
        result: dict[str, Any] = response.json()
        return result

    def stored(self, rsvp_id: str) -> Rsvp:
        with Session(get_engine()) as session:
            return session.get_one(Rsvp, UUID(rsvp_id))


@pytest.fixture
def world() -> Iterator[World]:
    secret = token_urlsafe(48)
    users = [uuid4() for _ in range(7)]
    usernames = [f"lv{user.hex[:12]}" for user in users]
    with Session(get_engine()) as session, session.begin():
        session.add_all(
            User(
                id=user_id,
                email=f"{user_id.hex}@example.com",
                password_hash="fixture",
                display_name=f"Level test {index}",
                username=usernames[index],
                email_verified_at=datetime.now(UTC),
            )
            for index, user_id in enumerate(users)
        )
    app.dependency_overrides[get_signing_key] = lambda: secret
    try:
        with TestClient(app) as client:
            yield World(client, users, usernames, secret, f"Level venue {uuid4()}")
    finally:
        app.dependency_overrides.pop(get_signing_key)


def _outbox_count() -> int:
    with Session(get_engine()) as session:
        return int(session.scalar(text("SELECT count(*) FROM outbox_events")) or 0)


# Joining -----------------------------------------------------------------------------------------


def test_a_category_that_asks_needs_a_level_and_stores_it(world: World) -> None:
    activity = world.activity()
    missing = world.join(ADA, activity)
    assert missing.status_code == 422
    assert missing.json()["error"]["code"] == "LEVEL_REQUIRED"
    assert len(world.roster(HOST, activity)) == 1  # the refused join left only the host seat
    joined = world.joined(ADA, activity, "beginner")
    assert joined["status"] == "confirmed"
    assert joined["level"] == "beginner"
    stored = world.stored(joined["id"])
    assert stored.level == "beginner"
    assert stored.level_at is not None


def test_a_level_for_a_category_that_asks_none_is_refused(world: World) -> None:
    activity = world.activity(code="food-drink")
    refused = world.join(ADA, activity, "beginner")
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "LEVEL_NOT_ASKED"
    joined = world.joined(ADA, activity, None)
    assert joined["level"] is None
    assert world.stored(joined["id"]).level_at is None
    changed = world.set_level(ADA, joined["id"], "advanced")
    assert changed.status_code == 422
    assert changed.json()["error"]["code"] == "LEVEL_NOT_ASKED"


def test_an_unknown_level_is_a_validation_error(world: World) -> None:
    activity = world.activity()
    for level in ("all_levels", "expert", "BEGINNER"):
        response = world.join(ADA, activity, level)
        assert response.status_code == 422, level
        assert response.json()["error"]["code"] == "VALIDATION_FAILED"


def test_the_same_key_with_another_level_is_a_conflict(world: World) -> None:
    activity = world.activity()
    first = world.join(ADA, activity, "beginner", key="same-key")
    assert first.status_code == 201, first.text
    replay = world.join(ADA, activity, "beginner", key="same-key")
    assert replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]
    conflict = world.join(ADA, activity, "advanced", key="same-key")
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    assert world.stored(first.json()["id"]).level == "beginner"


def test_the_same_key_with_another_level_and_version_is_a_level_conflict(world: World) -> None:
    """The level is compared before the version: a retry after the page refetched a newer
    version still says IDEMPOTENCY_CONFLICT (409), so the client reads the saved place."""
    activity = world.activity()
    first = world.join(ADA, activity, "beginner", key="moved-key")
    assert first.status_code == 201, first.text
    newer = {**activity, "version": activity["version"] + 1}
    conflict = world.join(ADA, newer, "advanced", key="moved-key")
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    # The same level with another version stays a validation error, as before.
    moved = world.join(ADA, newer, "beginner", key="moved-key")
    assert moved.status_code == 422
    assert moved.json()["error"]["code"] == "VALIDATION_FAILED"
    assert world.stored(first.json()["id"]).level == "beginner"


def test_the_detail_and_the_invite_preview_say_whether_a_level_is_asked(world: World) -> None:
    """The page needs no categories request to know it must ask (#81 review)."""
    sports = world.activity(visibility="invite_only")
    food = world.activity(code="food-drink")
    assert world.detail(HOST, sports)["asks_level"] is True
    assert world.detail(ADA, food)["asks_level"] is False
    invite = world.client.post(
        f"{ROOT}/activities/{sports['id']}/invites", headers=world.headers(HOST), json={}
    )
    assert invite.status_code == 201, invite.text
    preview = world.client.post(
        f"{ROOT}/activities/{sports['id']}/invites/redeem",
        headers=world.headers(BEN),
        json={"token": invite.json()["token"]},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["asks_level"] is True


def test_the_host_is_not_asked_for_a_level(world: World) -> None:
    activity = world.activity()
    (seat,) = world.roster(HOST, activity)
    assert seat["is_organiser"] is True
    assert seat["level"] is None


def test_a_level_never_blocks_join_waitlist_promotion_or_accept(world: World) -> None:
    """An advanced activity takes beginners everywhere: a mismatch is only a note in the UI."""
    activity = world.activity(level="advanced", max_players=2, waitlist=1)
    viewer = world.detail(ADA, activity)["viewer"]
    assert viewer["join_blocked"] is None
    assert viewer["actions"] == ["join"]
    confirmed = world.joined(ADA, activity, "beginner")
    assert confirmed["status"] == "confirmed"
    waiting = world.joined(BEN, activity, "beginner")
    assert waiting["status"] == "waitlisted"
    assert waiting["level"] == "beginner"
    world.cancel(ADA, confirmed)
    offered = world.stored(waiting["id"])
    assert offered.status == "offered"
    assert offered.level == "beginner"  # the waitlist level carries over; nothing is asked again
    accepted = world.client.post(
        f"{ROOT}/rsvps/{waiting['id']}/accept",
        headers=world.headers(BEN, "accept"),
        json={"version": offered.version},
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "confirmed"
    assert accepted.json()["level"] == "beginner"


def test_a_new_join_replaces_the_level(world: World) -> None:
    activity = world.activity()
    first = world.joined(ADA, activity, "beginner")
    world.cancel(ADA, first)
    again = world.joined(ADA, activity, "advanced")
    assert again["id"] == first["id"]
    assert again["level"] == "advanced"


def test_a_participant_changes_their_own_level_and_nobody_is_told(world: World) -> None:
    activity = world.activity()
    rsvp = world.joined(ADA, activity, "beginner")
    before = world.stored(rsvp["id"])
    events = _outbox_count()
    changed = world.set_level(ADA, rsvp["id"], "intermediate")
    assert changed.status_code == 200, changed.text
    assert changed.headers["Cache-Control"] == "no-store"
    assert changed.json()["level"] == "intermediate"
    after = world.stored(rsvp["id"])
    assert after.version == before.version  # an offer being accepted is never made stale
    assert before.level_at is not None and after.level_at is not None
    assert after.level_at > before.level_at
    assert _outbox_count() == events  # no notification, no push, no email, no realtime event
    host_view = {row["id"]: row["level"] for row in world.roster(HOST, activity)}
    assert host_view[rsvp["id"]] == "intermediate"
    # Someone else's RSVP, an unknown level and the host's own seat are all refused.
    assert world.set_level(BEN, rsvp["id"], "advanced").status_code == 404
    assert world.set_level(ADA, rsvp["id"], "expert").status_code == 422
    seat = next(row for row in world.roster(HOST, activity) if row["is_organiser"])
    refused = world.set_level(HOST, seat["id"], "advanced")
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "RSVP_INVALID_TRANSITION"


def test_a_level_cannot_change_after_leaving_or_after_the_start(world: World) -> None:
    activity = world.activity()
    left = world.cancel(ADA, world.joined(ADA, activity, "beginner"))
    assert world.set_level(ADA, left["id"], "advanced").status_code == 409
    rsvp = world.joined(BEN, activity, "beginner")
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("""
            UPDATE activities SET time_range = tstzrange(now() - interval '1 minute',
                now() + interval '1 hour') WHERE id = :id
            """),
            {"id": activity["id"]},
        )
    started = world.set_level(BEN, rsvp["id"], "advanced")
    assert started.status_code == 409
    assert started.json()["error"]["code"] == "RSVP_INVALID_TRANSITION"
    assert world.stored(rsvp["id"]).level == "beginner"


def test_the_last_level_in_the_category_prefills_the_next_join(world: World) -> None:
    first = world.activity()
    second = world.activity()
    games = world.activity(code="tabletop-games")
    assert world.detail(ADA, second)["viewer"]["last_level"] is None
    rsvp = world.joined(ADA, first, "beginner")
    assert world.set_level(ADA, rsvp["id"], "advanced").status_code == 200
    assert world.detail(ADA, second)["viewer"]["last_level"] == "advanced"
    assert world.detail(ADA, games)["viewer"]["last_level"] is None  # another category
    assert world.detail(BEN, second)["viewer"]["last_level"] is None  # someone else's level
    world.joined(ADA, games, "intermediate")
    assert world.detail(ADA, second)["viewer"]["last_level"] == "advanced"


def test_a_host_change_of_the_activity_level_posts_one_unread_chat_notice(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    activity = world.activity()
    world.joined(ADA, activity, "beginner")

    def patch(**fields: object) -> dict[str, Any]:
        version = world.detail(HOST, activity)["version"]
        response = world.client.patch(
            f"{ROOT}/activities/{activity['id']}",
            headers=world.headers(HOST),
            json={"version": version, **fields},
        )
        assert response.status_code == 200, response.text
        result: dict[str, Any] = response.json()
        return result

    assert patch(level="advanced")["level"] == "advanced"
    patch(title="Level test, renamed")  # the level is unchanged: no second notice
    # Post the queued chat notices as the worker would, and nothing else.
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume: outbox_service.dispatch(queue, consume, kind="chat.system_message"),
    )
    try:
        assert worker.drain_outbox() == 1
        messages = world.client.get(
            f"{ROOT}/activities/{activity['id']}/messages", headers=world.headers(ADA)
        ).json()["items"]
        assert [(m["kind"], m["system_code"], m["system_params"]) for m in messages] == [
            ("system", "level_changed", {"level": "advanced"})
        ]
        rooms = world.client.get(f"{ROOT}/chats", headers=world.headers(ADA)).json()["items"]
        assert [room["unread_count"] for room in rooms] == [1]
        with Session(get_engine()) as session:
            notifications = session.scalar(
                text("SELECT count(*) FROM notifications WHERE activity_id = :id"),
                {"id": activity["id"]},
            )
        assert notifications == 0  # unread in chat only: no notification, push or email
    finally:
        with Session(get_engine()) as session, session.begin():
            session.execute(
                text("DELETE FROM outbox_events WHERE payload->>'activity_id' = :id"),
                {"id": activity["id"]},
            )


# INV-29: a member's level reaches only that member and the host ---------------------------------

# Every route that may return activity or RSVP data is read below as each kind of viewer, or is
# listed here with the reason it needs no read. A new route that returns such data and is in
# neither list fails `test_inv29_every_route_with_activity_or_rsvp_data_is_checked`.
_READ = {
    ("GET", "/api/v1/activities"),
    ("GET", "/api/v1/activities/{activity_id}"),
    ("GET", "/api/v1/activities/{activity_id}/attendance"),
    ("GET", "/api/v1/activities/{activity_id}/gear"),
    ("GET", "/api/v1/activities/{activity_id}/ics"),
    ("GET", "/api/v1/activities/{activity_id}/invites"),
    ("GET", "/api/v1/activities/{activity_id}/messages"),
    ("GET", "/api/v1/activities/{activity_id}/rsvps"),
    ("GET", "/api/v1/chats"),
    ("GET", "/api/v1/notifications"),
    ("GET", "/api/v1/recommendations"),
    ("GET", "/api/v1/share/activity/{slug}"),
    ("GET", "/api/v1/users/me/rsvps"),
    ("GET", "/api/v1/users/{username}"),
    ("GET", "/api/v1/users/{username}/history"),
    ("GET", "/api/v1/users/{username}/stats"),
    ("GET", "/share/activity/{slug}"),
    ("POST", "/api/v1/activities/{activity_id}/invites/redeem"),  # the invite preview
    ("WS", "/ws/activities/{activity_id}"),
}
_OWN_WRITE = "a write answers only the caller who may make it; the reads show what it leaves"
_SKIP = {
    ("POST", "/api/v1/activities"): _OWN_WRITE,
    ("PATCH", "/api/v1/activities/{activity_id}"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/publish"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/cancel"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/invites"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/rsvps"): _OWN_WRITE,
    ("POST", "/api/v1/rsvps/{rsvp_id}/accept"): _OWN_WRITE,
    ("PUT", "/api/v1/rsvps/{rsvp_id}/level"): _OWN_WRITE,
    ("PUT", "/api/v1/rsvps/{rsvp_id}/reminders"): _OWN_WRITE,
    ("POST", "/api/v1/rsvps/{rsvp_id}/cancel"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/rsvps/{rsvp_id}/remove"): _OWN_WRITE,
    ("PUT", "/api/v1/activities/{activity_id}/attendance"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/messages"): _OWN_WRITE,
    ("POST", "/api/v1/activities/{activity_id}/polls"): _OWN_WRITE,
    ("PUT", "/api/v1/activities/{activity_id}/polls/{message_id}/vote"): _OWN_WRITE,
    ("DELETE", "/api/v1/activities/{activity_id}/polls/{message_id}/vote"): _OWN_WRITE,
    ("GET", "/api/v1/auth/csrf"): "sets a cookie, no body",
    ("GET", "/media/{kind}/{file_id}.webp"): "image bytes",
    ("GET", "/api/v1/regions"): "a region's level is state or area, never a person's",
    ("WS", "/ws/me"): "sends the same parsed event models as /ws/activities (see the model check)",
}
_LEVEL_FIELDS = {"level", "last_level"}
_DATA_FIELDS = _LEVEL_FIELDS | {"activity_id", "title", "rsvp", "viewer"}


def _model_fields(model: object, seen: set[type]) -> set[str]:
    """Every field name reachable from a response model, through lists, unions and models."""
    from typing import get_args

    from pydantic import BaseModel

    names: set[str] = set()
    if isinstance(model, type) and issubclass(model, BaseModel):
        if model in seen:
            return names
        seen.add(model)
        for name, field in model.model_fields.items():
            names.add(name)
            names |= _model_fields(field.annotation, seen)
    for argument in get_args(model):
        names |= _model_fields(argument, seen)
    return names


def _served_routes() -> list[tuple[str, str, object, int | None]]:
    """(method, path, response model, status) for every HTTP and WebSocket route the app serves.

    Read from the routes themselves, not the OpenAPI document, so a route left out of the schema
    is still found. An unknown route shape fails rather than being skipped.
    """
    from fastapi.routing import APIRoute, APIWebSocketRoute
    from starlette.routing import Route

    found: list[tuple[str, str, object, int | None]] = []
    for route in app.routes:
        contexts = getattr(route, "effective_route_contexts", None)
        if callable(contexts):
            for context in contexts():
                original = context.original_route
                if isinstance(original, APIWebSocketRoute):
                    found.append(("WS", original.path, None, None))
                    continue
                for method in sorted(context.methods or ()):
                    found.append(
                        (method, context.path, context.response_model, context.status_code)
                    )
        elif isinstance(route, APIRoute):
            for method in sorted(route.methods or ()):
                found.append((method, route.path, route.response_model, route.status_code))
        elif isinstance(route, APIWebSocketRoute):
            found.append(("WS", route.path, None, None))
        elif isinstance(route, Route) and route.path in {
            "/openapi.json",
            "/docs",
            "/docs/oauth2-redirect",
            "/redoc",
        }:
            continue
        else:
            raise AssertionError(f"Unknown route shape: {route!r}")
    return found


def test_inv29_every_route_with_activity_or_rsvp_data_is_checked() -> None:
    routes = _served_routes()
    assert len(routes) > 80, "the route list came back short: the walk no longer sees the app"
    served = {(method, path) for method, path, *_ in routes}
    unchecked = []
    for method, path, model, status in routes:
        if (method, path) in _READ or (method, path) in _SKIP:
            continue
        carries = _model_fields(model, set()) & _DATA_FIELDS
        unknown = model is None and (method in {"GET", "WS"} or status not in (204, None))
        if carries or unknown:
            unchecked.append((method, path, sorted(carries) or "unknown shape"))
    assert unchecked == [], "classify these routes for INV-29 (read them below, or say why not)"
    # The lists name only routes that exist, so a renamed route cannot hide behind a stale entry.
    assert (_READ | set(_SKIP)) - served == set()
    # /ws/me and /ws/activities send these models: none of them has a level field.
    from gatherx.realtime import schemas as realtime_schemas

    events = [
        value
        for value in vars(realtime_schemas).values()
        if isinstance(value, type)
        and hasattr(value, "model_fields")
        and "payload" in value.model_fields
    ]
    assert len(events) >= 5
    for event in events:
        assert _model_fields(event, set()) & _LEVEL_FIELDS == set(), event


def _levels(value: object) -> Iterator[tuple[dict[str, Any], str]]:
    """Every object in a response that names a level (`level` or `last_level`), with the key.

    Nothing is skipped: an activity's own level and an RSVP's level are told apart by the id.
    """
    if isinstance(value, dict):
        for key in _LEVEL_FIELDS & value.keys():
            if value[key] is not None:
                yield value, key
        for item in value.values():
            yield from _levels(item)
    elif isinstance(value, list):
        for item in value:
            yield from _levels(item)


@dataclass
class _Seen:
    """What one viewer was shown: RSVP levels by RSVP id, and every last_level."""

    rsvps: dict[str, str]
    last_levels: list[str]
    answered: int = 0


def _check_levels(actor: UUID | None, body: object, url: str, seen: _Seen) -> None:
    """Each level must be the activity's own, or an RSVP's stored level shown to its owner or the
    activity's host; each last_level must be one the viewer gave themselves."""
    found = list(_levels(body))
    ids = [str(obj.get("id")) for obj, key in found if key == "level"]
    with Session(get_engine()) as session:
        activities = {
            activity_id: level
            for activity_id, level in session.execute(
                text("SELECT id::text, level FROM activities WHERE id::text = ANY(:ids)"),
                {"ids": ids},
            ).tuples()
        }
        rsvps = {
            row[0]: row[1:]
            for row in session.execute(
                text("""
                SELECT r.id::text, r.user_id, r.level, a.organiser_id
                FROM rsvps r JOIN activities a ON a.id = r.activity_id
                WHERE r.id::text = ANY(:ids)
                """),
                {"ids": ids},
            ).tuples()
        }
        own = set(
            session.scalars(
                text(
                    "SELECT DISTINCT level FROM rsvps WHERE user_id = :user AND level IS NOT NULL"
                ),
                {"user": actor},
            )
        )
    for obj, key in found:
        value = obj[key]
        if key == "last_level":
            assert actor is not None and value in own, (url, "last_level", value)
            seen.last_levels.append(value)
            continue
        carrier = str(obj.get("id"))
        if carrier in activities:
            assert value == activities[carrier], (url, "activity level", carrier, value)
            continue
        assert carrier in rsvps, (url, "a level on neither an activity nor an RSVP", obj)
        owner, stored, host = rsvps[carrier]
        assert actor in (owner, host), (url, "someone else's level", carrier)
        assert value == stored, (url, "a level that is not the stored one", carrier, value)
        seen.rsvps[carrier] = value


def _read_all(
    world: World,
    actor: int | None,
    public: dict[str, Any],
    private: dict[str, Any],
    token: str,
) -> _Seen:
    """Every read in `_READ` except the sockets, as this viewer (None: logged out)."""
    headers = world.headers(actor) if actor is not None else {}
    user = world.users[actor] if actor is not None else None
    seen = _Seen({}, [])
    requests: list[tuple[str, str, dict[str, Any] | None]] = []
    for activity in (public, private):
        activity_id, slug = activity["id"], activity["public_slug"]
        requests += [
            ("GET", f"{ROOT}/activities/{activity_id}", None),
            ("GET", f"{ROOT}/activities/{slug}", None),
            ("GET", f"{ROOT}/activities/{activity_id}/rsvps", None),
            ("GET", f"{ROOT}/activities/{activity_id}/attendance", None),
            ("GET", f"{ROOT}/activities/{activity_id}/gear", None),
            ("GET", f"{ROOT}/activities/{activity_id}/ics", None),
            ("GET", f"{ROOT}/activities/{activity_id}/invites", None),
            ("GET", f"{ROOT}/activities/{activity_id}/messages", None),
            ("GET", f"{ROOT}/share/activity/{slug}", None),
            ("GET", f"/share/activity/{slug}", None),
        ]
    requests += [
        ("POST", f"{ROOT}/activities/{private['id']}/invites/redeem", {"token": token}),
        ("GET", f"{ROOT}/activities?limit=50", None),
        ("GET", f"{ROOT}/chats", None),
        ("GET", f"{ROOT}/notifications", None),
        ("GET", f"{ROOT}/recommendations", None),
        ("GET", f"{ROOT}/users/me/rsvps", None),
    ]
    for username in world.usernames:
        requests += [
            ("GET", f"{ROOT}/users/{username}", None),
            ("GET", f"{ROOT}/users/{username}/stats", None),
            ("GET", f"{ROOT}/users/{username}/history", None),
        ]
    for method, path, body in requests:
        response = world.client.request(method, path, headers=headers, json=body)
        assert response.status_code < 500, (path, response.text)
        if response.status_code >= 300:
            continue
        seen.answered += 1
        if response.headers.get("content-type", "").startswith("application/json"):
            _check_levels(user, response.json(), path, seen)
        else:
            # HTML and calendar text name no level at all (the activities' own are all_levels).
            assert not any(level in response.text for level in LEVELS), path
    return seen


def _pushed(
    world: World,
    actors: tuple[int, ...],
    activity: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> dict[int, list[dict[str, Any]]]:
    """What each viewer's activity socket receives when the worker publishes the activity's
    realtime events (each once), read up to a marker published after them."""
    from contextlib import ExitStack

    from gatherx.core.redis_client import get_redis
    from gatherx.integrations.realtime import activity_channel, publish_activity_event
    from gatherx.outbox.repository import Claim, Queue
    from gatherx.realtime import router as realtime_router

    # The socket reads the signing key itself, not through the overridden dependency.
    monkeypatch.setattr(realtime_router, "get_signing_key", lambda: world.secret)

    with Session(get_engine()) as session:
        rows = session.execute(
            text("""
            SELECT id, event_type, event_version, payload, created_at FROM outbox_events
            WHERE payload->>'activity_id' = :id
              AND event_type IN ('rsvp.updated', 'activity.updated')
            ORDER BY created_at, id
            """),
            {"id": activity["id"]},
        ).all()
    assert rows
    marker = str(uuid4())
    frames: dict[int, list[dict[str, Any]]] = {actor: [] for actor in actors}
    path = f"/ws/activities/{activity['id']}"
    with ExitStack() as stack:
        sockets = {
            actor: stack.enter_context(
                world.client.websocket_connect(path, headers=world.headers(actor))
            )
            for actor in actors
        }
        for row in rows:
            publish_activity_event(
                Claim(
                    Queue.OUTBOX,
                    row.id,
                    f"inv29-{row.id}",
                    row.event_type,
                    row.event_version,
                    row.payload,
                    "inv29",
                    0,
                    datetime.now(UTC),
                    row.created_at,
                )
            )
        last = rows[-1]
        if last.event_type != "activity.updated":
            last = next(row for row in reversed(rows) if row.event_type == "activity.updated")
        get_redis().publish(
            activity_channel(UUID(activity["id"])),
            json.dumps(
                {
                    "event_id": marker,
                    "event_type": "activity.updated",
                    "event_version": 1,
                    "activity_id": activity["id"],
                    "occurred_at": datetime.now(UTC).isoformat(),
                    "payload": last.payload,
                }
            ),
        )
        for actor, socket in sockets.items():
            while (frame := socket.receive_json())["event_id"] != marker:
                frames[actor].append(frame)
    return frames


def test_inv29_levels_reach_only_the_member_and_the_host(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    # EVE's last level in the category comes from an earlier activity; she joins none below.
    earlier = world.activity()
    world.joined(EVE, earlier, "advanced")
    activity = world.activity(max_players=4, waitlist=2)
    ada = world.joined(ADA, activity, "intermediate")
    ben = world.joined(BEN, activity, "advanced")
    dan = world.joined(DAN, activity, "beginner")
    cai = world.joined(CAI, activity, "advanced")
    fay = world.joined(FAY, activity, "beginner")
    assert (cai["status"], fay["status"]) == ("waitlisted", "waitlisted")
    removed = world.client.post(
        f"{ROOT}/activities/{activity['id']}/rsvps/{dan['id']}/remove",
        headers=world.headers(HOST),
        json={"version": dan["version"]},
    )
    assert removed.status_code == 200, removed.text
    assert world.stored(cai["id"]).status == "offered"
    assert world.stored(fay["id"]).status == "waitlisted"
    # An invite-only activity: ADA is in with another level; anyone with the link previews it.
    private = world.activity(visibility="invite_only")
    invite = world.client.post(
        f"{ROOT}/activities/{private['id']}/invites", headers=world.headers(HOST), json={}
    )
    assert invite.status_code == 201, invite.text
    token = invite.json()["token"]
    hidden = world.client.post(
        f"{ROOT}/activities/{private['id']}/rsvps",
        headers=world.headers(ADA, f"join-{uuid4()}"),
        json={"version": private["version"], "level": "beginner", "invite_token": token},
    )
    assert hidden.status_code == 201, hidden.text
    # Recommendations: these two activities near home, in a pinned category, and no others.
    area = world.detail(HOST, activity)["venue"]["area_id"]
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("UPDATE users SET home_area_id = :area WHERE id = ANY(:users)"),
            {"area": area, "users": world.users},
        )
    for actor in range(len(world.users)):
        pinned = world.client.put(
            f"{ROOT}/users/me/category-prefs",
            headers=world.headers(actor),
            json={"category_ids": [world.category("sports")]},
        )
        assert pinned.status_code == 200, pinned.text
    from gatherx.modules.activities import service as activities_service

    candidates = activities_service.recommendation_candidates
    ours = {UUID(activity["id"]), UUID(private["id"])}
    monkeypatch.setattr(
        activities_service,
        "recommendation_candidates",
        lambda *args: [item for item in candidates(*args) if item.id in ours],
    )

    seen = {
        actor: _read_all(world, actor, activity, private, token)
        for actor in (HOST, ADA, FAY, DAN, EVE, None)
    }
    # Something was read, and each viewer was shown what they should be: nothing passes empty.
    assert all(view.answered >= 5 for view in seen.values())
    assert set(seen[HOST].rsvps) >= {
        ada["id"],
        ben["id"],
        cai["id"],
        fay["id"],
        hidden.json()["id"],
    }
    assert seen[HOST].rsvps[ada["id"]] == "intermediate"
    assert seen[HOST].rsvps[hidden.json()["id"]] == "beginner"
    assert seen[ADA].rsvps == {ada["id"]: "intermediate", hidden.json()["id"]: "beginner"}
    assert seen[FAY].rsvps == {fay["id"]: "beginner"}
    assert seen[DAN].rsvps == {dan["id"]: "beginner"}
    assert set(seen[EVE].rsvps.values()) <= {"advanced"}  # only her own earlier RSVP
    assert all(rsvp not in seen[EVE].rsvps for rsvp in (ada["id"], ben["id"], fay["id"]))
    assert "advanced" in seen[EVE].last_levels  # her own last level pre-fills her join
    assert seen[None].rsvps == {} and seen[None].last_levels == []

    # Realtime: what the sockets actually receive names no level; the host gets every RSVP's
    # update, a member only their own.
    pushed = _pushed(world, (HOST, ADA), activity, monkeypatch)
    for actor, frames in pushed.items():
        assert any(frame["event_type"] == "rsvp.updated" for frame in frames), actor
        for frame in frames:
            assert not any(level in json.dumps(frame) for level in LEVELS), frame
        if actor == ADA:
            assert {
                frame["payload"]["user_id"]
                for frame in frames
                if frame["event_type"] == "rsvp.updated"
            } == {str(world.users[ADA])}

    # Notifications start from the outbox too: no stored event or notification names a level.
    owners = [ada["id"], ben["id"], cai["id"], dan["id"], fay["id"]]
    with Session(get_engine()) as session:
        payloads = session.scalars(
            text("""
            SELECT payload::text FROM outbox_events
            WHERE payload->>'activity_id' = :id OR aggregate_id = ANY(:rsvps)
            """),
            {"id": activity["id"], "rsvps": [UUID(rsvp) for rsvp in owners]},
        ).all()
        notices = session.scalars(
            text("SELECT n::text FROM notifications n WHERE n.activity_id = :id"),
            {"id": activity["id"]},
        ).all()
    assert payloads
    for payload in [*payloads, *notices]:
        assert not any(level in payload for level in LEVELS), payload
    assert "level" not in RsvpUpdated.model_fields["payload"].annotation.model_fields  # type: ignore[union-attr]


def test_inv29_a_removed_member_still_sees_only_their_own_level(world: World) -> None:
    activity = world.activity()
    ada = world.joined(ADA, activity, "intermediate")
    ben = world.joined(BEN, activity, "advanced")
    removed = world.client.post(
        f"{ROOT}/activities/{activity['id']}/rsvps/{ben['id']}/remove",
        headers=world.headers(HOST),
        json={"version": ben["version"]},
    )
    assert removed.status_code == 200, removed.text
    mine = world.client.get(f"{ROOT}/users/me/rsvps", headers=world.headers(BEN))
    assert mine.status_code == 200
    seen = _Seen({}, [])
    _check_levels(world.users[BEN], mine.json(), "users/me/rsvps", seen)
    assert set(seen.rsvps) <= {ben["id"]}
    assert ada["id"] not in json.dumps(mine.json())


def test_old_rsvps_keep_a_null_level(world: World) -> None:
    """RSVPs from before levels stay null (shown as Not set); nothing is guessed."""
    activity = world.activity()
    rsvp = world.joined(ADA, activity, "beginner")
    with Session(get_engine()) as session, session.begin():
        session.execute(
            text("UPDATE rsvps SET level = NULL, level_at = NULL WHERE id = :id"),
            {"id": rsvp["id"]},
        )
        unset = session.scalar(
            select(func.count()).select_from(Rsvp).where(Rsvp.id == UUID(rsvp["id"]))
        )
    assert unset == 1
    roster = {row["id"]: row["level"] for row in world.roster(HOST, activity)}
    assert roster[rsvp["id"]] is None
    assert world.detail(ADA, activity)["viewer"]["rsvp"]["level"] is None
