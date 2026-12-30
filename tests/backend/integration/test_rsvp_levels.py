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
from time import sleep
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
from gatherx.modules.activities.schemas import CandidateActivity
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
        starts = datetime.now(UTC).replace(microsecond=0) + timedelta(days=68, hours=3 * self.slots)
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
        lambda queue, consume, **_: outbox_service.dispatch(
            queue, consume, kind="chat.system_message"
        ),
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

# Every route that may return activity or RSVP data is requested in the tests below, and every
# answer is checked as its caller sees it (`_Inspector`), or the route is in `_SKIP` with its own
# reason. Each route in `_READ` and `_WRITTEN` must answer with success at least once. A route
# whose answer the response models cannot describe (a dynamic dict, or no model) must also say
# in `_UNPARSED` what it holds and how it is checked. A route in none of these fails
# `test_inv29_every_route_with_activity_or_rsvp_data_is_checked`.
_READ = {
    ("GET", "/api/v1/activities"),
    ("GET", "/api/v1/activities/home-sections"),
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
    ("WS", "/ws/me"),
}
# Writes whose answers carry activity or RSVP data: each is made in the main test and its answer
# is checked like a read, as its caller. Writes that answer with no such data (an invite, the
# reminders, attendance, a vote) are not listed: the route check shows that they carry none.
_WRITTEN = {
    ("PATCH", "/api/v1/venues/{venue_id}/address"),
    ("POST", "/api/v1/activities"),
    ("PATCH", "/api/v1/activities/{activity_id}"),
    ("POST", "/api/v1/activities/{activity_id}/publish"),
    ("POST", "/api/v1/activities/{activity_id}/cancel"),
    ("POST", "/api/v1/activities/{activity_id}/rsvps"),
    ("POST", "/api/v1/rsvps/{rsvp_id}/accept"),
    ("PUT", "/api/v1/rsvps/{rsvp_id}/level"),
    ("POST", "/api/v1/rsvps/{rsvp_id}/cancel"),
    ("POST", "/api/v1/activities/{activity_id}/rsvps/{rsvp_id}/remove"),
    ("POST", "/api/v1/activities/{activity_id}/messages"),
    ("POST", "/api/v1/activities/{activity_id}/polls"),
}
_SKIP = {
    ("GET", "/api/v1/regions"): "a region's `level` is state or area, never a person's",
}
_SYSTEM_PARAMS = "a chat message's system_params dict: its keys are checked per notice code"
_UNPARSED = {
    ("GET", "/api/v1/chats"): _SYSTEM_PARAMS + " (the last message)",
    ("GET", "/api/v1/activities/{activity_id}/messages"): _SYSTEM_PARAMS,
    ("POST", "/api/v1/activities/{activity_id}/messages"): _SYSTEM_PARAMS,
    ("POST", "/api/v1/activities/{activity_id}/polls"): _SYSTEM_PARAMS,
    ("GET", "/api/v1/activities/{activity_id}/ics"): "calendar text: read, and names no level",
    ("GET", "/share/activity/{slug}"): "HTML: read, and names no level",
    ("GET", "/api/v1/auth/csrf"): "no body: it only sets the CSRF cookie",
    ("GET", "/media/{kind}/{file_id}.webp"): "image bytes of a profile photo",
    ("WS", "/ws/me"): "JSON frames: read, each checked as an answer to that viewer",
}
# The keys a notice's system_params may have (system_design chat_messages; ADR 0020).
_NOTICE_KEYS: dict[str, set[str] | None] = {
    "cancelled": None,
    "time_changed": {"starts_at", "ends_at"},
    "venue_changed": None,
    "level_changed": {"level"},
    "gear_renamed": {"from", "to"},
    "teams_confirmed": None,
}
_ACTIVITY_LEVELS = {"all_levels", *LEVELS}
_LEVEL_FIELDS = {"level", "last_level"}
_DATA_FIELDS = _LEVEL_FIELDS | {"activity_id", "title", "rsvp", "viewer"}


