"""The owner's server commands (ADR 0026, T-W8.05), run as on the server: through `cli.main`.

The data is committed, because the commands open their own transactions, and removed afterwards.
"""

import os
import subprocess
import sys
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from secrets import token_urlsafe
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image
from pwdlib import PasswordHash
from sqlalchemy import text

from gatherx import cli
from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.integrations import smtp
from gatherx.main import app
from gatherx.modules.activities import service as activities
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL and Redis"
    ),
]
API = "/api/v1"
ORIGIN = "https://gatherx.test"
PASSWORD = "correct horse battery staple"
NO_EMAIL = "The members are told in the app and on the website only. No email is sent."
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
type Answer = Callable[[], str]


@lru_cache(maxsize=1)
def _password_hash() -> str:
    return PasswordHash.recommended().hash(PASSWORD)


@dataclass
class Scene:
    client: TestClient
    media: Path
    monkeypatch: pytest.MonkeyPatch
    drain: Callable[[Callable[[], object], str], None]
    mails: list[EmailMessage] = field(default_factory=list)
    people: list[UUID] = field(default_factory=list)
    activities: list[UUID] = field(default_factory=list)
    tokens: dict[UUID, str] = field(default_factory=dict)

    def sql(self, statement: str, **values: object) -> list[Any]:
        with get_engine().begin() as conn:
            result = conn.execute(text(statement), values)
            return list(result) if result.returns_rows else []

    def value(self, statement: str, **values: object) -> Any:
        [(found,)] = self.sql(statement, **values)
        return found

    def person(self, name: str = "Dana", *, locale: str = "en") -> UUID:
        user_id = uuid4()
        self.people.append(user_id)
        self.sql(
            "INSERT INTO users (id, email, password_hash, display_name, username,"
            " email_verified_at) VALUES (:id, :email, :hash, :name, :username, now())",
            id=user_id,
            email=f"{user_id.hex}@example.test",
            hash=_password_hash(),
            name=name,
            username=self.username(user_id),
        )
        self.sql(
            "INSERT INTO user_settings (user_id, locale) VALUES (:id, :locale)",
            id=user_id,
            locale=locale,
        )
        return user_id

    @staticmethod
    def username(user_id: UUID) -> str:
        return f"u{user_id.hex[:12]}"

    @staticmethod
    def slug(activity_id: UUID) -> str:
        return activity_id.hex[:10]

    def activity(
        self,
        host: UUID,
        *,
        starts: timedelta = DAY,
        status: str = "published",
        places: int = 6,
        title: str = "Weeknight doubles",
    ) -> UUID:
        """Two hours long."""
        activity_id, venue_id = uuid4(), uuid4()
        self.activities.append(activity_id)
        self.sql(
            "INSERT INTO venues (id, name, address, area_id, created_by, location) SELECT"
            " :id, :name, '7 Jalan Rahsia', id, :owner, 'SRID=4326;POINT(101.62 3.11)'"
            " FROM regions WHERE code = 'my-sgr-petaling-jaya'",
            id=venue_id,
            name=f"Hall {venue_id.hex[:6]}",
            owner=host,
        )
        start = datetime.now(UTC) + starts
        self.sql(
            "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug, title,"
            " description, time_range, min_players, max_players, waitlist_capacity,"
            " fee_minor_units, status) SELECT :id, :host, id, :venue, :slug, :title,"
            " 'Bring water', tstzrange(:starts, :ends), 1, :places, 4, 0, :status"
            " FROM categories WHERE code = 'social-meetups'",
            id=activity_id,
            host=host,
            venue=venue_id,
            slug=self.slug(activity_id),
            title=title,
            starts=start,
            ends=start + 2 * HOUR,
            places=places,
            status=status,
        )
        return activity_id

    def move(self, activity_id: UUID, starts: timedelta) -> None:
        start = datetime.now(UTC) + starts
        for table, key in (("activities", "id"), ("rsvps", "activity_id")):
            self.sql(
                f"UPDATE {table} SET time_range = tstzrange(:starts, :ends) WHERE {key} = :id",
                starts=start,
                ends=start + 2 * HOUR,
                id=activity_id,
            )

    def book(self, activity_id: UUID, user_id: UUID, status: str = "confirmed") -> UUID:
        rsvp_id = uuid4()
        self.sql(
            "INSERT INTO rsvps (id, activity_id, user_id, status, is_organiser, time_range,"
            " queued_at, confirmed_at, cancelled_at) SELECT :id, a.id, :user, :status,"
            " a.organiser_id = :user, a.time_range, clock_timestamp() - interval '9 days',"
            " :confirmed, :cancelled"
            " FROM activities a WHERE a.id = :activity",
            id=rsvp_id,
            activity=activity_id,
            user=user_id,
            status=status,
            confirmed=datetime.now(UTC) - 9 * DAY if status == "confirmed" else None,
            cancelled=datetime.now(UTC) - 8 * DAY if status == "cancelled" else None,
        )
        return rsvp_id

    def rsvp(self, rsvp_id: UUID) -> str:
        return str(self.value("SELECT status FROM rsvps WHERE id = :id", id=rsvp_id))

    def status(self, activity_id: UUID) -> str:
        return str(self.value("SELECT status FROM activities WHERE id = :id", id=activity_id))

    def login(self, user_id: UUID) -> Response:
        response: Response = self.client.post(
            f"{API}/auth/login", json={"username": self.username(user_id), "password": PASSWORD}
        )
        return response

    def call(self, method: str, path: str, user_id: UUID, **options: Any) -> Response:
        if user_id not in self.tokens:
            self.tokens[user_id] = self.login(user_id).json()["access_token"]
        headers = {"Authorization": f"Bearer {self.tokens[user_id]}"} | options.pop("headers", {})
        response: Response = self.client.request(
            method, path if path.startswith("/media") else API + path, headers=headers, **options
        )
        return response

    def photo(self, activity_id: UUID, host: UUID) -> str:
        """Upload a cover as the host does; its URL."""
        content = BytesIO()
        Image.new("RGB", (320, 180), "green").save(content, format="PNG")
        uploaded = self.call(
            "POST",
            f"/activities/{activity_id}/cover",
            host,
            files={"file": ("cover.png", content.getvalue(), "image/png")},
        )
        assert uploaded.status_code == 200, uploaded.text
        return str(uploaded.json()["cover_url"])

    def phone(self, user_id: UUID) -> None:
        """A phone that can get a push."""
        device = uuid4()
        self.sql(
            "INSERT INTO device_tokens (id, user_id, expo_token, push_capable, last_seen_at)"
            " VALUES (:id, :user, :token, true, now())",
            id=device,
            user=user_id,
            token=f"ExpoPushToken[{device.hex}]",
        )

    def files(self) -> list[Path]:
        return [path for path in self.media.rglob("*") if path.is_file()]

    def run(self, *arguments: str, answers: list[Answer | str] | None = None) -> int:
        """One command. `answers` are typed one after the other; each may first do something."""
        waiting = list(answers or [])

        def typed(_prompt: str = "") -> str:
            answer = waiting.pop(0)
            return answer if isinstance(answer, str) else answer()

        self.monkeypatch.setattr("builtins.input", typed)
        code = cli.main(arguments)
        assert waiting == [], "the command asked fewer times than expected"
        return code

    def work(self) -> None:
        """Run the worker's queues until they are empty."""
        for kind in ("rsvp.updated", "activity.cancelled", "activity.updated"):
            self.drain(dispatch.drain_outbox, kind)
        self.drain(dispatch.drain_notifications, "notification.deliver")

    def notices(self, activity_id: UUID) -> dict[UUID, set[tuple[str, str]]]:
        found: dict[UUID, set[tuple[str, str]]] = {}
        for user_id, kind, channel in self.sql(
            "SELECT user_id, kind, channel FROM notifications WHERE activity_id = :id",
            id=activity_id,
        ):
            assert (kind, channel) not in found.setdefault(user_id, set()), "told twice"
            found[user_id].add((kind, channel))
        return found

    def mail_to(self, user_id: UUID) -> list[tuple[str, str]]:
        return [
            (str(mail["Subject"]), mail.get_content())
            for mail in self.mails
            if mail["To"] == f"{user_id.hex}@example.test"
        ]

    def audit(self) -> list[tuple[str, UUID, dict[str, Any]]]:
        rows = self.sql(
            "SELECT action, entity_id, metadata, actor_id, request_id FROM audit_logs"
            " ORDER BY created_at, id"
        )
        assert all(row.actor_id is None and row.request_id.startswith("cli-") for row in rows)
        # INV-16: ids, counts and yes or no; nothing a person typed.
        assert all(isinstance(v, int) for row in rows for v in row.metadata.values())
        return [(row.action, row.entity_id, row.metadata) for row in rows]

    def clear(self) -> None:
        own = {"people": self.people, "activities": self.activities}
        seats = "(SELECT id FROM rsvps WHERE activity_id = ANY(:activities))"
        for statement in (
            "DELETE FROM audit_logs",
            "DELETE FROM outbox_events",
            "DELETE FROM scheduled_tasks",
            "DELETE FROM notifications WHERE user_id = ANY(:people)",
            f"DELETE FROM attendance_labels WHERE rsvp_id IN {seats}",
            f"DELETE FROM attendance_events WHERE rsvp_id IN {seats}",
            f"DELETE FROM rsvp_reminders WHERE rsvp_id IN {seats}",
            f"DELETE FROM rsvp_status_history WHERE rsvp_id IN {seats}",
            "DELETE FROM rsvps WHERE activity_id = ANY(:activities)",
            "DELETE FROM chat_messages WHERE activity_id = ANY(:activities)",
            "DELETE FROM activities WHERE id = ANY(:activities)",
            "DELETE FROM venues WHERE created_by = ANY(:people)",
            "DELETE FROM device_tokens WHERE user_id = ANY(:people)",
            "DELETE FROM media_files WHERE owner_id = ANY(:people)",
            "DELETE FROM rsvp_request_receipts WHERE user_id = ANY(:people)",
            "DELETE FROM users WHERE id = ANY(:people)",
        ):
            bound = {name: ids for name, ids in own.items() if f":{name}" in statement}
            self.sql(statement, **bound)


