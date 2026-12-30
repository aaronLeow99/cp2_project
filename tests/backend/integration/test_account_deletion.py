"""Deleting an account (ADR 0028): the request, the cleanup and what stays.

The data is committed, because the cleanup opens its own transactions, and removed afterwards.
"""

import os
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from secrets import token_urlsafe
from threading import Event
from time import monotonic, sleep
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from pwdlib import PasswordHash
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.core.web_session import (
    ACCESS_COOKIE,
    CLIENT_HEADER,
    CSRF_COOKIE,
    CSRF_HEADER,
    REFRESH_COOKIE,
)
from gatherx.main import app
from gatherx.modules.account import service as account
from gatherx.modules.activities import repository as activities_repository
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import InvalidActivity
from gatherx.modules.activities.models import Venue
from gatherx.modules.activities.schemas import ActivityView
from gatherx.modules.auth import service as auth
from gatherx.modules.chat import service as chat
from gatherx.modules.media.storage import LocalStorage
from gatherx.modules.notifications import service as notifications
from gatherx.modules.rsvp import repository as rsvp_repository
from gatherx.modules.rsvp import service as rsvp
from gatherx.modules.share import repository as share_repository
from gatherx.modules.users import service as users
from gatherx.modules.users.schemas import ProfileMediaKind
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL and Redis"
    ),
]
API = "/api/v1"
ME = f"{API}/users/me"
ORIGIN = "https://gatherx.test"
PASSWORD = "correct horse battery staple"
ADDRESS = "7 Jalan Rahsia, Secret Court"
NOBODY = UUID(int=0)  # share_clicks: a link without a sharer
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)


@lru_cache(maxsize=1)
def _password_hash() -> str:
    return PasswordHash.recommended().hash(PASSWORD)