def _model_shape(model: object, seen: set[type]) -> tuple[set[str], bool]:
    """Every field name reachable from a response model (through lists, unions and models), and
    whether any part of it is a dynamic dict or `Any` the field names cannot describe."""
    from collections.abc import Mapping
    from typing import get_args, get_origin

    from pydantic import BaseModel

    names: set[str] = set()
    if model in LEVELS:
        names.add("level")  # a field that can hold a person's level, whatever it is called
    opaque = (
        model is Any or model is object or model is dict or get_origin(model) in (dict, Mapping)
    )
    if isinstance(model, type) and issubclass(model, BaseModel):
        if model in seen:
            return names, False
        seen.add(model)
        for name, field in model.model_fields.items():
            names.add(name)
            inner, dynamic = _model_shape(field.annotation, seen)
            names |= inner
            opaque = opaque or dynamic
    for argument in get_args(model):
        inner, dynamic = _model_shape(argument, seen)
        names |= inner
        opaque = opaque or dynamic
    return names, opaque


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


def _unlisted(
    routes: list[tuple[str, str, object, int | None]],
) -> tuple[list[tuple[str, str, list[str]]], list[tuple[str, str]]]:
    """The routes that carry activity or RSVP data but are in no list, and those whose answer the
    models do not describe but `_UNPARSED` does not name."""
    classified = _READ | _WRITTEN | set(_SKIP)
    unchecked, unparsed = [], []
    for method, path, model, status in routes:
        fields, opaque = _model_shape(model, set())
        if model is None and (method in {"GET", "WS"} or status != 204):
            opaque = True  # a body no model describes; without a status the answer is a 200
        carries = fields & _DATA_FIELDS
        if carries and (method, path) not in classified:
            unchecked.append((method, path, sorted(carries)))
        if opaque and (method, path) not in _UNPARSED:
            unparsed.append((method, path))
    return unchecked, unparsed


def test_inv29_every_route_with_activity_or_rsvp_data_is_checked() -> None:
    routes = _served_routes()
    assert len(routes) > 80, "the route list came back short: the walk no longer sees the app"
    served = {(method, path) for method, path, *_ in routes}
    classified = _READ | _WRITTEN | set(_SKIP)
    unchecked, unparsed = _unlisted(routes)
    assert unchecked == [], "read or write these routes in the INV-29 test, or say why not"
    assert unparsed == [], "say in _UNPARSED what these answers hold and how they are checked"
    # The lists name only routes that exist, so a renamed route cannot hide behind a stale entry.
    assert (classified | set(_UNPARSED)) - served == set()
    assert _READ.isdisjoint(_WRITTEN) and _READ.isdisjoint(_SKIP) and _WRITTEN.isdisjoint(_SKIP)
    # /ws/me sends these models: none of them has a level field.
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
        fields, opaque = _model_shape(event, set())
        assert fields & _LEVEL_FIELDS == set(), event
        assert not opaque, event


def test_inv29_the_route_check_notices_a_renamed_level_and_a_write_without_a_model() -> None:
    from pydantic import create_model

    from gatherx.modules.activities.schemas import RsvpLevel

    renamed = create_model("Renamed", strength=(RsvpLevel | None, None))
    routes: list[tuple[str, str, object, int | None]] = [
        ("GET", "/renamed", list[renamed], None),  # type: ignore[valid-type]
        ("POST", "/no-model", None, None),
        ("POST", "/created", None, 201),
        ("DELETE", "/no-body", None, 204),
    ]
    unchecked, unparsed = _unlisted(routes)
    assert unchecked == [("GET", "/renamed", ["level"])]
    assert unparsed == [("POST", "/no-model"), ("POST", "/created")]