@pytest.fixture
def scene(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    drain_until_idle: Callable[[Callable[[], object], str], None],
) -> Iterator[Scene]:
    monkeypatch.setenv("JWT_SECRET", token_urlsafe(48))
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    monkeypatch.setenv("MEDIA_ROOT", str(tmp_path))
    get_settings.cache_clear()
    assert get_signing_key()
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            state = Scene(client, tmp_path, monkeypatch, drain_until_idle)
            monkeypatch.setattr(smtp, "send", state.mails.append)
            state.clear()
            try:
                yield state
            finally:
                state.clear()
    finally:
        get_settings.cache_clear()


# --- Accounts ------------------------------------------------------------------------------


def test_deactivating_a_host_shows_and_does_everything_in_one_confirmation(
    scene: Scene, capsys: pytest.CaptureFixture[str]
) -> None:
    host, member, waiting, other = (scene.person(n) for n in ("Hana", "Mei", "Wan", "Omar"))
    soon = scene.activity(host, title="Soon")
    seat, queued = scene.book(soon, member), scene.book(soon, waiting, "waitlisted")
    scene.book(soon, host)
    empty = scene.activity(host, starts=3 * DAY, title="Empty")
    draft = scene.activity(host, status="draft")
    running = scene.activity(host, starts=-HOUR, title="Running")
    running_seat = scene.book(running, member)
    joined = scene.activity(other, starts=5 * DAY, places=1)
    place, next_up = scene.book(joined, host), scene.book(joined, waiting, "waitlisted")
    past = scene.activity(other, starts=-9 * DAY)
    past_place = scene.book(past, host)
    assert scene.call("GET", "/users/me", host).status_code == 200

    assert scene.run("deactivate-account", scene.username(host), answers=[""]) == cli.REFUSED
    shown = capsys.readouterr().out
    assert "Nothing was changed" in shown
    assert f"{scene.slug(soon)}  " in shown and '"Soon": 1 with a place, 1 waiting' in shown
    assert '"Empty": 0 with a place, 0 waiting' in shown
    assert "2 hosted, not started, 2 bookings end" in shown and NO_EMAIL in shown
    assert '"Running": 1 with a place, 0 waiting' in shown and scene.slug(draft) not in shown
    assert "have not started: 1" in shown
    assert "Restoring an account later does not bring back activities or places." in shown
    assert scene.status(soon) == "published" and scene.audit() == []
    assert scene.call("GET", "/users/me", host).status_code == 200

    name = scene.username(host)
    assert scene.run("deactivate-account", f"{host.hex}@EXAMPLE.test", answers=[name]) == cli.DONE
    assert scene.call("GET", "/users/me", host).status_code == 401
    assert scene.login(host).status_code == 401
    assert [scene.status(a) for a in (soon, empty, draft, running, past)] == [
        "cancelled",
        "cancelled",
        "draft",
        "published",
        "published",
    ]
    assert [scene.rsvp(r) for r in (seat, queued, running_seat, place, next_up, past_place)] == [
        "withdrawn",
        "withdrawn",
        "confirmed",
        "cancelled",
        "offered",  # the freed place goes to the waitlist
        "confirmed",
    ]
    actions = scene.audit()
    assert actions[0] == (
        "account.deactivate",
        host,
        {"activities": 2, "places": 1, "was_active": True},
    )
    assert {(action, entity) for action, entity, _ in actions[1:]} == {
        ("activity.take_down", soon),
        ("activity.take_down", empty),
    }
    assert all(details["with_account"] is True for _, _, details in actions[1:])

    scene.work()
    told = {("activity_cancelled", "in_app")}  # and no email
    assert scene.notices(soon) == {member: told, waiting: told}  # not the deactivated host
    assert scene.notices(empty) == {}
    assert scene.mail_to(member) == [] and scene.mail_to(host) == []


