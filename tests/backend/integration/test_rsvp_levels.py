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


def _levels_in(value: object, found: list[tuple[str, str]]) -> None:
    """Every RSVP level in a response, with the id of the object that carries it."""
    if isinstance(value, dict):
        level = value.get("level")
        # An activity's own level is public; only RSVP-shaped objects carry a member's level.
        if level in LEVELS and "title" not in value:
            found.append((str(value.get("id")), str(level)))
        for item in value.values():
            _levels_in(item, found)
    elif isinstance(value, list):
        for item in value:
            _levels_in(item, found)


def _reads(world: World, actor: int | None, activity: dict[str, Any]) -> list[Response]:
    """Every read that returns RSVP data, as this viewer (None: logged out)."""
    headers = world.headers(actor) if actor is not None else {}
    activity_id, slug = activity["id"], activity["public_slug"]
    paths = [
        f"{ROOT}/activities/{activity_id}",
        f"{ROOT}/activities/{slug}",
        f"{ROOT}/activities?limit=50",
        f"{ROOT}/activities/{activity_id}/rsvps",
        f"{ROOT}/activities/{activity_id}/messages",
        f"{ROOT}/chats",
        f"{ROOT}/notifications",
        f"{ROOT}/users/me/rsvps",
        f"/share/activity/{slug}",
    ]
    for username in world.usernames:
        paths += [
            f"{ROOT}/users/{username}",
            f"{ROOT}/users/{username}/stats",
            f"{ROOT}/users/{username}/history",
        ]
    return [world.client.get(path, headers=headers) for path in paths]


def test_inv29_levels_reach_only_the_member_and_the_host(world: World) -> None:
    activity = world.activity(max_players=4, waitlist=2)
    ada = world.joined(ADA, activity, "intermediate")
    ben = world.joined(BEN, activity, "advanced")
    dan = world.joined(DAN, activity, "beginner")
    cai = world.joined(CAI, activity, "advanced")
    fay = world.joined(FAY, activity, "intermediate")
    assert (cai["status"], fay["status"]) == ("waitlisted", "waitlisted")
    removed = world.client.post(
        f"{ROOT}/activities/{activity['id']}/rsvps/{dan['id']}/remove",
        headers=world.headers(HOST),
        json={"version": dan["version"]},
    )
    assert removed.status_code == 200, removed.text
    owners = {
        ada["id"]: ADA,
        ben["id"]: BEN,
        cai["id"]: CAI,
        dan["id"]: DAN,
        fay["id"]: FAY,
    }
    assert world.stored(cai["id"]).status == "offered"
    assert world.stored(fay["id"]).status == "waitlisted"

    # The host sees every level, and "Not set" (null) only where none was given.
    roster = {row["id"]: row["level"] for row in world.roster(HOST, activity)}
    assert roster[ada["id"]] == "intermediate"
    assert roster[ben["id"]] == "advanced"
    viewers: dict[str, int | None] = {
        "member": ADA,
        "waitlisted": FAY,
        "removed": DAN,
        "non-member": EVE,
        "logged out": None,
    }
    for label, actor in viewers.items():
        for response in _reads(world, actor, activity):
            found: list[tuple[str, str]] = []
            if response.headers.get("content-type", "").startswith("application/json"):
                _levels_in(response.json(), found)
            else:
                # The share preview is HTML for anyone: it names no RSVP level at all.
                assert not any(level in response.text for level in LEVELS), response.url
            for carrier, _ in found:
                assert owners.get(carrier) == actor, (label, response.url, carrier)

    # Realtime and notifications start from the outbox: no event carries a level.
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
    found: list[tuple[str, str]] = []
    _levels_in(mine.json(), found)
    assert all(carrier == ben["id"] for carrier, _ in found)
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