def test_inv29_the_answer_check_notices_a_level_under_another_name() -> None:
    seen = _Seen({}, [])
    for leak in (
        {"id": "1", "strength": "beginner"},
        {"people": [{"skills": ["Advanced"]}]},
        {"counts": {"intermediate": 2}},
    ):
        with pytest.raises(AssertionError, match="a level under another name"):
            _check_levels(None, leak, "/leak", seen)
    _check_levels(None, {"title": "Beginner night", "tags": ["beginner-friendly"]}, "/ok", seen)


@dataclass
class _Seen:
    """What one viewer was shown: RSVP levels by RSVP id, every last_level, and how many answers
    were checked."""

    rsvps: dict[str, str]
    last_levels: list[str]
    answered: int = 0


def _check_levels(actor: UUID | None, body: object, url: str, seen: _Seen) -> None:
    """Each `level` must be the activity's own, or an RSVP's stored level shown to its owner or the
    activity's host. Each activity's `viewer.last_level` must be exactly the viewer's newest given
    level in that category (none for no level, or logged out), and appears nowhere else. A
    notice's system_params has only the keys of its code. A level word alone, as a value or a key,
    is a level under another name; one turned into a number or put inside a text is not found."""
    levels: list[dict[str, Any]] = []
    viewers: list[tuple[dict[str, Any], dict[str, Any]]] = []

    def walk(value: object, parent: str | None = None) -> None:
        if isinstance(value, list):
            for item in value:
                walk(item, parent)
            return
        if isinstance(value, str) and parent not in _LEVEL_FIELDS:
            assert value.lower() not in LEVELS, (url, "a level under another name", parent)
        if not isinstance(value, dict):
            return
        if "system_code" in value:
            code, params = value["system_code"], value.get("system_params")
            if code is None:
                assert params is None, (url, "system_params on a member's message", value)
            else:
                assert code in _NOTICE_KEYS, (url, "an unknown notice", code)
                keys = _NOTICE_KEYS[code]
                assert (None if params is None else set(params)) == keys, (url, code, params)
                if code == "level_changed":
                    assert isinstance(params, dict) and params["level"] in _ACTIVITY_LEVELS, url
        if isinstance(value.get("viewer"), dict) and "category_id" in value:
            viewers.append((value, value["viewer"]))
        if value.get("level") is not None:
            levels.append(value)
        if value.get("last_level") is not None:
            assert parent == "viewer", (url, "a last_level outside an activity's viewer", value)
        for name, item in value.items():
            assert name.lower() not in LEVELS, (url, "a level under another name", parent)
            if name != "system_params":
                walk(item, name)

    walk(body)
    ids = [str(obj.get("id")) for obj in levels]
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
        # The newest given level per category, worked out here rather than by the service.
        last = {
            category: level
            for category, level in session.execute(
                text("""
                SELECT DISTINCT ON (a.category_id) a.category_id::text, r.level
                FROM rsvps r JOIN activities a ON a.id = r.activity_id
                WHERE r.user_id = :user AND r.level IS NOT NULL AND r.level_at IS NOT NULL
                ORDER BY a.category_id, r.level_at DESC, r.id DESC
                """),
                {"user": actor},
            ).tuples()
        }
    for obj in levels:
        value, carrier = obj["level"], str(obj.get("id"))
        if carrier in activities:
            assert value == activities[carrier], (url, "activity level", carrier, value)
            continue
        assert carrier in rsvps, (url, "a level on neither an activity nor an RSVP", obj)
        owner, stored, host = rsvps[carrier]
        assert actor in (owner, host), (url, "someone else's level", carrier)
        assert value == stored, (url, "a level that is not the stored one", carrier, value)
        seen.rsvps[carrier] = value
    for activity, viewer in viewers:
        expected = last.get(str(activity["category_id"])) if actor is not None else None
        assert viewer.get("last_level") == expected, (url, "last_level", activity["id"], viewer)
        if expected is not None:
            seen.last_levels.append(expected)