def test_a_change_before_the_answer_shows_the_impact_again(
    scene: Scene, capsys: pytest.CaptureFixture[str]
) -> None:
    host, late = scene.person(), scene.person()
    activity = scene.activity(host)
    name, slug = scene.username(host), scene.slug(activity)

    def someone_joins() -> str:
        joined = scene.call(
            "POST",
            f"/activities/{activity}/rsvps",
            late,
            headers={"Idempotency-Key": f"late-{late}"},
            json={"version": 1},
        )
        assert joined.status_code in (200, 201), joined.text
        return name

    assert scene.run("deactivate-account", name, answers=[someone_joins, ""]) == cli.REFUSED
    shown = capsys.readouterr().out
    assert shown.index("0 with a place") < shown.index("Something changed")
    assert shown.index("Something changed") < shown.index("1 with a place")
    assert scene.status(activity) == "published" and scene.audit() == []
    assert scene.call("GET", "/users/me", host).status_code == 200

    def someone_leaves() -> str:
        [(rsvp_id, version)] = scene.sql(
            "SELECT id, version FROM rsvps WHERE user_id = :id", id=late
        )
        left = scene.call("POST", f"/rsvps/{rsvp_id}/cancel", late, json={"version": version})
        assert left.status_code == 200, left.text
        return slug

    assert scene.run("take-down-activity", slug, answers=[someone_leaves, slug]) == cli.DONE
    assert scene.status(activity) == "cancelled"
    [(action, _, details)] = scene.audit()
    assert action == "activity.take_down" and details["seated"] == 0