def _error(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


@dataclass
class Scene:
    client: TestClient
    secret: str
    people: list[UUID] = field(default_factory=list)
    activities: list[UUID] = field(default_factory=list)
    venues: list[UUID] = field(default_factory=list)

    def sql(self, statement: str, **values: object) -> list[Any]:
        """Run one statement and commit it; the rows, if it returns any."""
        with get_engine().begin() as conn:
            result = conn.execute(text(statement), values)
            return list(result) if result.returns_rows else []

    def value(self, statement: str, **values: object) -> Any:
        [(found,)] = self.sql(statement, **values)
        return found

    def person(self, name: str = "Dana", *, visibility: str | None = None) -> UUID:
        user_id = uuid4()
        self.people.append(user_id)
        self.sql(
            "INSERT INTO users (id, email, password_hash, display_name, username,"
            " email_verified_at, bio) VALUES (:id, :email, :hash, :name, :username, now(), 'Hi')",
            id=user_id,
            email=f"{user_id.hex}@example.test",
            hash=_password_hash(),
            name=name,
            username=f"u{user_id.hex[:12]}",
        )
        if visibility is not None:
            self.sql(
                "INSERT INTO user_settings (user_id, profile_visibility) VALUES (:id, :visibility)",
                id=user_id,
                visibility=visibility,
            )
        return user_id

    def venue(self, owner: UUID | None = None, *, name: str | None = None) -> UUID:
        venue_id = uuid4()
        self.venues.append(venue_id)
        self.sql(
            "INSERT INTO venues (id, name, address, area_id, created_by, location) SELECT"
            " :id, :name, :address, id, :owner, 'SRID=4326;POINT(101.62 3.11)' FROM regions"
            " WHERE code = 'my-sgr-petaling-jaya'",
            id=venue_id,
            name=name or f"Hall {venue_id.hex[:6]}",
            address=ADDRESS,
            owner=owner,
        )
        return venue_id

    def activity(
        self,
        host: UUID,
        *,
        starts: timedelta = DAY,
        hours: int = 2,
        status: str = "published",
        venue: UUID | None = None,
        places: int = 4,
        waitlist: int = 4,
        title: str = "Weeknight doubles",
    ) -> UUID:
        activity_id = uuid4()
        self.activities.append(activity_id)
        start = datetime.now(UTC) + starts
        self.sql(
            "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug, title,"
            " description, time_range, min_players, max_players, waitlist_capacity,"
            " fee_minor_units, status, cancelled_at, cancellation_reason) SELECT :id, :host, id,"
            " :venue, :slug, :title, 'Bring water', tstzrange(:starts, :ends), 1, :places,"
            " :waitlist, 0, :status, :cancelled, :reason"
            " FROM categories WHERE code = 'social-meetups'",
            id=activity_id,
            host=host,
            venue=venue or self.venue(),
            slug=activity_id.hex[:10],
            title=title,
            starts=start,
            ends=start + hours * HOUR,
            places=places,
            waitlist=waitlist,
            status=status,
            cancelled=datetime.now(UTC) if status == "cancelled" else None,
            reason="Rain" if status == "cancelled" else None,
        )
        return activity_id

    def book(self, activity_id: UUID, user_id: UUID, status: str = "confirmed") -> UUID:
        rsvp_id = uuid4()
        now = datetime.now(UTC)
        self.sql(
            "INSERT INTO rsvps (id, activity_id, user_id, status, is_organiser, time_range,"
            " queued_at, confirmed_at, offer_expires_at) SELECT :id, a.id, :user, :status,"
            " a.organiser_id = :user, a.time_range, clock_timestamp() - interval '2 days',"
            " :confirmed, :offered FROM activities a WHERE a.id = :activity",
            id=rsvp_id,
            activity=activity_id,
            user=user_id,
            status=status,
            confirmed=now - DAY if status == "confirmed" else None,
            offered=now + HOUR if status == "offered" else None,
        )
        return rsvp_id

    def poll(self, activity_id: UUID, author: UUID, *, closes: timedelta | None = None) -> UUID:
        message_id = uuid4()
        now = datetime.now(UTC)
        self.sql(
            "INSERT INTO chat_messages (id, activity_id, user_id, kind, client_message_id, body,"
            " created_at) VALUES (:id, :activity, :author, 'poll', :id, 'Snacks?', :at)",
            id=message_id,
            activity=activity_id,
            author=author,
            at=now - DAY,
        )
        self.sql(
            "INSERT INTO chat_polls (message_id, activity_id, closes_at, revision)"
            " VALUES (:id, :activity, :closes, 0)",
            id=message_id,
            activity=activity_id,
            closes=None if closes is None else now + closes,
        )
        self.sql(
            "INSERT INTO chat_poll_options (id, message_id, position, label) VALUES"
            " (gen_random_uuid(), :id, 0, 'Yes'), (gen_random_uuid(), :id, 1, 'No')",
            id=message_id,
        )
        return message_id

    def vote(self, message_id: UUID, *voters: UUID) -> None:
        for voter in voters:
            self.sql(
                "INSERT INTO chat_poll_votes (message_id, user_id, option_id, voted_at, updated_at)"
                " SELECT :poll, :user, id, now() - interval '1 hour', now() - interval '1 hour'"
                " FROM chat_poll_options WHERE message_id = :poll AND position = 0",
                poll=message_id,
                user=voter,
            )

    def voters(self, message_id: UUID) -> set[UUID]:
        rows = self.sql("SELECT user_id FROM chat_poll_votes WHERE message_id = :id", id=message_id)
        return {row.user_id for row in rows}

    def shared(self, activity_id: UUID, ref: UUID, count: int, day: str = "2026-12-01") -> None:
        """Clicks on a link to this activity that `ref` shared."""
        self.sql(
            "INSERT INTO share_clicks VALUES ('activity', :target, :ref, CAST(:day AS date),"
            " :count)",
            target=activity_id,
            ref=ref,
            day=day,
            count=count,
        )

    def clicks(self, activity_id: UUID) -> dict[tuple[str, UUID], int]:
        rows = self.sql(
            "SELECT day, ref_user_id, count FROM share_clicks WHERE target_id = :id",
            id=activity_id,
        )
        return {(str(day), ref): count for day, ref, count in rows}

    def headers(self, user_id: UUID) -> dict[str, str]:
        token = issue_access_token(user_id, self.secret, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def call(
        self, method: str, path: str, user_id: UUID, body: object = None, key: str | None = None
    ) -> Response:
        headers = self.headers(user_id) | ({"Idempotency-Key": key} if key else {})
        response: Response = self.client.request(method, f"{API}{path}", headers=headers, json=body)
        return response

    def view(self, activity_id: UUID, viewer: UUID) -> dict[str, Any]:
        response = self.call("GET", f"/activities/{activity_id}", viewer)
        assert response.status_code == 200, response.json()
        found: dict[str, Any] = response.json()
        return found

    def delete(self, user_id: UUID, password: str = PASSWORD) -> Response:
        return self.call("DELETE", "/users/me", user_id, {"password": password})

    def deleted(self, user_id: UUID) -> None:
        """Delete the account; the cleanup has not run yet."""
        assert self.delete(user_id).status_code == 204

    def clean(self, *user_ids: UUID) -> None:
        for user_id in user_ids:
            account.clean_up(user_id, "cleanup-fixture")

    def status(self, rsvp_id: UUID) -> str:
        return str(self.value("SELECT status FROM rsvps WHERE id = :id", id=rsvp_id))

    def finished(self, user_id: UUID) -> bool:
        return bool(
            self.value(
                "SELECT cleanup_finished_at IS NOT NULL FROM users WHERE id = :id", id=user_id
            )
        )

    def settle(self, user_id: UUID) -> None:
        """Ten minutes pass after the deletion."""
        self.sql(
            "UPDATE users SET deleted_at = deleted_at - interval '10 minutes' WHERE id = :id",
            id=user_id,
        )

    def cleanup_events(self, user_id: UUID) -> list[str]:
        rows = self.sql(
            "SELECT status FROM outbox_events WHERE event_type = 'account.deleted'"
            " AND aggregate_id = :id ORDER BY created_at, id",
            id=user_id,
        )
        return [row.status for row in rows]

    def clear(self) -> None:
        own = {"people": self.people, "activities": self.activities, "venues": self.venues}
        seats = "(SELECT id FROM rsvps WHERE activity_id = ANY(:activities))"
        for statement in (
            "DELETE FROM outbox_events",
            "DELETE FROM scheduled_tasks",
            "DELETE FROM notifications WHERE user_id = ANY(:people)",
            "DELETE FROM share_clicks WHERE target_id = ANY(:activities)",
            f"DELETE FROM attendance_labels WHERE rsvp_id IN {seats}",
            f"DELETE FROM attendance_events WHERE rsvp_id IN {seats}",
            f"DELETE FROM rsvp_status_history WHERE rsvp_id IN {seats}",
            "DELETE FROM rsvps WHERE activity_id = ANY(:activities)",
            "DELETE FROM activities WHERE id = ANY(:activities) OR organiser_id = ANY(:people)",
            "DELETE FROM venues WHERE id = ANY(:venues) OR created_by = ANY(:people)",
            "DELETE FROM device_tokens WHERE user_id = ANY(:people)",
            "DELETE FROM audit_logs WHERE actor_id = ANY(:people)",
            "DELETE FROM rsvp_request_receipts WHERE user_id = ANY(:people)",
            "DELETE FROM users WHERE id = ANY(:people)",
        ):
            with get_engine().begin() as conn:
                bound = {name: ids for name, ids in own.items() if f":{name}" in statement}
                conn.execute(text(statement), bound)


@pytest.fixture
def scene(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[Scene]:
    secret = token_urlsafe(48)
    monkeypatch.setenv("JWT_SECRET", secret)
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    monkeypatch.setenv("MEDIA_ROOT", str(tmp_path))
    get_settings.cache_clear()
    assert get_signing_key() == secret
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            state = Scene(client, secret)
            state.clear()
            try:
                yield state
            finally:
                state.clear()
    finally:
        get_settings.cache_clear()


# --- The request ---------------------------------------------------------------------------


def test_deleting_needs_the_password_and_shares_its_attempts_with_a_password_change(
    scene: Scene,
) -> None:
    person = scene.person()
    host = scene.person()
    scene.activity(host)
    change = {"current_password": "wrong", "new_password": "another long password"}
    login = scene.client.post(
        f"{API}/auth/login", json={"username": f"u{person.hex[:12]}", "password": PASSWORD}
    ).json()
    bound = {"Authorization": f"Bearer {login['access_token']}"}

    for _ in range(3):
        assert _error(scene.delete(person, "wrong")) == (422, "WRONG_PASSWORD")
    for _ in range(2):
        response = scene.client.post(f"{API}/auth/change-password", headers=bound, json=change)
        assert _error(response) == (422, "WRONG_PASSWORD")
    # Past the limit even the right password waits, for both.
    assert _error(scene.delete(person)) == (429, "RATE_LIMITED")
    response = scene.client.post(f"{API}/auth/change-password", headers=bound, json=change)
    assert _error(response) == (429, "RATE_LIMITED")
    assert scene.client.get(ME, headers=bound).status_code == 200
    assert scene.cleanup_events(person) == []

    # The right password starts a new count: a host may try again after every activity.
    for _ in range(4):
        assert _error(scene.delete(host, "wrong")) == (422, "WRONG_PASSWORD")
    for _ in range(3):
        assert _error(scene.delete(host)) == (409, "HOSTING_NOT_ENDED")


@pytest.mark.parametrize("body", [None, {}, {"password": ""}, {"password": PASSWORD, "x": 1}])
def test_a_request_without_a_valid_body_deletes_nothing(scene: Scene, body: object) -> None:
    person = scene.person()
    assert _error(scene.call("DELETE", "/users/me", person, body)) == (422, "VALIDATION_FAILED")
    assert scene.call("GET", "/users/me", person).status_code == 200


def test_the_browser_loses_its_cookies_and_a_second_click_is_not_an_error_page(
    scene: Scene,
) -> None:
    person = scene.person()
    client = scene.client
    browser = {CLIENT_HEADER: "web", "Origin": ORIGIN}
    assert client.get(f"{API}/auth/csrf", headers=browser).status_code == 204
    browser[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    credentials = {"username": f"u{person.hex[:12]}", "password": PASSWORD}
    assert client.post(f"{API}/auth/login", headers=browser, json=credentials).status_code == 204
    body = {"password": PASSWORD}

    forged = client.request("DELETE", ME, headers={"Origin": ORIGIN}, json=body)
    assert _error(forged) == (403, "PERMISSION_DENIED")
    browser[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    kept = dict(client.cookies)
    done = client.request("DELETE", ME, headers=browser, json=body)
    assert (done.status_code, done.headers["cache-control"]) == (204, "no-store")
    assert not {ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE} & set(client.cookies)

    # The second click still has the cookies of the first.
    client.cookies.update(kept)
    again = client.request("DELETE", ME, headers=browser, json=body)
    assert _error(again) == (401, "AUTH_REQUIRED")
    assert scene.cleanup_events(person) == ["pending"]


def test_two_deletions_at_once_delete_one_account_once(scene: Scene) -> None:
    person = scene.person()
    with ThreadPoolExecutor(2) as pool:
        answers = list(pool.map(lambda _: scene.delete(person).status_code, range(2)))
    assert sorted(answers) == [204, 401]
    assert scene.cleanup_events(person) == ["pending"]


def test_a_password_changed_after_the_check_stops_the_deletion(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    person = scene.person()
    checked = auth.verified_password_hash

    def then_changed(session: Session, user_id: UUID, password: SecretStr) -> str:
        found = checked(session, user_id, password)
        scene.sql("UPDATE users SET password_hash = 'other' WHERE id = :id", id=person)
        return found

    monkeypatch.setattr(auth, "verified_password_hash", then_changed)
    assert _error(scene.delete(person)) == (422, "WRONG_PASSWORD")
    assert scene.value("SELECT account_status FROM users WHERE id = :id", id=person) == "active"


def test_only_hosting_that_has_not_ended_stops_the_deletion(scene: Scene) -> None:
    host = scene.person()
    later = scene.activity(host, starts=3 * DAY, title="Later")
    running = scene.activity(host, starts=-HOUR, title="Running")
    scene.activity(host, starts=-DAY, title="Ended")
    scene.activity(host, starts=-DAY, status="completed", title="Completed")
    scene.activity(host, status="cancelled", title="Cancelled")
    draft = scene.activity(host, status="draft", title="Draft")
    other = scene.person()
    scene.book(scene.activity(other), host)

    refused = scene.delete(host)
    assert _error(refused) == (409, "HOSTING_NOT_ENDED")
    listed = refused.json()["activities"]
    assert [(row["id"], row["title"]) for row in listed] == [
        (str(running), "Running"),
        (str(later), "Later"),
    ]
    assert set(listed[0]) == {"id", "public_slug", "title", "starts_at", "ends_at"}
    assert scene.call("GET", "/users/me", host).status_code == 200
    assert scene.cleanup_events(host) == []

    for activity_id in (later, running):
        scene.sql("UPDATE activities SET status = 'cancelled' WHERE id = :id", id=activity_id)
    scene.deleted(host)
    scene.clean(host)
    # Nobody else ever saw the draft; the others are history.
    assert scene.sql("SELECT 1 FROM activities WHERE id = :id", id=draft) == []
    assert scene.value("SELECT count(*) FROM activities WHERE organiser_id = :id", id=host) == 5


def test_the_tombstone_keeps_nothing_personal_and_its_names_stay_reserved(scene: Scene) -> None:
    person, viewer = scene.person(), scene.person()
    name, email = f"u{person.hex[:12]}", f"{person.hex}@example.test"
    former = f"f{person.hex[:12]}"
    scene.sql(
        "UPDATE users SET username_changed_at = now(), home_point = 'SRID=4326;POINT(101 3)',"
        " home_area_id = r.id, profile_location_id = r.id FROM regions r"
        " WHERE r.code = 'my-sgr-petaling-jaya' AND users.id = :id",
        id=person,
    )
    scene.sql("INSERT INTO username_history VALUES (:old, :id, now())", old=former, id=person)
    for known in (name, former):
        assert scene.call("GET", f"/users/{known}", viewer).status_code == 200

    scene.deleted(person)

    [row] = scene.sql("SELECT to_jsonb(u) AS account FROM users u WHERE id = :id", id=person)
    left = {key for key, value in row.account.items() if value is not None}
    assert left == {
        "id",
        "account_status",
        "legacy_access_revoked",
        "created_at",
        "updated_at",
        "deleted_at",
    }
    for known in (name, former):
        assert _error(scene.call("GET", f"/users/{known}", viewer)) == (404, "PROFILE_NOT_FOUND")
        taken = scene.call("PUT", "/users/me/username", viewer, {"username": known})
        assert _error(taken) == (409, "USERNAME_TAKEN")

    # The same address opens a new account that has nothing to do with the old one.
    credentials = {"email": email, "password": "a different password"}
    registered = scene.client.post(
        f"{API}/auth/register", json={**credentials, "display_name": "New"}
    )
    assert registered.status_code == 202
    signed_in = scene.client.post(f"{API}/auth/login", json=credentials)
    assert signed_in.status_code == 200
    created = scene.value("SELECT id FROM users WHERE email = :email", email=email)
    scene.people.append(created)
    assert created != person
    old = scene.client.post(f"{API}/auth/login", json={"email": email, "password": PASSWORD})
    assert _error(old) == (401, "AUTH_REQUIRED")


# --- Races with the deletion (L1) ------------------------------------------------------------


def _waiting(count: int) -> None:
    """Wait until this many sessions of the test database wait for a row."""
    query = (
        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()"
        " AND wait_event_type = 'Lock'"
    )
    deadline = monotonic() + 10
    with get_engine().connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        while conn.execute(text(query)).scalar_one() < count:
            assert monotonic() < deadline, "nobody waits for the lock"
            sleep(0.02)


WRITES = ("create", "venue", "publish", "join", "accept")


def _write(scene: Scene, kind: str, person: UUID) -> Callable[[], Response]:
    """One of the writes a deletion must not miss, ready to be sent."""
    if kind == "create":
        starts = datetime.now(UTC) + DAY
        category = scene.value("SELECT id FROM categories WHERE code = 'social-meetups'")
        body = {
            "title": "Late idea",
            "description": "",
            "category_id": str(category),
            "venue_id": str(scene.venue(person)),
            "starts_at": starts.isoformat(),
            "ends_at": (starts + HOUR).isoformat(),
            "min_players": 2,
            "max_players": 4,
            "waitlist_capacity": 0,
            "fee_minor_units": 0,
            "currency": "MYR",
            "level": "all_levels",
        }
        return lambda: scene.call("POST", "/activities", person, body, key=uuid4().hex)
    if kind == "venue":
        area = scene.value("SELECT id FROM regions WHERE code = 'my-sgr-petaling-jaya'")
        place = {"name": "Late hall", "address": ADDRESS, "area_id": str(area)}
        return lambda: scene.call("POST", "/venues", person, place)
    if kind == "publish":
        draft = scene.activity(person, status="draft")
        return lambda: scene.call("POST", f"/activities/{draft}/publish", person, {"version": 1})
    activity_id = scene.activity(scene.person())
    if kind == "join":
        path = f"/activities/{activity_id}/rsvps"
    else:
        path = f"/rsvps/{scene.book(activity_id, person, 'offered')}/accept"
    return lambda: scene.call("POST", path, person, {"version": 1}, key=uuid4().hex)


@pytest.mark.parametrize("kind", WRITES)
def test_a_write_that_waits_for_the_deletion_is_refused(scene: Scene, kind: str) -> None:
    """The request was let in before the deletion committed, so only the account lock stops it."""
    person = scene.person()
    write = _write(scene, kind, person)
    before = scene.value("SELECT count(*) FROM activities WHERE organiser_id = :id", id=person)
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            assert users.lock_account(session, person)
            users.erase_account(session, person, datetime.now(UTC))
            answer: Future[Response] = pool.submit(write)
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (401, "AUTH_REQUIRED")
    published = scene.value(
        "SELECT count(*) FROM activities WHERE organiser_id = :id AND status = 'published'",
        id=person,
    )
    seats = scene.value(
        "SELECT count(*) FROM rsvps WHERE user_id = :id AND status = 'confirmed'", id=person
    )
    after = scene.value("SELECT count(*) FROM activities WHERE organiser_id = :id", id=person)
    assert (published, seats, after) == (0, 0, before)
    assert scene.sql("SELECT 1 FROM venues WHERE name = 'Late hall'") == []


def test_nobody_takes_the_username_while_its_owner_is_being_deleted(scene: Scene) -> None:
    person, other = scene.person(), scene.person()
    body = {"username": f"u{person.hex[:12]}"}
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            assert users.lock_account(session, person)
            users.erase_account(session, person, datetime.now(UTC))
            answer: Future[Response] = pool.submit(
                scene.call, "PUT", "/users/me/username", other, body
            )
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (409, "USERNAME_TAKEN")


def test_a_deletion_waits_for_the_publish_that_came_first_and_then_refuses(scene: Scene) -> None:
    host = scene.person()
    draft = scene.activity(host, status="draft")
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            activity = activities._lock_current(
                session, host, draft, 1, app.state.activity_rsvp_hooks
            )
            activity.status = "published"
            session.flush()
            answer: Future[Response] = pool.submit(scene.delete, host)
            _waiting(1)
        refused = answer.result(timeout=20)
    assert _error(refused) == (409, "HOSTING_NOT_ENDED")
    assert [row["id"] for row in refused.json()["activities"]] == [str(draft)]


def test_accepting_an_offer_and_telling_the_same_person_something_do_not_wait_for_each_other(
    scene: Scene,
) -> None:
    """The owner's deadlock: the guest's account held before an activity, the host's notice to the
    same guest after it. Both take only a shared hold on the account, so neither waits."""
    host, guest = scene.person(), scene.person()
    activity_id = scene.activity(host)
    seat = scene.book(activity_id, guest, "offered")
    with Session(get_engine()) as accepting, Session(get_engine()) as telling:
        with accepting.begin(), telling.begin():
            rsvp._active(accepting, guest)
            telling.execute(text("SET LOCAL lock_timeout = '2s'"))
            activities.lock_for_rsvp(telling, activity_id)
            assert users.hold_active_account(telling, guest)
            notifications._enqueue_for_user(
                telling, guest, activity_id, seat, uuid4(), "rsvp_removed", "same-person"
            )
    assert scene.value("SELECT count(*) FROM notifications WHERE user_id = :id", id=guest) == 1


# --- Places --------------------------------------------------------------------------------


def test_places_before_the_start_are_given_up_and_the_rest_is_history(scene: Scene) -> None:
    person, host, next_up = scene.person(), scene.person(), scene.person()
    full = scene.activity(host, places=1)
    confirmed = scene.book(full, person)
    waiting = scene.book(full, next_up, "waitlisted")
    offer = scene.book(scene.activity(host, starts=2 * DAY), person, "offered")
    queued = scene.book(scene.activity(host, starts=3 * DAY), person, "waitlisted")
    running = scene.book(scene.activity(host, starts=-HOUR), person)
    attended = scene.book(scene.activity(host, starts=-2 * DAY, status="completed"), person)
    scene.sql(
        "INSERT INTO attendance_labels (id, rsvp_id, label, label_version, source, created_at)"
        " VALUES (gen_random_uuid(), :rsvp, 'attended', 1, 'organiser', now())",
        rsvp=attended,
    )

    scene.deleted(person)
    # The request itself locks no activity: the job gives up the places.
    assert scene.status(confirmed) == "confirmed"
    scene.clean(person)
    history = scene.sql(
        "SELECT rsvp_id, to_status, reason, actor_id FROM rsvp_status_history ORDER BY created_at"
    )
    scene.clean(person)

    assert [scene.status(row) for row in (confirmed, offer, queued)] == ["cancelled"] * 3
    assert [scene.status(row) for row in (running, attended)] == ["confirmed"] * 2
    assert scene.status(waiting) == "offered"
    label = "SELECT label FROM attendance_labels WHERE rsvp_id = :id"
    assert scene.value(label, id=attended) == "attended"
    left = [row for row in history if row.to_status == "cancelled"]
    assert {row.rsvp_id for row in left} == {confirmed, offer, queued}
    assert {(row.reason, row.actor_id) for row in left} == {("cancel", person)}
    # The second run left nothing again.
    assert len(history) == scene.value("SELECT count(*) FROM rsvp_status_history")

    # The next person is told about the offer; nobody writes to the deleted one.
    dispatch.drain_outbox()
    kinds = scene.sql("SELECT user_id, kind FROM notifications")
    assert {(row.user_id, row.kind) for row in kinds} == {(next_up, "rsvp_offer")}


def test_giving_up_the_places_wakes_the_dispatcher_once_and_only_if_there_were_any(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    person, host, next_up = scene.person(), scene.person(), scene.person()
    full = scene.activity(host, places=1)
    scene.book(full, person)
    scene.book(full, next_up, "waitlisted")
    scene.book(scene.activity(host, starts=2 * DAY), person)
    scene.deleted(person)
    woken: list[list[str]] = []

    def observe(_request_id: str) -> None:
        # Another connection reads it, so the places are given up and committed by now.
        rows = scene.sql(
            "SELECT payload->>'status' AS status FROM outbox_events"
            " WHERE event_type = 'rsvp.updated'"
        )
        woken.append(sorted(row.status for row in rows))

    monkeypatch.setattr(rsvp, "kick_activity_events", observe)
    scene.clean(person, person)
    assert woken == [["cancelled", "cancelled", "offered"]]


def test_an_activity_that_starts_while_the_cleanup_runs_keeps_the_place(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    person, host = scene.person(), scene.person()
    activity_id = scene.activity(host, places=1)
    seat = scene.book(activity_id, person)
    waiting = scene.book(activity_id, scene.person(), "waitlisted")
    scene.deleted(person)
    listed = rsvp_repository.upcoming_activity_ids

    def then_started(session: Session, user_id: UUID, now: datetime) -> list[UUID]:
        found = listed(session, user_id, now)
        assert found == [activity_id]
        scene.sql(
            "UPDATE activities SET time_range = tstzrange(now() - interval '1 second',"
            " now() + interval '1 hour') WHERE id = :id",
            id=activity_id,
        )
        return found

    monkeypatch.setattr(rsvp_repository, "upcoming_activity_ids", then_started)
    scene.clean(person)
    assert (scene.status(seat), scene.status(waiting)) == ("confirmed", "waitlisted")


@pytest.mark.parametrize("freed_by", ["leave", "expiry", "more_places"])
def test_a_deleted_account_still_on_the_waitlist_is_never_offered_the_place(
    scene: Scene, freed_by: str
) -> None:
    host, member = scene.person(), scene.person()
    gone, next_up = scene.person("Gone"), scene.person("Next")
    activity_id = scene.activity(host, places=1)
    seat = scene.book(activity_id, member, "offered" if freed_by == "expiry" else "confirmed")
    first = scene.book(activity_id, gone, "waitlisted")
    second = scene.book(activity_id, next_up, "waitlisted")
    scene.deleted(gone)  # and the cleanup has not run

    if freed_by == "leave":
        path = f"/rsvps/{seat}/cancel"
        assert scene.call("POST", path, member, {"version": 1}).status_code == 200
    elif freed_by == "expiry":
        scene.sql(
            "UPDATE rsvps SET offer_expires_at = now() - interval '1 minute' WHERE id = :id",
            id=seat,
        )
        with Session(get_engine()) as session:
            rsvp.expire(session, activity_id, seat, 1, "expiry-fixture")
    else:
        body = {"version": 1, "max_players": 2}
        answer = scene.call("PATCH", f"/activities/{activity_id}", host, body)
        assert answer.status_code == 200, answer.json()
    assert (scene.status(first), scene.status(second)) == ("waitlisted", "offered")

    scene.clean(gone)
    assert (scene.status(first), scene.status(second)) == ("cancelled", "offered")


# --- Votes and gear --------------------------------------------------------------------------


def test_votes_go_from_open_polls_and_stay_in_ended_ones(scene: Scene) -> None:
    person, host, friend = scene.person(), scene.person(), scene.person()
    upcoming, running = scene.activity(host), scene.activity(host, starts=-HOUR)
    over = scene.activity(host, starts=-8 * DAY)  # The chat takes no more votes.
    cancelled = scene.activity(host, status="cancelled")
    for activity_id in (upcoming, running, over):
        scene.book(activity_id, person)
        scene.book(activity_id, friend)
    open_polls = [scene.poll(upcoming, host), scene.poll(running, host, closes=HOUR)]
    ended = [scene.poll(running, host, closes=-HOUR), scene.poll(over, host)]
    ended.append(scene.poll(cancelled, host))
    for poll in (*open_polls, *ended):
        scene.vote(poll, person, friend)

    scene.deleted(person)
    scene.clean(person)
    scene.clean(person)

    assert [scene.voters(poll) for poll in open_polls] == [{friend}] * 2
    assert [scene.voters(poll) for poll in ended] == [{person, friend}] * 3
    events = scene.sql(
        "SELECT aggregate_id, payload FROM outbox_events WHERE event_type = 'chat.poll_updated'"
    )
    # Announced once each, with counts only.
    assert {(row.aggregate_id, row.payload["revision"]) for row in events} == {
        (poll, 1) for poll in open_polls
    }
    assert {row.payload["voters"] for row in events} == {1}
    assert str(person) not in str([row.payload for row in events])
    # Members read the same results.
    page = scene.call("GET", f"/activities/{running}/messages", friend).json()["items"]
    assert {row["poll"]["voters"] for row in page if row["poll"]["closed"]} == {2}


def test_the_hosts_own_vote_goes_too(scene: Scene) -> None:
    """The host may vote without a seat, and no leave ever removed that vote."""
    host, member = scene.person(), scene.person()
    ended = scene.activity(host, starts=-DAY)  # Polls stay open for seven days after the end.
    scene.book(ended, member)
    poll = scene.poll(ended, member)
    scene.vote(poll, host, member)
    scene.deleted(host)
    scene.clean(host)
    assert scene.voters(poll) == {member}


# --- Venues ----------------------------------------------------------------------------------


def _venue(scene: Scene, venue_id: UUID) -> tuple[str | None, bool, bool]:
    """(address, whether it has a point, whether it can still be chosen)"""
    [row] = scene.sql(
        "SELECT address, location IS NOT NULL AS point, superseded_at IS NULL AS usable"
        " FROM venues WHERE id = :id",
        id=venue_id,
    )
    return row.address, row.point, row.usable


def test_an_address_waits_for_other_peoples_open_activities_and_the_rest_go_at_once(
    scene: Scene,
) -> None:
    person, other, guest = scene.person(), scene.person(), scene.person()
    unused, past, shared, planned = (scene.venue(person) for _ in range(4))
    ended = scene.activity(person, starts=-DAY, venue=past)
    scene.book(ended, guest)
    upcoming = scene.activity(other, venue=shared)
    scene.book(upcoming, guest)
    scene.activity(other, venue=shared, starts=-2 * DAY)
    draft = scene.activity(other, venue=planned, status="draft")
    theirs = scene.venue(other)
    assert scene.view(ended, guest)["venue"]["address"] == ADDRESS

    scene.deleted(person)
    scene.clean(person)
    assert _venue(scene, unused) == _venue(scene, past) == (None, False, False)
    # Members still have to find the place, but nobody can choose it for a new activity.
    assert _venue(scene, shared) == _venue(scene, planned) == (ADDRESS, True, False)
    assert _venue(scene, theirs) == (ADDRESS, True, True)
    assert scene.view(upcoming, guest)["venue"]["address"] == ADDRESS
    offered = scene.call("GET", "/venues", other).json()
    assert {row["id"] for row in offered} >= {str(theirs)}
    assert not {str(shared), str(planned)} & {row["id"] for row in offered}

    # What waits does not hold the cleanup open.
    scene.settle(person)
    scene.clean(person)
    assert scene.finished(person)
    assert _venue(scene, shared)[0] == ADDRESS

    dispatch.purge_infrastructure()
    assert _venue(scene, shared) == _venue(scene, planned) == (ADDRESS, True, False)
    for activity_id in (upcoming, draft):
        scene.sql(
            "UPDATE activities SET time_range = tstzrange(now() - interval '3 hours',"
            " now() - interval '1 hour') WHERE id = :id",
            id=activity_id,
        )
    dispatch.purge_infrastructure()
    assert _venue(scene, shared) == _venue(scene, planned) == (None, False, False)
    assert _venue(scene, theirs) == (ADDRESS, True, True)


def test_a_past_activity_without_its_address_shows_members_what_a_visitor_sees(
    scene: Scene,
) -> None:
    host, guest, visitor = scene.person(), scene.person(), scene.person()
    past = scene.activity(host, starts=-DAY, venue=scene.venue(host))
    scene.book(past, guest)
    scene.sql("UPDATE activities SET meeting_point = 'Gate B' WHERE id = :id", id=past)
    member_before, outside = scene.view(past, guest), scene.view(past, visitor)["venue"]
    assert (member_before["venue"]["address"], member_before["meeting_point"]) == (
        ADDRESS,
        "Gate B",
    )

    scene.deleted(host)
    scene.clean(host)

    after = scene.view(past, guest)
    assert after["venue"] == outside
    assert (after["venue"]["address"], after["venue"]["maps_url"]) == (None, None)
    assert after["venue"]["location_precision"] == "area"
    assert after["meeting_point"] is None
    assert after["venue"]["name"] == member_before["venue"]["name"]


def test_a_cleared_venue_cannot_be_published_or_moved_to_a_new_time(scene: Scene) -> None:
    gone, host = scene.person(), scene.person()
    cleared = scene.venue(gone)
    draft = scene.activity(host, status="draft", starts=-DAY, venue=cleared)
    published = scene.activity(host, starts=-DAY, venue=cleared)
    scene.deleted(gone)
    scene.clean(gone)
    assert _venue(scene, cleared)[0] is None
    starts = datetime.now(UTC) + 2 * DAY
    times = {"starts_at": starts.isoformat(), "ends_at": (starts + HOUR).isoformat()}

    for activity_id in (draft, published):
        path = f"/activities/{activity_id}"
        refused = scene.call("PATCH", path, host, {"version": 1, **times})
        assert _error(refused) == (422, "VALIDATION_FAILED")
        # Any other edit still works.
        renamed = scene.call("PATCH", path, host, {"version": 1, "title": "Same place"})
        assert renamed.status_code == 200, renamed.json()
    scene.sql(
        "UPDATE activities SET time_range = tstzrange(:starts, :ends) WHERE id = :id",
        starts=starts,
        ends=starts + HOUR,
        id=draft,
    )
    version = scene.view(draft, host)["version"]
    refused = scene.call("POST", f"/activities/{draft}/publish", host, {"version": version})
    assert _error(refused) == (422, "VALIDATION_FAILED")
    # With a venue that has an address it goes on.
    body = {"version": version, "venue_id": str(scene.venue(host))}
    moved = scene.call("PATCH", f"/activities/{draft}", host, body)
    assert moved.status_code == 200, moved.json()
    done = scene.call("POST", f"/activities/{draft}/publish", host, {"version": version + 1})
    assert done.status_code == 200, done.json()


def _over_and_retired(scene: Scene) -> tuple[UUID, UUID, UUID, dict[str, object]]:
    """The venue of a deleted account that a draft with a past time names. Its address waited for
    an activity that is over now, so it is due to be cleared. Also the draft, its host, and a move
    of the draft to the future."""
    gone, host = scene.person(), scene.person()
    place = scene.venue(gone)
    draft = scene.activity(host, status="draft", starts=-DAY, venue=place)
    scene.deleted(gone)
    scene.sql("UPDATE venues SET superseded_at = now() WHERE id = :id", id=place)
    starts = datetime.now(UTC) + 2 * DAY
    times = {"starts_at": starts.isoformat(), "ends_at": (starts + HOUR).isoformat()}
    return place, draft, host, {"version": 1, **times}


def test_a_move_waits_for_an_address_that_is_being_cleared_and_is_refused(scene: Scene) -> None:
    place, draft, host, move = _over_and_retired(scene)
    before = scene.view(draft, host)["starts_at"]
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            creators = users.deleted_account_ids()
            assert activities_repository.clear_addresses(session, creators, datetime.now(UTC)) == 1
            answer = pool.submit(scene.call, "PATCH", f"/activities/{draft}", host, move)
            _waiting(1)
        assert _error(answer.result(timeout=20)) == (422, "VALIDATION_FAILED")
    assert _venue(scene, place)[0] is None
    assert scene.view(draft, host)["starts_at"] == before


def test_the_address_is_read_again_when_the_session_already_knows_the_venue(scene: Scene) -> None:
    place, *_ = _over_and_retired(scene)
    with Session(get_engine()) as session, session.begin():
        known = session.get_one(Venue, place)
        assert known.address == ADDRESS
        with Session(get_engine()) as other:
            assert activities.clear_retired_addresses(other, datetime.now(UTC)) == 1
        with pytest.raises(InvalidActivity):
            activities._addressed_venue(session, place)


def test_an_address_stays_for_a_move_that_commits_while_the_cleanup_waits(
    scene: Scene, monkeypatch: pytest.MonkeyPatch
) -> None:
    place, draft, host, move = _over_and_retired(scene)
    view = activities._view_by_id
    written, commit = Event(), Event()

    def stops_before_the_commit(*args: Any) -> ActivityView:
        answer = view(*args)
        written.set()
        assert commit.wait(20)
        return answer

    def clear() -> int:
        with Session(get_engine()) as session:
            return activities.clear_retired_addresses(session, datetime.now(UTC))

    monkeypatch.setattr(activities, "_view_by_id", stops_before_the_commit)
    with ThreadPoolExecutor(2) as pool:
        answer = pool.submit(scene.call, "PATCH", f"/activities/{draft}", host, move)
        try:
            assert written.wait(20)
            cleared = pool.submit(clear)
            _waiting(1)
        finally:
            commit.set()
        assert answer.result(timeout=20).status_code == 200
        assert cleared.result(timeout=20) == 0
    assert _venue(scene, place)[0] == ADDRESS


# --- What other people see ---------------------------------------------------------------------


def test_other_people_see_deleted_user(scene: Scene) -> None:
    host, guest = scene.person("Hidden Host", visibility="private"), scene.person("Guest")
    member = scene.person("Member")
    past = scene.activity(host, starts=-3 * HOUR, venue=scene.venue(host))
    scene.sql(
        "UPDATE activities SET payment_note = 'DuitNow 0123', meeting_point = 'Gate B',"
        " create_key = 'k', create_fingerprint = repeat('a', 64) WHERE id = :id",
        id=past,
    )
    for person in (guest, member):
        scene.book(past, person)
    own = scene.activity(member, starts=-6 * HOUR)
    scene.sql("DELETE FROM rsvps WHERE activity_id = :id AND user_id = :user", id=past, user=member)
    scene.book(own, guest)
    for activity_id, author in ((past, host), (own, guest)):
        scene.sql(
            "INSERT INTO chat_messages (id, activity_id, user_id, kind, client_message_id, body,"
            " created_at) VALUES (:id, :activity, :author, 'text', :id, 'See you', now())",
            id=uuid4(),
            activity=activity_id,
            author=author,
        )
    before = scene.view(past, guest)
    assert (before["organiser_name"], before["organiser_deleted"]) == ("Hidden Host", False)
    roster = scene.call("GET", f"/activities/{own}/rsvps", member).json()["items"]
    assert [(row["display_name"], row["is_deleted"]) for row in roster] == [("Guest", False)]

    scene.deleted(host)
    scene.clean(host)
    after = scene.view(past, guest)
    assert (after["organiser_name"], after["organiser_deleted"], after["organiser_hidden"]) == (
        "Deleted user",
        True,
        False,
    )
    # The page of the past activity stays: only the host's private notes go, and no version moves.
    kept = ("title", "description", "starts_at", "status", "version", "confirmed_count")
    assert {key: after[key] for key in kept} == {key: before[key] for key in kept}
    assert (after["payment_note"], after["meeting_point"]) == (None, None)
    keys = "SELECT create_key IS NULL AND create_fingerprint IS NULL FROM activities WHERE id = :id"
    assert scene.value(keys, id=past)
    messages = scene.call("GET", f"/activities/{past}/messages", guest).json()["items"]
    assert [(row["body"], row["sender_name"]) for row in messages] == [("See you", None)]

    scene.deleted(guest)
    scene.clean(guest)
    roster = scene.call("GET", f"/activities/{own}/rsvps", member).json()["items"]
    assert [(row["display_name"], row["is_deleted"]) for row in roster] == [("Deleted user", True)]
    listed = scene.call("GET", f"/activities/{own}/attendance", member).json()
    assert [(row["display_name"], row["is_deleted"]) for row in listed["items"]] == [
        ("Deleted user", True)
    ]
    # The host can still say that this person came.
    verified = scene.call(
        "PUT",
        f"/activities/{own}/attendance",
        member,
        {
            "action": "verify",
            "activity_version": 1,
            "rsvp_id": listed["items"][0]["rsvp_id"],
            "label_version": 0,
            "label": "attended",
        },
    )
    assert verified.status_code == 200, verified.json()


# --- Links the person shared --------------------------------------------------------------------


def test_clicks_on_shared_links_keep_their_number_and_lose_the_person(scene: Scene) -> None:
    person, other = scene.person(), scene.person()
    first, second = scene.activity(other), scene.activity(other)
    scene.shared(first, person, 3)  # Added to the count of the same link and day.
    scene.shared(first, NOBODY, 4)
    scene.shared(first, other, 5)
    scene.shared(first, person, 2, day="2026-12-02")  # Another day and another link: a new row.
    scene.shared(second, person, 6)
    scene.shared(second, NOBODY, 1, day="2026-12-02")
    expected = (
        {
            ("2026-12-01", NOBODY): 7,
            ("2026-12-01", other): 5,
            ("2026-12-02", NOBODY): 2,
        },
        {("2026-12-01", NOBODY): 6, ("2026-12-02", NOBODY): 1},
    )
    scene.deleted(person)
    for _ in range(2):
        scene.clean(person)
        assert (scene.clicks(first), scene.clicks(second)) == expected

    # A click that was let in before the deletion is written after the first run.
    scene.shared(first, person, 1)
    scene.clean(person)
    expected[0][("2026-12-01", NOBODY)] = 8
    assert (scene.clicks(first), scene.clicks(second)) == expected


def test_a_click_during_the_cleanup_is_counted_once(scene: Scene) -> None:
    person = scene.person()
    activity_id = scene.activity(scene.person())
    scene.shared(activity_id, person, 3)
    scene.deleted(person)
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            day = date(2026, 12, 1)
            share_repository.increment_activity_click(session, activity_id, person, day)
            cleaned = pool.submit(scene.clean, person)
            _waiting(1)
        cleaned.result(timeout=20)
    assert scene.clicks(activity_id) == {("2026-12-01", NOBODY): 4}


# --- The whole cleanup -------------------------------------------------------------------------

# Every column with a foreign key to an account. A new one has to be put on one of these lists.
GONE = {
    "activity_invite_redemptions.user_id",
    "chat_user_state.user_id",
    "device_tokens.user_id",
    "email_tokens.user_id",
    "gear_checks.user_id",
    "gear_claims.user_id",
    "media_files.owner_id",
    "notifications.user_id",
    "recommendation_requests.user_id",
    "refresh_tokens.user_id",
    "rsvp_request_receipts.user_id",
    "skill_ratings.user_id",
    "user_category_prefs.user_id",
    "user_interests.user_id",
    "user_settings.user_id",
}
KEPT = {
    "activities.organiser_id",
    "activity_invites.created_by",
    "attendance_events.actor_id",
    "attendance_labels.verified_by",
    "audit_logs.actor_id",  # empty for a server command, which has no account behind it
    "chat_messages.user_id",
    "chat_poll_votes.user_id",  # in a poll that has ended
    "consent_records.user_id",  # withdrawn
    "gear_items.created_by",
    "rsvp_status_history.actor_id",
    "rsvps.user_id",
    "team_members.user_id",  # shown as "Deleted user" once the activity has started
    "username_history.user_id",
    "venues.created_by",  # without the address
}


def _references(scene: Scene, user_id: UUID) -> dict[str, int]:
    columns = scene.sql(
        "SELECT c.conrelid::regclass::text AS tab, a.attname AS col FROM pg_constraint c"
        " JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]"
        " WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass"
    )
    return {
        f"{tab}.{col}": scene.value(f"SELECT count(*) FROM {tab} WHERE {col} = :id", id=user_id)
        for tab, col in columns
    }


def _full_life(scene: Scene, media_root: Path) -> tuple[UUID, list[Path]]:
    """A person with a row in every table that points at an account, and two photos."""
    person, other = scene.person(), scene.person()
    login = scene.client.post(
        f"{API}/auth/login", json={"username": f"u{person.hex[:12]}", "password": PASSWORD}
    )
    assert login.status_code == 200
    hosted = scene.activity(person, starts=-DAY, venue=scene.venue(person))
    seat = scene.book(hosted, other)
    upcoming = scene.activity(other)
    joined = scene.book(upcoming, person)
    poll = scene.poll(hosted, person, closes=-HOUR)
    scene.vote(poll, person)
    files = []
    for kind, width, height in (("avatar", 400, 400), ("banner", 1500, 500)):
        file_id = uuid4()
        path = media_root / kind / f"{file_id}.webp"
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(b"photo")
        files.append(path)
        scene.sql(
            "INSERT INTO media_files (id, owner_id, kind, path, width, height, bytes)"
            " VALUES (:id, :user, :kind, :path, :width, :height, 5)",
            id=file_id,
            user=person,
            kind=kind,
            path=f"{kind}/{file_id}.webp",
            width=width,
            height=height,
        )
        scene.sql(
            f"UPDATE users SET {kind}_media_id = :file WHERE id = :id", file=file_id, id=person
        )
    ids = {
        "user": person,
        "hosted": hosted,
        "upcoming": upcoming,
        "seat": seat,
        "joined": joined,
        "invite": uuid4(),
        "own_invite": uuid4(),
        "item": uuid4(),
        "device": uuid4(),
        "request": uuid4(),
        "impression": uuid4(),
        "unique": uuid4().hex,
    }
    for statement in (
        "INSERT INTO user_settings (user_id, extra_reminder_offsets) VALUES (:user, '{60}')",
        "INSERT INTO user_interests (user_id, category_id) SELECT :user, id FROM categories"
        " WHERE code = 'social-meetups'",
        "INSERT INTO user_category_prefs (user_id, category_id, position) SELECT :user, id, 1"
        " FROM categories WHERE code = 'social-meetups'",
        "INSERT INTO username_history (old_username, user_id) VALUES (left('o' || :unique, 20),"
        " :user)",
        "INSERT INTO email_tokens (id, user_id, purpose, token_hash, expires_at)"
        " VALUES (gen_random_uuid(), :user, 'verify_email', repeat(left(:unique, 32), 2),"
        " now() + interval '1 day')",
        "INSERT INTO consent_records (id, user_id, consent_type, consent_version)"
        " VALUES (gen_random_uuid(), :user, 'research', 'v1')",
        "INSERT INTO device_tokens (id, user_id, expo_token, push_capable, last_seen_at)"
        " VALUES (:device, :user, 'ExpoPushToken[' || :unique || ']', true, now())",
        "INSERT INTO notifications (id, user_id, activity_id, rsvp_id, rsvp_version, device_id,"
        " device_generation, kind, channel, idempotency_key) VALUES (gen_random_uuid(), :user,"
        " :upcoming, :joined, 1, :device, 1, 'rsvp_confirmed', 'push', :unique)",
        "INSERT INTO notifications (id, user_id, activity_id, kind, channel, status,"
        " idempotency_key, research_snapshot_at) VALUES (gen_random_uuid(), :user, :hosted,"
        " 'rsvp_removed', 'email', 'provider_accepted', 's' || :unique, now())",
        "INSERT INTO rsvp_reminders VALUES (:joined, 60)",
        "INSERT INTO rsvp_request_receipts (user_id, operation, key, target_id, target_version)"
        " VALUES (:user, 'join', :unique, :upcoming, 1)",
        "INSERT INTO recommendation_requests (id, request_id, user_id, ranker_version,"
        " config_hash, feature_schema, candidate_count, context, generated_at) VALUES"
        " (:request, 'r', :user, 'v', repeat('a', 64), 'f', 1, '{}', now())",
        "INSERT INTO recommendation_candidates (recommendation_request_id, activity_id, rank,"
        " score, features) VALUES (:request, :upcoming, 1, 0.5, '{}')",
        "INSERT INTO recommendation_impressions (id, recommendation_request_id, activity_id,"
        " position, relevance_score, final_score, served_at) VALUES (:impression, :request,"
        " :upcoming, 1, 0.5, 0.5, now())",
        "INSERT INTO rsvp_status_history (id, rsvp_id, to_status, reason, actor_id, source,"
        " impression_id) VALUES (gen_random_uuid(), :joined, 'confirmed', 'join', :user,"
        " 'for_you', :impression)",
        "INSERT INTO activity_invites (id, activity_id, created_by, token_hash, expires_at)"
        " VALUES (:own_invite, :hosted, :user, :unique, now()),"
        " (:invite, :upcoming, (SELECT organiser_id FROM activities WHERE id = :upcoming),"
        " 'i' || :unique, now() + interval '1 day')",
        "INSERT INTO activity_invite_redemptions VALUES (:invite, :user)",
        "INSERT INTO gear_items (id, activity_id, kind, label, label_key, label_version, position,"
        " created_by, created_at, updated_at) VALUES (:item, :hosted, 'shared', 'Net', 'net', 1,"
        " 0, :user, now(), now())",
        "INSERT INTO gear_checks VALUES (:item, :user, now())",
        "INSERT INTO gear_claims (item_id, user_id, claimed_at, seen_label_version)"
        " VALUES (:item, :user, now(), 1)",
        "INSERT INTO chat_user_state (activity_id, user_id) VALUES (:hosted, :user)",
        "INSERT INTO team_formations VALUES (:hosted, 2, 1, now())",
        "INSERT INTO team_members VALUES (:hosted, :user, 1)",
        "INSERT INTO skill_ratings SELECT :user, id, 'beginner', 22.5, 7.5, now() FROM categories"
        " WHERE code = 'sports'",
        "INSERT INTO attendance_events (id, rsvp_id, event_type, actor_id, recorded_at)"
        " VALUES (gen_random_uuid(), :seat, 'verified_present', :user, now())",
        "INSERT INTO attendance_labels (id, rsvp_id, label, label_version, source, verified_by,"
        " verified_at, created_at) VALUES (gen_random_uuid(), :seat, 'attended', 1, 'organiser',"
        " :user, now(), now())",
        "INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, request_id,"
        " metadata) VALUES (gen_random_uuid(), :user, 'attendance.view', 'activity', :hosted,"
        " 'r', '{}')",
        "UPDATE activities SET payment_note = 'DuitNow', meeting_point = 'Gate B'"
        " WHERE id = :hosted",
    ):
        scene.sql(statement, **{key: ids[key] for key in ids if f":{key}" in statement})
    scene.shared(hosted, person, 3)
    scene.shared(hosted, NOBODY, 4)
    return person, files


def _assert_nothing_left(scene: Scene, person: UUID, files: Sequence[Path]) -> None:
    left = _references(scene, person)
    assert {name: left[name] for name in GONE} == dict.fromkeys(GONE, 0)
    assert [name for name in KEPT if left[name] == 0] == []
    assert not any(path.exists() for path in files)
    for statement in (
        "SELECT count(*) FROM consent_records WHERE user_id = :id AND withdrawn_at IS NULL",
        "SELECT count(*) FROM venues WHERE created_by = :id AND address IS NOT NULL",
        "SELECT count(*) FROM rsvp_reminders r JOIN rsvps s ON s.id = r.rsvp_id"
        " WHERE s.user_id = :id",
        "SELECT count(*) FROM rsvps WHERE user_id = :id AND status = 'confirmed'",
        "SELECT count(*) FROM rsvp_status_history h JOIN rsvps s ON s.id = h.rsvp_id"
        " WHERE s.user_id = :id AND (h.source IS NOT NULL OR h.impression_id IS NOT NULL)",
        "SELECT count(*) FROM activities WHERE organiser_id = :id"
        " AND num_nonnulls(payment_note, meeting_point, create_key, create_fingerprint) > 0",
    ):
        assert scene.value(statement, id=person) == 0, statement
    clicks = scene.sql(
        "SELECT c.ref_user_id, c.count FROM share_clicks c JOIN activities a ON a.id = c.target_id"
        " WHERE a.organiser_id = :id",
        id=person,
    )
    assert [tuple(row) for row in clicks] == [(NOBODY, 7)]


def test_every_table_that_points_at_an_account_is_emptied_or_kept_on_purpose(
    scene: Scene, tmp_path: Path
) -> None:
    person, files = _full_life(scene, tmp_path)
    before = _references(scene, person)
    assert set(before) == GONE | KEPT
    assert [name for name, count in before.items() if count == 0] == []

    scene.deleted(person)
    scene.clean(person)
    _assert_nothing_left(scene, person, files)
    scene.clean(person)
    _assert_nothing_left(scene, person, files)


@pytest.mark.parametrize("broken", range(len(account._STEPS)))
@pytest.mark.parametrize("when", ["before", "after"])
def test_a_cleanup_that_stops_at_any_step_is_finished_by_the_next_run(
    scene: Scene, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, broken: int, when: str
) -> None:
    person, files = _full_life(scene, tmp_path)
    scene.deleted(person)
    step = account._STEPS[broken]

    def stops(session: Session, user_id: UUID, request_id: str) -> None:
        if when == "after":
            step(session, user_id, request_id)
        raise KeyboardInterrupt  # As when the worker is stopped: no later step runs.

    with monkeypatch.context() as patch:
        steps = (*account._STEPS[:broken], stops, *account._STEPS[broken + 1 :])
        patch.setattr(account, "_STEPS", steps)
        with pytest.raises(KeyboardInterrupt):
            scene.clean(person)
    scene.settle(person)
    assert not scene.finished(person)
    scene.clean(person)
    _assert_nothing_left(scene, person, files)
    assert scene.finished(person)


def test_one_broken_step_does_not_hold_the_others_back_and_the_server_goes_on_by_itself(
    scene: Scene, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    person, files = _full_life(scene, tmp_path)
    scene.deleted(person)
    due = "UPDATE outbox_events SET available_at = now() WHERE status = 'retry_pending'"

    def disk_error(_storage: LocalStorage, _kind: ProfileMediaKind, _file_id: UUID) -> None:
        raise OSError("Temporary disk error")

    with monkeypatch.context() as patch:
        patch.setattr(LocalStorage, "delete", disk_error)
        for _ in range(5):
            assert "failed" not in scene.cleanup_events(person)
            dispatch.drain_outbox()
            scene.sql(due)
        assert scene.cleanup_events(person) == ["failed"]
    assert all(path.exists() for path in files)
    left = _references(scene, person)
    assert {name for name in GONE if left[name]} == {"media_files.owner_id"}

    # Too early: the first event still had its own attempts.
    assert dispatch.resume_account_deletions() == 0
    scene.settle(person)
    assert dispatch.resume_account_deletions() == 1
    dispatch.resume_account_deletions()
    assert scene.cleanup_events(person).count("pending") == 1
    dispatch.drain_outbox()
    _assert_nothing_left(scene, person, files)
    assert scene.finished(person)
    assert dispatch.resume_account_deletions() == 0


def test_what_a_late_request_still_wrote_is_removed_by_the_second_run(scene: Scene) -> None:
    person = scene.person()
    scene.deleted(person)
    dispatch.drain_outbox()
    assert scene.cleanup_events(person) == ["published"]
    assert not scene.finished(person)  # Nothing is left, but a request may still be on its way.
    # An address change and a read chat do not wait for the account.
    late = scene.venue(person)
    chat_id = scene.activity(scene.person())
    scene.sql(
        "INSERT INTO chat_user_state (activity_id, user_id) VALUES (:a, :u)", a=chat_id, u=person
    )

    scene.settle(person)
    assert dispatch.resume_account_deletions() == 1
    dispatch.drain_outbox()
    assert scene.finished(person)
    assert _venue(scene, late) == (None, False, False)
    assert _references(scene, person)["chat_user_state.user_id"] == 0


def test_a_phone_that_changed_hands_keeps_the_other_persons_notifications(scene: Scene) -> None:
    earlier, person = scene.person(), scene.person()
    activity_id = scene.activity(scene.person())
    moved, own = uuid4(), uuid4()
    for device in (moved, own):
        scene.sql(
            "INSERT INTO device_tokens (id, user_id, expo_token, push_capable, last_seen_at)"
            " VALUES (:id, :user, :token, true, now())",
            id=device,
            user=person,
            token=f"ExpoPushToken[{device.hex}]",
        )
    scene.sql(
        "INSERT INTO notifications (id, user_id, activity_id, device_id, device_generation, kind,"
        " channel, status, idempotency_key) VALUES (gen_random_uuid(), :user, :activity, :device,"
        " 1, 'rsvp_removed', 'push', 'provider_accepted', :key)",
        user=earlier,
        activity=activity_id,
        device=moved,
        key=uuid4().hex,
    )
    scene.deleted(person)
    scene.clean(person)
    scene.clean(person)
    rows = scene.sql(
        "SELECT id, expo_token, push_capable, revoked_at FROM device_tokens"
        " WHERE id = ANY(:devices)",
        devices=[moved, own],
    )
    assert [(row.id, row.expo_token, row.push_capable) for row in rows] == [
        (moved, f"deleted:{moved}", False)
    ]
    assert rows[0].revoked_at is not None
    assert scene.value("SELECT count(*) FROM notifications WHERE user_id = :id", id=earlier) == 1


def test_nobody_writes_to_a_deleted_host(scene: Scene) -> None:
    """The reminder to confirm attendance is due after the end, so after the deletion."""
    host = scene.person()
    ended = scene.activity(host, starts=-3 * HOUR)
    scene.book(ended, scene.person())
    scene.deleted(host)
    notifications.enqueue_host_reminder(
        uuid4(), host, ended, "verify_reminder", "late", schedule_version=1
    )
    assert scene.value("SELECT count(*) FROM notifications WHERE user_id = :id", id=host) == 0


def test_the_cleanup_never_touches_an_account_that_is_not_deleted(scene: Scene) -> None:
    person = scene.person()
    seat = scene.book(scene.activity(scene.person()), person)
    venue = scene.venue(person)
    scene.clean(person, uuid4())
    assert scene.status(seat) == "confirmed"
    assert _venue(scene, venue) == (ADDRESS, True, True)
    assert not scene.finished(person)
    with Session(get_engine()) as session, session.begin():
        chat.forget_state(session, uuid4())
        assert users.deletion_to_finish(session, person) is None


# --- A started activity that moves to a new time (ADR 0028 addendum) -----------------------


def _reschedule(scene: Scene, activity: UUID, host: UUID, starts: timedelta = DAY) -> Response:
    start = datetime.now(UTC) + starts
    body = {
        "version": 1,
        "starts_at": start.isoformat(),
        "ends_at": (start + HOUR).isoformat(),
    }
    return scene.call("PATCH", f"/activities/{activity}", host, body)


def _disable(session: Session, person: UUID) -> None:
    assert users.lock_account(session, person)
    assert users.disable_account(session, person, datetime.now(UTC))


def test_moving_a_started_activity_frees_the_places_of_accounts_that_are_gone(
    scene: Scene,
) -> None:
    host, stays, next_up = scene.person(), scene.person(), scene.person()
    deleted, disabled, queued = scene.person(), scene.person(), scene.person()
    running = scene.activity(host, starts=-HOUR, places=3)
    gone = [scene.book(running, deleted), scene.book(running, disabled)]
    kept = scene.book(running, stays)
    # The account that is gone was first in line; the offer goes to the next one.
    gone.append(scene.book(running, queued, "waitlisted"))
    waiting = scene.book(running, next_up, "waitlisted")
    scene.deleted(deleted)
    scene.deleted(queued)
    scene.clean(deleted, queued)  # started: the places are history
    with Session(get_engine()) as session, session.begin():
        _disable(session, disabled)
    assert [scene.status(row) for row in gone] == ["confirmed", "confirmed", "waitlisted"]

    response = _reschedule(scene, running, host)

    assert response.status_code == 200, response.json()
    assert [scene.status(row) for row in gone] == ["cancelled"] * 3
    assert (scene.status(kept), scene.status(waiting)) == ("confirmed", "offered")
    assert response.json()["confirmed_count"] == 2


def test_a_started_activity_that_is_not_moved_keeps_every_place(scene: Scene) -> None:
    host, person = scene.person(), scene.person()
    running = scene.activity(host, starts=-HOUR)
    held = scene.book(running, person)
    with Session(get_engine()) as session, session.begin():
        _disable(session, person)

    response = scene.call(
        "PATCH", f"/activities/{running}", host, {"version": 1, "title": "Renamed"}
    )

    assert response.status_code == 200, response.json()
    assert scene.status(held) == "confirmed"


def test_a_move_waits_for_an_account_that_is_being_deactivated_and_frees_its_place(
    scene: Scene,
) -> None:
    host, person = scene.person(), scene.person()
    running = scene.activity(host, starts=-HOUR)
    held = scene.book(running, person)
    with ThreadPoolExecutor(1) as pool, Session(get_engine()) as session:
        with session.begin():
            _disable(session, person)
            answer: Future[Response] = pool.submit(_reschedule, scene, running, host)
            _waiting(1)
        assert answer.result(timeout=20).status_code == 200
    assert scene.status(held) == "cancelled"