@dataclass
class _Inspector:
    """Checks every answer the test client receives as its caller sees it, and records which
    routes answered with success. Installed as the client's response hook."""

    secret: str
    seen: dict[UUID | None, _Seen]
    answered: set[tuple[str, str]]
    routes: list[tuple[str, Any, str]]

    @classmethod
    def install(cls, world: World) -> "_Inspector":
        from starlette.routing import compile_path

        routes = [
            (method, compile_path(path)[0], path)
            for method, path, *_ in _served_routes()
            if method != "WS"
        ]
        inspector = cls(world.secret, {}, set(), routes)
        world.client.event_hooks = {"request": [], "response": [inspector]}
        return inspector

    def view(self, actor: UUID | None) -> _Seen:
        return self.seen.setdefault(actor, _Seen({}, []))

    def __call__(self, response: Response) -> None:
        from gatherx.core.security import decode_access_session

        request = response.request
        path = request.url.path
        route = next(
            (t for m, regex, t in self.routes if m == request.method and regex.match(path)), None
        )
        assert route is not None, (request.method, path, "no such route")
        assert response.status_code < 500, (request.method, path, response.status_code)
        if response.status_code >= 300:
            return
        self.answered.add((request.method, route))
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        actor = decode_access_session(token, self.secret).user_id if scheme == "Bearer" else None
        response.read()
        view = self.view(actor)
        view.answered += 1
        kind = response.headers.get("content-type", "")
        if kind.startswith("application/json"):
            _check_levels(actor, response.json(), f"{request.method} {route}", view)
        elif kind.startswith("text/"):
            # HTML and calendar text name no level at all (the activities' own are all_levels).
            assert not any(level in response.text for level in LEVELS), path


def _read_all(
    world: World,
    actor: int | None,
    public: dict[str, Any],
    private: dict[str, Any],
    token: str,
) -> None:
    """Every HTTP read in `_READ`, as this viewer (None: logged out). Each answer is checked by
    the inspector; a read this viewer may make must succeed."""
    headers = world.headers(actor) if actor is not None else {}
    signed_in: set[int | None] = {HOST, ADA, FAY, DAN, EVE}
    everyone = signed_in | {None}
    members: set[int | None] = {HOST, ADA}  # seated in both activities
    host: set[int | None] = {HOST}
    requests: list[tuple[str, str, dict[str, Any] | None, set[int | None]]] = []
    for activity, opened in ((public, signed_in), (private, members)):
        activity_id, slug = activity["id"], activity["public_slug"]
        shared = everyone if activity is public else set()  # an invite-only page is not shared
        requests += [
            ("GET", f"{ROOT}/activities/{activity_id}", None, opened),
            ("GET", f"{ROOT}/activities/{slug}", None, opened),
            ("GET", f"{ROOT}/activities/{activity_id}/rsvps", None, host),
            ("GET", f"{ROOT}/activities/{activity_id}/attendance", None, host),
            ("GET", f"{ROOT}/activities/{activity_id}/gear", None, members),
            ("GET", f"{ROOT}/activities/{activity_id}/ics", None, members),
            ("GET", f"{ROOT}/activities/{activity_id}/invites", None, host),
            ("GET", f"{ROOT}/activities/{activity_id}/messages", None, members),
            ("GET", f"{ROOT}/share/activity/{slug}", None, shared),
            ("GET", f"/share/activity/{slug}", None, shared),
        ]
    requests += [
        ("POST", f"{ROOT}/activities/{private['id']}/invites/redeem", {"token": token}, signed_in),
        ("GET", f"{ROOT}/activities?limit=50", None, signed_in),
        ("GET", f"{ROOT}/activities?browse=true&limit=50", None, signed_in),
        ("GET", f"{ROOT}/activities/home-sections", None, signed_in),
        ("GET", f"{ROOT}/chats", None, signed_in),
        ("GET", f"{ROOT}/notifications", None, signed_in),
        ("GET", f"{ROOT}/recommendations", None, signed_in),
        ("GET", f"{ROOT}/recommendations?browse=true", None, signed_in),
        ("GET", f"{ROOT}/users/me/rsvps", None, signed_in),
    ]
    for username in world.usernames:
        requests += [
            ("GET", f"{ROOT}/users/{username}", None, everyone),
            ("GET", f"{ROOT}/users/{username}/stats", None, everyone),
            ("GET", f"{ROOT}/users/{username}/history", None, everyone),
        ]
    for method, path, body, allowed in requests:
        response = world.client.request(method, path, headers=headers, json=body)
        if actor in allowed:
            assert response.status_code < 300, (actor, method, path, response.text)