def test_a_deactivation_that_stops_part_way_is_finished_by_the_same_command(
    scene: Scene, capsys: pytest.CaptureFixture[str]
) -> None:
    host, other = scene.person(), scene.person()
    first, second = scene.activity(host), scene.activity(host, starts=4 * DAY)
    place = scene.book(scene.activity(other, starts=6 * DAY), host)
    assert scene.call("GET", "/users/me", host).status_code == 200
    real = activities.take_down

    def breaks_on_the_second(session: Any, activity_id: UUID, *rest: Any) -> Any:
        if activity_id == second:
            raise RuntimeError("the connection was lost")
        return real(session, activity_id, *rest)

    name = scene.username(host)
    with scene.monkeypatch.context() as patch:
        patch.setattr(activities, "take_down", breaks_on_the_second)
        with pytest.raises(RuntimeError):
            scene.run("deactivate-account", name, answers=[name])
    assert "Run the same command again" in capsys.readouterr().err
    # Refused already, although the rest is not done.
    assert scene.call("GET", "/users/me", host).status_code == 401
    assert [scene.status(first), scene.status(second)] == ["cancelled", "published"]
    assert scene.rsvp(place) == "confirmed"

    assert scene.run("deactivate-account", name, answers=[name]) == cli.DONE
    assert scene.status(second) == "cancelled" and scene.rsvp(place) == "cancelled"
    runs = [details for action, _, details in scene.audit() if action == "account.deactivate"]
    assert runs == [
        {"activities": 2, "places": 1, "was_active": True},
        {"activities": 1, "places": 1, "was_active": False},
    ]
    assert scene.run("deactivate-account", name) == cli.REFUSED
    assert "nothing is left to do" in capsys.readouterr().out