def _browser(world: World, actor: int) -> dict[str, str]:
    """A signed-in browser's cookies and headers, as /ws/me needs them (ticket, then socket)."""
    from hashlib import sha256
    from http.cookies import SimpleCookie

    from fastapi import Response as Answer

    from gatherx.core.config import get_settings
    from gatherx.core.web_session import CSRF_COOKIE, CSRF_HEADER, set_session
    from gatherx.modules.auth.models import RefreshToken

    now = datetime.now(UTC)
    refresh = token_urlsafe(32)
    with Session(get_engine()) as session, session.begin():
        session.add(
            RefreshToken(
                id=uuid4(),
                user_id=world.users[actor],
                family_id=uuid4(),
                token_hash=sha256(refresh.encode()).hexdigest(),
                expires_at=now + timedelta(days=1),
            )
        )
    answer = Answer()
    access = issue_access_token(world.users[actor], world.secret, now)
    set_session(answer, access, refresh, 900, world.secret)
    cookies: SimpleCookie = SimpleCookie()
    for name, value in answer.raw_headers:
        if name == b"set-cookie":
            cookies.load(value.decode())
    return {
        "Cookie": "; ".join(f"{name}={item.value}" for name, item in cookies.items()),
        "Origin": get_settings().web_origin,
        CSRF_HEADER: cookies[CSRF_COOKIE].value,
    }


def _pushed(
    world: World,
    inspector: _Inspector,
    actors: tuple[int, ...],
    activity: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> dict[tuple[str, int], list[dict[str, Any]]]:
    """What each viewer's `/ws/me` socket receives when the worker publishes the activity's realtime
    events (each once), read up to a marker published after them. Each frame is checked as an
    answer to that viewer."""
    from contextlib import ExitStack

    from gatherx.core.redis_client import get_redis
    from gatherx.integrations.realtime import activity_channel, publish_activity_event
    from gatherx.outbox.repository import Claim, Queue
    from gatherx.realtime import router as realtime_router

    # The sockets read the signing key themselves, not through the overridden dependency.
    monkeypatch.setattr(realtime_router, "get_signing_key", lambda: world.secret)

    with Session(get_engine()) as session:
        rows = session.execute(
            text("""
            SELECT id, event_type, event_version, payload, created_at FROM outbox_events
            WHERE payload->>'activity_id' = :id
              AND event_type IN ('rsvp.updated', 'activity.updated', 'chat.message_created')
            ORDER BY created_at, id
            """),
            {"id": activity["id"]},
        ).all()
    assert {row.event_type for row in rows} == {
        "rsvp.updated",
        "activity.updated",
        "chat.message_created",
    }
    marker = str(uuid4())
    frames: dict[tuple[str, int], list[dict[str, Any]]] = {}
    with ExitStack() as stack:
        sockets = {}
        for actor in actors:
            browser = _browser(world, actor)
            ticket = world.client.post(f"{ROOT}/ws-tickets", headers=browser)
            assert ticket.status_code == 201, ticket.text
            sockets["me", actor] = stack.enter_context(
                world.client.websocket_connect(
                    f"/ws/me?ticket={ticket.json()['ticket']}",
                    headers={"Origin": browser["Origin"], "Cookie": browser["Cookie"]},
                )
            )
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
        for (kind, actor), socket in sockets.items():
            received = frames.setdefault((kind, actor), [])
            while (frame := socket.receive_json()).get("event_id") != marker:
                received.append(frame)
                view = inspector.view(world.users[actor])
                _check_levels(world.users[actor], frame, f"WS {kind}", view)
                assert not any(level in json.dumps(frame) for level in LEVELS), frame
        # Close /ws/me from this side and let the server finish: TestClient would otherwise cancel
        # the socket's task on the way out, and that cancellation leaks from the hub's teardown.
        for socket in sockets.values():
            socket.close()
        hub = app.state.websocket_hub
        deadline = datetime.now(UTC) + timedelta(seconds=5)
        while hub.peers:
            assert datetime.now(UTC) < deadline, "the /ws/me sockets must close"
            sleep(0.02)
    inspector.answered.add(("WS", "/ws/me"))
    return frames


def _drain_chat_notices(monkeypatch: pytest.MonkeyPatch) -> int:
    """Post the queued chat notices as the worker would, and nothing else."""
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **_: outbox_service.dispatch(
            queue, consume, kind="chat.system_message"
        ),
    )
    return worker.drain_outbox()