def test_restoring_brings_back_the_login_and_nothing_else(
    scene: Scene, capsys: pytest.CaptureFixture[str]
) -> None:
    host, other = scene.person(), scene.person()
    activity = scene.activity(host)
    place = scene.book(scene.activity(other, starts=3 * DAY), host)
    assert scene.call("GET", "/users/me", host).status_code == 200
    name = scene.username(host)
    assert scene.run("restore-account", name) == cli.REFUSED
    assert "is not deactivated" in capsys.readouterr().out
    assert scene.run("deactivate-account", name, answers=[name]) == cli.DONE

    assert scene.run("restore-account", name, answers=[name]) == cli.DONE
    assert "does not bring back activities or places" in capsys.readouterr().out
    assert scene.call("GET", "/users/me", host).status_code == 401  # the old login stays ended
    del scene.tokens[host]
    assert scene.call("GET", "/users/me", host).status_code == 200
    assert scene.status(activity) == "cancelled" and scene.rsvp(place) == "cancelled"
    assert [action for action, *_ in scene.audit()][-1] == "account.restore"


def test_a_deleted_or_unknown_target_and_a_draft_are_refused(
    scene: Scene, capsys: pytest.CaptureFixture[str]
) -> None:
    gone, host = scene.person(), scene.person()
    deleted = scene.call("DELETE", "/users/me", gone, json={"password": PASSWORD})
    assert deleted.status_code == 204
    draft = scene.activity(host, status="draft")
    for command, target, answer in (
        ("restore-account", scene.username(gone), "no such account"),
        ("deactivate-account", f"{gone.hex}@example.test", "no such account"),
        ("take-down-activity", "0000000000", "no such activity"),
        ("take-down-activity", "not a code", "no such activity"),
        ("take-down-activity", scene.slug(draft), "draft"),
        ("attendance", "0000000000", "no such activity"),
    ):
        assert scene.run(command, target) == cli.REFUSED
        assert answer in capsys.readouterr().out
    assert scene.audit() == []


def test_the_module_runs_as_a_program_and_stops_without_an_answer(scene: Scene) -> None:
    """As in the runbook: a process of its own, here without a terminal to type in."""
    host = scene.person()
    activity = scene.activity(host)
    command = [sys.executable, "-m", "gatherx.cli", "take-down-activity", scene.slug(activity)]
    ran = subprocess.run(command, input="", capture_output=True, text=True, timeout=60)
    assert ran.returncode == cli.REFUSED, ran.stderr
    assert "TAKE DOWN ACTIVITY" in ran.stdout and "Nothing was changed" in ran.stdout
    assert scene.status(activity) == "published" and scene.audit() == []


# --- Taking an activity down ---------------------------------------------------------------


@pytest.mark.parametrize("host_plays", [True, False])
def test_inv24_taking_down_is_told_without_an_email_and_deletes_the_photo(
    scene: Scene, capsys: pytest.CaptureFixture[str], host_plays: bool
) -> None:
    host, member, on_phone, outsider = (scene.person() for _ in range(4))
    activity = scene.activity(host, title="Doubles")
    for person in (member, on_phone):
        scene.book(activity, person)
    for person in (host, on_phone):
        scene.phone(person)
    if host_plays:
        scene.book(activity, host)
    url = scene.photo(activity, host)
    before = scene.call("GET", url, outsider)
    assert before.status_code == 200 and before.headers["cache-control"] == "private, no-cache"
    cached = {"If-None-Match": before.headers["etag"]}
    assert scene.call("GET", url, outsider, headers=cached).status_code == 304
    assert len(scene.files()) == 1
    scene.work()

    slug = scene.slug(activity)
    assert scene.run("take-down-activity", slug, answers=[slug]) == cli.DONE
    assert NO_EMAIL in capsys.readouterr().out
    # The browser asks before it shows its copy, and is told that there is no such photo.
    for viewer in (outsider, host, member):
        assert scene.call("GET", url, viewer, headers=cached).status_code == 404
    assert scene.client.get(url, headers=cached).status_code == 404
    assert scene.files() == []

    assert scene.call("GET", f"/activities/{slug}", outsider).status_code == 404
    assert scene.client.get(f"{API}/share/activity/{slug}").status_code == 404
    seen = scene.call("GET", f"/activities/{slug}", member).json()
    assert seen["status"] == "cancelled" and seen["cancellation_reason"] is None
    assert seen["cover_url"] is None

    scene.work()
    in_app, push = ("activity_cancelled", "in_app"), ("activity_cancelled", "push")
    # The push goes to the members; the host never got one about a cancellation.
    assert scene.notices(activity) == {host: {in_app}, member: {in_app}, on_phone: {in_app, push}}
    assert scene.mails == []
    [(_, entity, details)] = scene.audit()
    assert entity == activity and details == {
        "seated": 2,
        "waiting": 0,
        "photo": True,
        "ended": False,
        "with_account": False,
    }
    assert scene.run("take-down-activity", slug) == cli.REFUSED


def test_inv24_a_host_who_cancels_sends_no_email_either(scene: Scene) -> None:
    host, member = scene.person(), scene.person()
    activity = scene.activity(host)
    scene.book(activity, member)
    scene.phone(member)
    cancelled = scene.call(
        "POST", f"/activities/{activity}/cancel", host, json={"version": 1, "reason": "Rain"}
    )
    assert cancelled.status_code == 200, cancelled.text
    scene.work()
    told = {("activity_cancelled", channel) for channel in ("in_app", "push")}
    assert scene.notices(activity) == {member: told}
    assert scene.mail_to(member) == []


def test_taking_down_a_running_activity_records_nobody_as_absent(scene: Scene) -> None:
    host, member = scene.person(), scene.person()
    activity = scene.activity(host, starts=-HOUR)
    seat = scene.book(activity, member)
    slug = scene.slug(activity)
    assert scene.run("take-down-activity", slug, answers=[slug]) == cli.DONE
    assert scene.status(activity) == "cancelled"
    assert scene.sql(
        "SELECT label, source FROM attendance_labels WHERE rsvp_id = :id", id=seat
    ) == [("not_applicable", "system")]


@pytest.mark.parametrize("status", ["published", "completed"])
def test_an_ended_activity_keeps_its_attendance_and_opens_for_its_members_only(
    scene: Scene, capsys: pytest.CaptureFixture[str], status: str
) -> None:
    host, member, waited, left, outsider = (scene.person() for _ in range(5))
    activity = scene.activity(host, title="Old doubles")
    seat = scene.book(activity, member)
    scene.book(activity, waited, "waitlisted")
    scene.book(activity, left, "cancelled")
    url = scene.photo(activity, host)
    scene.move(activity, -5 * HOUR)
    roster = f"/activities/{activity}/attendance"
    version = scene.call("GET", roster, host).json()["activity_version"]
    mark = {
        "action": "verify",
        "activity_version": version,
        "rsvp_id": str(seat),
        "label_version": 0,
    }
    marked = scene.call("PUT", roster, host, json=mark | {"label": "attended"})
    assert marked.status_code == 200, marked.text
    scene.sql("UPDATE activities SET status = :status WHERE id = :id", status=status, id=activity)
    slug, profile = scene.slug(activity), f"/users/{scene.username(member)}"
    before = scene.call("GET", f"{profile}/stats", outsider).json()
    assert (
        before["categories"] and scene.call("GET", f"{profile}/history", outsider).json()["items"]
    )
    labels = scene.sql("SELECT * FROM attendance_labels")
    scene.work()

    assert scene.run("take-down-activity", slug, answers=[slug]) == cli.DONE
    shown = capsys.readouterr().out
    assert "It has ended." in shown and "does not bring back" in shown
    assert scene.status(activity) == status and scene.rsvp(seat) == "confirmed"
    assert scene.sql("SELECT * FROM attendance_labels") == labels
    assert scene.files() == [] and scene.call("GET", url, member).status_code == 404

    for reference in (slug, str(activity)):
        for viewer, answer in ((host, 200), (member, 200), (waited, 404), (left, 404)):
            opened = scene.call("GET", f"/activities/{reference}", viewer)
            assert opened.status_code == answer, viewer
        assert scene.call("GET", f"/activities/{reference}", outsider).status_code == 404
    for viewer, answer in ((host, 200), (member, 200), (waited, 404), (outsider, 404)):
        assert scene.call("GET", f"/activities/{slug}/ics", viewer).status_code == answer
        listed = scene.call("GET", roster, viewer).status_code
        assert listed == (200 if viewer == host else 404)
    assert scene.client.get(f"{API}/share/activity/{slug}").status_code == 404
    # The share page says what it says for a code that does not exist.
    page, none = (scene.client.get(f"/share/activity/{s}") for s in (slug, "0000000000"))
    assert "Old doubles" not in page.text
    assert page.text.replace(slug, "0000000000") == none.text
    # Others do not see it by name; the numbers, which rest on the attendance, do not change.
    assert scene.call("GET", f"{profile}/history", outsider).json()["items"] == []
    assert scene.call("GET", f"{profile}/stats", outsider).json() == before
    own = scene.call("GET", f"{profile}/history", member).json()["items"]
    assert [item["title"] for item in own] == ["Old doubles"]

    scene.work()
    assert scene.notices(activity) == {}
    assert scene.audit()[0][2]["ended"] is True
    assert scene.run("take-down-activity", slug) == cli.REFUSED
    assert "already taken down" in capsys.readouterr().out