def _writes(world: World, monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """The writes in `_WRITTEN` the reads do not already make, on an activity of their own:
    each answer is checked by the inspector as its caller."""
    extra = world.activity(max_players=2, waitlist=1)  # the host's seat and one more
    ben = world.joined(BEN, extra, "beginner")
    cai = world.joined(CAI, extra, "advanced")
    assert cai["status"] == "waitlisted"
    world.cancel(BEN, ben)  # the seat goes to CAI as an offer
    offered = world.client.get(f"{ROOT}/users/me/rsvps", headers=world.headers(CAI))
    version = next(r["version"] for r in offered.json()["items"] if r["id"] == cai["id"])
    accepted = world.client.post(
        f"{ROOT}/rsvps/{cai['id']}/accept",
        headers=world.headers(CAI, f"accept-{uuid4()}"),
        json={"version": version},
    )
    assert accepted.status_code == 200, accepted.text
    assert world.set_level(CAI, cai["id"], "intermediate").status_code == 200
    room = f"{ROOT}/activities/{extra['id']}"
    sent = world.client.post(
        f"{room}/messages",
        headers=world.headers(CAI),
        json={"client_message_id": str(uuid4()), "body": "See you"},
    )
    assert sent.status_code == 201, sent.text
    poll = world.client.post(
        f"{room}/polls",
        headers=world.headers(HOST),
        json={"client_message_id": str(uuid4()), "question": "Court?", "options": ["A", "B"]},
    )
    assert poll.status_code == 201, poll.text
    current = world.detail(HOST, extra)["version"]
    patched = world.client.patch(
        room, headers=world.headers(HOST), json={"version": current, "level": "advanced"}
    )
    assert patched.status_code == 200, patched.text
    assert _drain_chat_notices(monkeypatch) == 1  # level_changed, with its one key
    messages = world.client.get(f"{room}/messages", headers=world.headers(CAI))
    assert "level_changed" in [m["system_code"] for m in messages.json()["items"]]
    cancelled = world.client.post(
        f"{room}/cancel",
        headers=world.headers(HOST),
        json={"version": patched.json()["version"], "reason": "Rain"},
    )
    assert cancelled.status_code == 200, cancelled.text
    return extra


def test_inv29_levels_reach_only_the_member_and_the_host(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    inspector = _Inspector.install(world)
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
    # An invite-only activity: ADA is in with another level, given later, so her last level in
    # the category is Beginner; anyone with the link previews it.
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
    # A member's message in the room, so both sockets get a chat event too.
    said = world.client.post(
        f"{ROOT}/activities/{activity['id']}/messages",
        headers=world.headers(ADA),
        json={"client_message_id": str(uuid4()), "body": "Hello"},
    )
    assert said.status_code == 201, said.text
    extra = _writes(world, monkeypatch)
    world.detail(CAI, activity)  # her last level now comes from the change in `extra`
    venue = world.detail(HOST, activity)["venue"]
    address_preview = world.client.patch(
        f"{ROOT}/venues/{venue['id']}/address",
        headers=world.headers(HOST),
        json={"address": "Address change review"},
    )
    assert address_preview.status_code == 200 and address_preview.json()["requires_confirmation"]
    # Recommendations: these two activities near home, in a pinned category, and no others.
    area = venue["area_id"]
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

    def only_ours(*args: Any) -> tuple[list[CandidateActivity], int]:
        found, count = candidates(*args)
        return [item for item in found if item.id in ours], count

    monkeypatch.setattr(activities_service, "recommendation_candidates", only_ours)

    for reader in (HOST, ADA, FAY, DAN, EVE, None):
        _read_all(world, reader, activity, private, token)
    # Realtime: what both sockets actually receive names no level; the host gets every RSVP's
    # update, a member only their own.
    pushed = _pushed(world, inspector, (HOST, ADA), activity, monkeypatch)

    # Every listed route answered at least once with success, and was checked.
    assert (_READ | _WRITTEN) - inspector.answered == set()
    seen = {
        actor: inspector.view(world.users[actor] if actor is not None else None)
        for actor in (HOST, ADA, CAI, FAY, DAN, EVE, None)
    }
    # Something was read, and each viewer was shown what they should be: nothing passes empty.
    assert all(view.answered >= 5 for view in seen.values())
    assert set(seen[HOST].rsvps) >= {
        ada["id"],
        ben["id"],
        cai["id"],
        fay["id"],
        dan["id"],
        hidden.json()["id"],
    }
    assert seen[HOST].rsvps[ada["id"]] == "intermediate"
    assert seen[HOST].rsvps[hidden.json()["id"]] == "beginner"
    assert seen[ADA].rsvps == {ada["id"]: "intermediate", hidden.json()["id"]: "beginner"}
    assert seen[FAY].rsvps == {fay["id"]: "beginner"}
    assert seen[DAN].rsvps == {dan["id"]: "beginner"}
    assert set(seen[EVE].rsvps.values()) <= {"advanced"}  # only her own earlier RSVP
    assert all(rsvp not in seen[EVE].rsvps for rsvp in (ada["id"], ben["id"], fay["id"]))
    # The last level pre-fills a join: the newest one given, per viewer.
    assert set(seen[ADA].last_levels) == {"beginner"}
    assert set(seen[EVE].last_levels) == {"advanced"}
    assert set(seen[CAI].last_levels) == {"intermediate"}  # changed after accepting in `extra`
    assert seen[None].rsvps == {} and seen[None].last_levels == []
    # /ws/me carries both chat and activity/RSVP events.
    assert any(frame["event_type"] == "chat.message_created" for frame in pushed["me", ADA])
    assert any(frame["event_type"] == "rsvp.updated" for frame in pushed["me", HOST])
    assert {
        frame["payload"]["user_id"]
        for frame in pushed["me", ADA]
        if frame["event_type"] == "rsvp.updated"
    } == {str(world.users[ADA])}

    # Notifications start from the outbox too: no stored event or notification names a level.
    owners = [ada["id"], ben["id"], cai["id"], dan["id"], fay["id"]]
    with Session(get_engine()) as session:
        payloads = session.scalars(
            text("""
            SELECT payload::text FROM outbox_events
            WHERE payload->>'activity_id' = ANY(:ids) OR aggregate_id = ANY(:rsvps)
            """),
            {"ids": [activity["id"], extra["id"]], "rsvps": [UUID(rsvp) for rsvp in owners]},
        ).all()
        notices = session.scalars(
            text("SELECT n::text FROM notifications n WHERE n.activity_id = ANY(:ids)"),
            {"ids": [UUID(activity["id"]), UUID(extra["id"])]},
        ).all()
    assert payloads
    for payload in [*payloads, *notices]:
        # The level_changed request carries the activity's own new level, and nothing else does.
        if '"code": "level_changed"' in payload:
            assert json.loads(payload)["params"] == {"level": "advanced"}, payload
            continue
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