def test_a_host_cannot_move_or_cancel_an_ended_activity_that_was_taken_down(scene: Scene) -> None:
    host = scene.person()
    activity = scene.activity(host, starts=-5 * HOUR)
    slug = scene.slug(activity)
    assert scene.run("take-down-activity", slug, answers=[slug]) == cli.DONE
    version = scene.call("GET", f"/activities/{slug}", host).json()["version"]
    start = datetime.now(UTC) + 2 * DAY
    moved = scene.call(
        "PATCH",
        f"/activities/{activity}",
        host,
        json={
            "version": version,
            "starts_at": start.isoformat(),
            "ends_at": (start + HOUR).isoformat(),
        },
    )
    # Within 24 hours after the end a host can otherwise say that it did not take place.
    never_held = {"version": version, "reason": "Nobody came", "no_activity_held": True}
    cancelled = scene.call("POST", f"/activities/{activity}/cancel", host, json=never_held)
    for refused in (moved, cancelled):
        assert refused.status_code == 409, refused.text
        assert refused.json()["error"]["code"] == "VALIDATION_FAILED"
    assert scene.status(activity) == "published"


# --- Attendance ----------------------------------------------------------------------------


def test_attendance_shows_every_record_and_changes_nothing_but_the_audit_log(
    scene: Scene, capsys: pytest.CaptureFixture[str]
) -> None:
    # A name must not be able to move the cursor or hide a line of the owner's terminal.
    host, corrected, pending = scene.person("Hana"), scene.person("Mei\x1b[2J"), scene.person("Wan")
    activity = scene.activity(host, starts=-5 * HOUR)
    seat = scene.book(activity, corrected)
    scene.book(activity, pending)
    roster = f"/activities/{activity}/attendance"
    mark = {"action": "verify", "activity_version": 1, "rsvp_id": str(seat)}
    for change in (
        {"label": "no_show", "label_version": 0},
        {"label": "attended", "label_version": 1, "correction_reason": "Came late"},
    ):
        marked = scene.call("PUT", roster, host, json=mark | change)
        assert marked.status_code == 200, marked.text
    before = scene.sql("SELECT * FROM attendance_labels ORDER BY label_version")

    assert scene.run("attendance", scene.slug(activity)) == cli.DONE
    shown = capsys.readouterr().out
    by = f"organiser by Hana (@{scene.username(host)})"
    assert f"Mei [2J (@{scene.username(corrected)}): attended" in shown and "\x1b" not in shown
    assert f"no_show, {by}\n" in shown
    assert f'attended, {by}, reason "Came late"' in shown
    assert f"Wan (@{scene.username(pending)}): pending" in shown
    assert scene.sql("SELECT * FROM attendance_labels ORDER BY label_version") == before
    assert scene.audit() == [("attendance.view", activity, {"people": 2})]
