"""Email and in-app notifications for web users (T-W5.01, ADR 0022)."""

import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from secrets import token_urlsafe
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine, get_session
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.integrations import expo_push, smtp
from gatherx.main import app
from gatherx.modules.activities import service as activities_service
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.notifications import repository as notification_repository
from gatherx.modules.notifications import service, templates
from gatherx.modules.notifications.models import Notification
from gatherx.modules.notifications.rules import RULES
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import repository as rsvp_repository
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users import service as users_service
from gatherx.modules.users.models import ConsentRecord, User
from gatherx.outbox import service as outbox_service
from gatherx.outbox.repository import MAX_ATTEMPTS
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("GATHERX_RUN_INTEGRATION") != "1", reason="Requires migrated PostgreSQL"
    ),
]

MAILPIT = os.environ.get("MAILPIT_API_URL", "http://127.0.0.1:8025")
_REAL_SEND = smtp.send
ADDRESS = "7 Jalan Rahsia, Secret Court"
POINT = "SRID=4326;POINT(101.654321 3.123456)"
ORIGIN = "http://localhost:5173"
NOW = datetime.now(UTC)
DEVICE = (
    "INSERT INTO device_tokens (id, user_id, expo_token, push_capable, generation, last_seen_at)"
    " VALUES (gen_random_uuid(), :user, :token, true, 1, now())"
)


@dataclass
class Setup:
    db: Connection
    client: TestClient
    guest: UUID
    host: UUID
    activity: UUID
    rsvp: UUID
    slug: str
    sent: list[EmailMessage]
    secret: str

    def headers(self, user: UUID) -> dict[str, str]:
        token = issue_access_token(user, self.secret, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def event(
        self, status: str, reason: str, *, version: int = 1, event_id: UUID | None = None
    ) -> UUID:
        event_id = event_id or uuid4()
        service.enqueue_rsvp_update(
            event_id,
            {
                "user_id": str(self.guest),
                "activity_id": str(self.activity),
                "rsvp_id": str(self.rsvp),
                "status": status,
                "reason": reason,
                "version": version,
            },
            "channels-fixture",
        )
        return event_id

    def rows(self, channel: str | None = None, kind: str | None = None) -> list[Notification]:
        statement = select(Notification).where(Notification.user_id == self.guest)
        if channel:
            statement = statement.where(Notification.channel == channel)
        if kind:
            statement = statement.where(Notification.kind == kind)
        with Session(bind=self.db, join_transaction_mode="create_savepoint") as session:
            return list(
                session.scalars(statement.order_by(Notification.created_at, Notification.id))
            )

    def drain(self) -> int:
        return dispatch.drain_notifications()

    def drain_all(self) -> int:
        total = 0
        while count := self.drain():
            total += count
        return total

    def status(self, row: Notification) -> tuple[str, str | None]:
        found = self.db.execute(
            text("SELECT status, last_error FROM notifications WHERE id = :id"), {"id": row.id}
        ).one()
        return found.status, found.last_error

    def sql(self, statement: str, **values: object) -> None:
        self.db.execute(text(statement), values)


@pytest.fixture
def setup(monkeypatch: pytest.MonkeyPatch) -> Iterator[Setup]:
    guest, host = uuid4(), uuid4()
    venue, activity, rsvp = uuid4(), uuid4(), uuid4()
    secret = token_urlsafe(48)
    interval = Range(NOW + timedelta(hours=23), NOW + timedelta(hours=24))
    sent: list[EmailMessage] = []
    with get_engine().connect() as db:
        transaction = db.begin()
        for table in ("outbox_events", "scheduled_tasks"):
            db.execute(text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)"))
        with Session(bind=db, join_transaction_mode="create_savepoint") as session, session.begin():
            session.add_all(
                [
                    User(
                        id=id_,
                        email=f"{id_.hex}@example.com",
                        password_hash="fixture",
                        display_name="Channels fixture",
                        email_verified_at=NOW,
                    )
                    for id_ in (guest, host)
                ]
            )
            category = session.scalars(select(Category.id).where(Category.code == "sports")).one()
            area = session.scalars(
                select(Region.id).where(Region.code == "my-kl-city-centre")
            ).one()
            session.add(
                Venue(id=venue, name="Secret Court", address=ADDRESS, area_id=area, location=POINT)
            )
            session.flush()
            row = Activity(
                id=activity,
                organiser_id=host,
                category_id=category,
                venue_id=venue,
                time_range=interval,
                title="Friday futsal",
                description="",
                min_players=1,
                max_players=4,
                waitlist_capacity=2,
                fee_minor_units=0,
                status="published",
            )
            session.add(row)
            session.flush()
            slug = row.public_slug
            session.add(
                Rsvp(
                    id=rsvp,
                    user_id=guest,
                    activity_id=activity,
                    status="confirmed",
                    time_range=interval,
                    confirmed_at=NOW,
                )
            )

        def get_test_session() -> Iterator[Session]:
            with Session(bind=db, join_transaction_mode="create_savepoint") as session:
                yield session

        monkeypatch.setitem(app.dependency_overrides, get_session, get_test_session)
        monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
        monkeypatch.setattr(service, "get_engine", lambda: db)
        monkeypatch.setattr(outbox_service, "get_engine", lambda: db)
        monkeypatch.setattr(smtp, "send", sent.append)
        monkeypatch.setattr(dispatch, "publish_activity_event", lambda _claim: None)
        monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
        get_settings.cache_clear()
        try:
            with TestClient(app) as client:
                yield Setup(db, client, guest, host, activity, rsvp, slug, sent, secret)
        finally:
            transaction.rollback()
            get_settings.cache_clear()


def _push_spy(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    pushed: list[str] = []

    def send(_token: str, *, body: str, ttl: int) -> str:
        assert ttl > 0
        pushed.append(body)
        return "ticket"

    # Two kinds can share a text, so the text is the kind here.
    monkeypatch.setattr(templates, "push_text", lambda kind, _locale: kind)
    monkeypatch.setattr(expo_push, "send", send)
    return pushed


def _body(message: EmailMessage) -> str:
    part = message.get_body(("plain",))
    assert part is not None
    content = part.get_content()
    assert isinstance(content, str)
    return content


def test_a_join_is_told_in_the_app_only_also_on_a_phone(setup: Setup) -> None:
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[join]")
    setup.event("confirmed", "join")
    (row,) = setup.rows()
    assert (row.kind, row.channel) == ("rsvp_confirmed", "in_app")
    # An in-app row is delivered when it is made and has nothing to send.
    assert row.status == "delivered" and row.device_id is None
    assert setup.db.scalars(text("SELECT event_type FROM outbox_events")).all() == [
        "notification.created"
    ]


@pytest.mark.parametrize(
    ("kind", "channels"),
    [
        ("rsvp_confirmed", ["in_app"]),
        ("rsvp_offer", ["in_app", "push"]),
        ("rsvp_changed", ["in_app", "push"]),
        ("venue_changed", ["in_app", "push"]),
        ("rsvp_removed", ["in_app", "push"]),
        ("activity_cancelled", ["in_app", "push"]),
        ("t2_standard", ["in_app", "push"]),
        ("t24_standard", ["email", "in_app", "push"]),
        ("user_reminder", ["email", "in_app", "push"]),
    ],
)
def test_inv24_only_the_day_before_and_a_chosen_reminder_make_an_email_row(
    setup: Setup, kind: str, channels: list[str]
) -> None:
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[kinds]")
    events = {
        "rsvp_confirmed": ("confirmed", "join"),
        "rsvp_offer": ("offered", "offer"),
        "rsvp_changed": ("confirmed", "time_changed"),
        "venue_changed": ("confirmed", "venue_changed"),
        "rsvp_removed": ("withdrawn", "removed_by_host"),
        "activity_cancelled": ("withdrawn", "withdraw"),
    }
    if kind in events:
        setup.event(*events[kind])
    else:
        if kind == "user_reminder":
            _chosen_reminder(setup)
        elif kind == "t2_standard":
            _soon(setup)
        _reminder(setup, kind)
    rows = setup.rows()
    assert {row.kind for row in rows} == {kind}
    assert sorted(row.channel for row in rows) == channels


def test_a_reminder_is_emailed_and_pushed_and_each_drain_sends_its_own_channel(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[channels]")
    pushed = _push_spy(monkeypatch)
    _reminder(setup)
    assert sorted(row.channel for row in setup.rows()) == ["email", "in_app", "push"]
    assert dispatch.drain_push() == 1 and pushed == ["t24_standard"]
    assert setup.sent == []
    assert setup.drain() == 1 and len(setup.sent) == 1
    # The generic drain leaves both delivery events alone; it publishes only the in-app row's
    # `notification.created` (T-W5.02).
    assert dispatch.drain_outbox() == 1
    assert dispatch.drain_outbox() == 0


def test_the_same_reminder_job_twice_makes_each_row_once(setup: Setup) -> None:
    job = uuid4()
    for _ in range(2):
        service.enqueue_reminder(
            job, setup.activity, setup.rsvp, 1, "t24_standard", "req", schedule_version=1
        )
    assert sorted(row.channel for row in setup.rows()) == ["email", "in_app"]
    assert setup.drain() == 1 and setup.drain() == 0
    assert len(setup.sent) == 1
    assert setup.status(setup.rows("email")[0]) == ("provider_accepted", None)


@pytest.mark.parametrize(
    "kind",
    [
        "rsvp_confirmed",
        "rsvp_offer",
        "rsvp_changed",
        "venue_changed",
        "rsvp_removed",
        "activity_cancelled",
        "t2_standard",
    ],
)
def test_an_email_queued_before_its_kind_stopped_is_cancelled_and_the_next_one_is_sent(
    setup: Setup, kind: str
) -> None:
    """What the deployment finds in the queue (owner, 2026-12-30)."""
    with (
        Session(bind=setup.db, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        old = notification_repository.add(
            session,
            user_id=setup.guest,
            activity_id=setup.activity,
            rsvp_id=setup.rsvp,
            kind=kind,
            channel="email",
            key=f"queued-before:{kind}",
            request_id="channels-fixture",
            rsvp_version=1,
        )
    assert old is not None
    _reminder(setup)
    assert setup.drain_all() == 2
    (row,) = setup.rows("email", kind)
    assert setup.status(row) == ("cancelled", "email_retired")
    (next_one,) = setup.rows("email", "t24_standard")
    assert setup.status(next_one) == ("provider_accepted", None)
    assert [message["Message-ID"] for message in setup.sent] == [f"<{next_one.id}@localhost>"]


def test_updates_that_call_for_no_notification_make_nothing(setup: Setup) -> None:
    for status, reason in [
        ("waitlisted", "join"),
        ("cancelled", "cancel"),
        ("confirmed", "host_plays"),
    ]:
        setup.event(status, reason)
    assert setup.rows() == []


@pytest.mark.parametrize(
    ("locale", "subject"),
    [
        (None, "Tomorrow: Friday futsal"),
        ("en", "Tomorrow: Friday futsal"),
        ("zh-CN", "明天的活动：Friday futsal"),
        ("ms", "Esok: Friday futsal"),
    ],
)
def test_the_email_is_in_the_users_language_with_a_stable_message_id(
    setup: Setup, locale: str | None, subject: str
) -> None:
    if locale:
        setup.sql(
            "INSERT INTO user_settings (user_id, locale) VALUES (:user, :locale)",
            user=setup.guest,
            locale=locale,
        )
    _reminder(setup)
    (row,) = setup.rows("email")
    assert setup.drain() == 1
    (message,) = setup.sent
    assert message["Subject"] == subject
    assert message["To"] == f"{setup.guest.hex}@example.com"
    assert message["Message-ID"] == f"<{row.id}@localhost>"
    assert f"{ORIGIN}/a/{setup.slug}" in _body(message)
    assert "(UTC+8)" in _body(message)


def test_no_email_carries_the_address_coordinates_or_a_cancellation_reason(
    setup: Setup,
) -> None:
    setup.sql("UPDATE activities SET cancellation_reason = 'Burst pipe at the court'")
    with Session(bind=setup.db, join_transaction_mode="create_savepoint") as session:
        contact = users_service.notice_contact(session, setup.guest)
        activity = activities_service.notice_activity(session, setup.activity)
    assert contact is not None and activity is not None
    messages = []
    for kind, rule in RULES.items():
        if "email" not in rule.channels:
            continue
        row = Notification(
            id=uuid4(), user_id=setup.guest, activity_id=setup.activity, kind=kind, channel="email"
        )
        messages.append(service.email_message(row, rule, contact, activity))
    assert len(messages) == 2
    forbidden = [ADDRESS, "Jalan Rahsia", "Secret Court", "101.654321", "3.123456", "Burst pipe"]
    for message in messages:
        assert list(message.iter_attachments()) == []
        whole = message.as_string() + _body(message)
        for word in forbidden:
            assert word not in whole, (message["Subject"], word)


def test_turning_optional_emails_off_stops_only_the_chosen_reminder(setup: Setup) -> None:
    setup.sql(
        "INSERT INTO user_settings (user_id, email_notifications) VALUES (:user, false)",
        user=setup.guest,
    )
    _reminder(setup)
    assert setup.drain_all() == 1 and len(setup.sent) == 1
    _chosen_reminder(setup)
    _reminder(setup, "user_reminder")
    assert setup.drain_all() == 1 and len(setup.sent) == 1
    (chosen,) = setup.rows("email", "user_reminder")
    # Every attempt is logged, including the one the setting stopped (INV-24).
    assert setup.status(chosen) == ("cancelled", "email_opt_out")
    (standard,) = setup.rows("email", "t24_standard")
    assert setup.status(standard) == ("provider_accepted", None)
    assert len(setup.rows("in_app")) == 2


def test_the_setting_is_read_when_sending_not_when_the_row_was_made(setup: Setup) -> None:
    _chosen_reminder(setup)
    _reminder(setup, "user_reminder")
    setup.sql(
        "INSERT INTO user_settings (user_id, email_notifications) VALUES (:user, false)",
        user=setup.guest,
    )
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email")[0]) == ("cancelled", "email_opt_out")


def test_an_unverified_address_or_an_inactive_account_gets_no_email(setup: Setup) -> None:
    setup.sql("UPDATE users SET email_verified_at = NULL WHERE id = :id", id=setup.guest)
    _reminder(setup)
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email")[0]) == ("cancelled", "email_unverified")
    setup.sql("UPDATE users SET email_verified_at = now() WHERE id = :id", id=setup.guest)
    _reminder(setup)
    setup.sql("UPDATE users SET account_status = 'disabled' WHERE id = :id", id=setup.guest)
    assert setup.drain() == 1 and setup.sent == []
    # Both rows were made in one transaction, so their order is not fixed.
    assert sorted(setup.status(row) for row in setup.rows("email")) == [
        ("cancelled", "email_unverified"),
        ("cancelled", "no_recipient"),
    ]
    # From then on no row is made for the account either.
    made = len(setup.rows())
    _reminder(setup)
    assert len(setup.rows()) == made


def _reminder(setup: Setup, kind: str = "t24_standard", schedule_version: int = 1) -> None:
    service.enqueue_reminder(
        uuid4(),
        setup.activity,
        setup.rsvp,
        1,
        kind,
        "req",
        schedule_version=schedule_version,
        offset_minutes=180 if kind == "user_reminder" else None,
    )


def _chosen_reminder(setup: Setup) -> None:
    setup.sql(
        "UPDATE activities SET time_range = tstzrange(now() + interval '90 minutes',"
        " now() + interval '150 minutes') WHERE id = :id",
        id=setup.activity,
    )
    setup.sql(
        "INSERT INTO rsvp_reminders VALUES (:rsvp, 180)",
        rsvp=setup.rsvp,
    )


def _soon(setup: Setup) -> None:
    """Inside the window of the 2 h reminder."""
    setup.sql(
        "UPDATE activities SET time_range = tstzrange(now() + interval '90 minutes',"
        " now() + interval '150 minutes') WHERE id = :id",
        id=setup.activity,
    )


def _clear_choice(setup: Setup) -> None:
    setup.sql("DELETE FROM rsvp_reminders WHERE rsvp_id = :rsvp", rsvp=setup.rsvp)


def test_a_current_reminder_is_sent_by_email_and_made_in_app(setup: Setup) -> None:
    _reminder(setup)
    assert [row.kind for row in setup.rows("in_app")] == ["t24_standard"]
    assert setup.drain() == 1 and len(setup.sent) == 1
    row = setup.rows("email")[0]
    assert (row.rsvp_version, row.schedule_version) == (1, 1)


def _change_time(setup: Setup) -> None:
    setup.sql(
        "UPDATE activities SET schedule_version = 2, time_range = tstzrange("
        "now() + interval '40 hours', now() + interval '41 hours') WHERE id = :id",
        id=setup.activity,
    )


def _change_venue(setup: Setup) -> None:
    setup.sql("UPDATE activities SET schedule_version = 2 WHERE id = :id", id=setup.activity)


def _leave(setup: Setup) -> None:
    setup.sql("UPDATE rsvps SET status = 'cancelled', version = 2 WHERE id = :id", id=setup.rsvp)


def _removed(setup: Setup) -> None:
    setup.sql("UPDATE rsvps SET status = 'withdrawn', version = 2 WHERE id = :id", id=setup.rsvp)


def _cancel_activity(setup: Setup) -> None:
    setup.sql("UPDATE activities SET status = 'cancelled' WHERE id = :id", id=setup.activity)


def _seat_lapsed(setup: Setup) -> None:
    setup.sql("UPDATE rsvps SET status = 'expired', version = 2 WHERE id = :id", id=setup.rsvp)


def _started(setup: Setup) -> None:
    setup.sql(
        "UPDATE activities SET time_range = tstzrange(now() - interval '5 minutes',"
        " now() + interval '55 minutes') WHERE id = :id",
        id=setup.activity,
    )


@pytest.mark.parametrize("kind", ["t24_standard", "t2_standard", "user_reminder"])
@pytest.mark.parametrize(
    "change",
    [_change_time, _change_venue, _leave, _removed, _cancel_activity, _seat_lapsed, _started],
    ids=lambda change: change.__name__.strip("_"),
)
def test_a_reminder_made_before_a_change_is_not_sent_after_it(
    setup: Setup, kind: str, change: Callable[[Setup], None], monkeypatch: pytest.MonkeyPatch
) -> None:
    if kind == "user_reminder":
        _chosen_reminder(setup)
    elif kind == "t2_standard":
        _soon(setup)
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[stale]")
    pushed = _push_spy(monkeypatch)
    _reminder(setup, kind)
    emails = [] if kind == "t2_standard" else [kind]
    assert [row.kind for row in setup.rows("email")] == emails
    change(setup)
    assert dispatch.drain_push() == 1 and pushed == []
    assert setup.drain_all() == len(emails)
    assert setup.sent == []
    for row in [*setup.rows("push"), *setup.rows("email")]:
        assert setup.status(row) == ("cancelled", "stale")


@pytest.mark.parametrize(
    "change", [_change_time, _change_venue], ids=lambda c: c.__name__.strip("_")
)
def test_a_reminder_job_that_fires_for_an_old_schedule_makes_nothing(
    setup: Setup, change: Callable[[Setup], None]
) -> None:
    change(setup)
    # The job was made for schedule version 1; the activity is on version 2 now.
    _reminder(setup, schedule_version=1)
    assert setup.rows() == []


def test_a_reminder_job_for_a_left_or_cancelled_booking_makes_nothing(setup: Setup) -> None:
    _leave(setup)
    _reminder(setup)
    setup.sql("UPDATE rsvps SET status = 'confirmed', version = 1 WHERE id = :id", id=setup.rsvp)
    _cancel_activity(setup)
    _reminder(setup)
    assert setup.rows() == []


def test_an_offer_that_was_taken_up_or_lapsed_is_not_pushed(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[offer]")
    pushed = _push_spy(monkeypatch)
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 2,"
        " offer_expires_at = now() + interval '1 hour' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=2)
    setup.sql("UPDATE rsvps SET status = 'confirmed', version = 3 WHERE id = :id", id=setup.rsvp)
    assert dispatch.drain_push() == 1 and pushed == []
    assert setup.status(setup.rows("push")[0]) == ("cancelled", "stale")
    # Past its deadline an offer is not held, even before the worker marks it expired.
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 4,"
        " offer_expires_at = now() - interval '1 minute' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=4)
    assert dispatch.drain_push() == 1 and pushed == []


def test_a_failed_send_retries_with_the_same_message_id(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    _reminder(setup)
    (row,) = setup.rows("email")
    attempts: list[EmailMessage] = []

    def fail(message: EmailMessage) -> None:
        attempts.append(message)
        raise smtp.MailError("OSError")

    monkeypatch.setattr(smtp, "send", fail)
    with pytest.raises(smtp.MailError):
        service.send_email(row.id, 1)
    assert setup.status(row) == ("queued", "OSError")
    monkeypatch.setattr(smtp, "send", setup.sent.append)
    service.send_email(row.id, 2)
    assert setup.status(row) == ("provider_accepted", None)
    assert attempts[0]["Message-ID"] == setup.sent[0]["Message-ID"] == f"<{row.id}@localhost>"
    # A delivered row is never sent again.
    service.send_email(row.id, 3)
    assert len(setup.sent) == 1


def test_a_send_that_keeps_failing_ends_failed_at_the_attempt_limit(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    _reminder(setup)
    (row,) = setup.rows("email")

    def fail(_message: EmailMessage) -> None:
        raise smtp.MailError("SMTPServerDisconnected")

    monkeypatch.setattr(smtp, "send", fail)
    service.send_email(row.id, MAX_ATTEMPTS)
    assert setup.status(row) == ("failed", "SMTPServerDisconnected")


def test_a_message_the_server_accepted_can_be_sent_again_if_its_status_was_lost(
    setup: Setup,
) -> None:
    """At least once (ADR 0022): accepted by SMTP, status not written, retried: one more copy."""
    _reminder(setup)
    (row,) = setup.rows("email")
    service.send_email(row.id, 1)
    setup.sql("UPDATE notifications SET status = 'queued', attempts = 0 WHERE id = :id", id=row.id)
    service.send_email(row.id, 2)
    assert len(setup.sent) == 2
    assert {message["Message-ID"] for message in setup.sent} == {f"<{row.id}@localhost>"}


def test_the_email_setting_is_served_and_changed_through_the_settings_api(setup: Setup) -> None:
    url = "/api/v1/users/me/settings"
    headers = setup.headers(setup.guest)
    assert setup.client.get(url, headers=headers).json()["email_notifications"] is True
    changed = setup.client.patch(url, headers=headers, json={"email_notifications": False})
    assert changed.status_code == 200
    assert changed.json() == {
        "locale": "en",
        "theme": "system",
        "email_notifications": False,
        "push_notifications": True,
        "extra_reminder_offsets": [],
        "profile_visibility": "everyone",
        "browse_region_id": None,
    }
    other = setup.client.get(url, headers=setup.headers(setup.host)).json()
    assert other["email_notifications"] is True
    setup.client.patch(url, headers=headers, json={"theme": "dark"})
    assert setup.client.get(url, headers=headers).json()["email_notifications"] is False


def test_the_push_setting_is_served_and_changed_through_the_settings_api(setup: Setup) -> None:
    url = "/api/v1/users/me/settings"
    headers = setup.headers(setup.guest)
    assert setup.client.get(url, headers=headers).json()["push_notifications"] is True
    changed = setup.client.patch(url, headers=headers, json={"push_notifications": False})
    assert changed.status_code == 200, changed.text
    # The other switch, and the other person's, stay as they were.
    assert changed.json()["push_notifications"] is False
    assert changed.json()["email_notifications"] is True
    other = setup.client.get(url, headers=setup.headers(setup.host)).json()
    assert other["push_notifications"] is True
    setup.client.patch(url, headers=headers, json={"theme": "dark"})
    assert setup.client.get(url, headers=headers).json()["push_notifications"] is False


def _register(setup: Setup, email: str, **extra: str) -> int:
    body = {"email": email, "password": token_urlsafe(24), "display_name": "Locale", **extra}
    return int(setup.client.post("/api/v1/auth/register", json=body).status_code)


def _saved_locale(setup: Setup, email: str) -> str | None:
    found = setup.db.scalar(
        text(
            "SELECT s.locale FROM user_settings s JOIN users u ON u.id = s.user_id"
            " WHERE u.email = :email"
        ),
        {"email": email},
    )
    return None if found is None else str(found)


def test_the_language_sent_at_sign_up_is_saved_for_the_first_emails(setup: Setup) -> None:
    email = f"{uuid4().hex}@example.com"
    assert _register(setup, email, locale="ms") == 202
    assert _saved_locale(setup, email) == "ms"
    # Signing up again with the same address changes nothing and reveals nothing.
    assert _register(setup, email, locale="zh-CN") == 202
    assert _saved_locale(setup, email) == "ms"
    plain = f"{uuid4().hex}@example.com"
    assert _register(setup, plain) == 202
    assert _saved_locale(setup, plain) is None
    assert _register(setup, f"{uuid4().hex}@example.com", locale="fr") == 422


def test_a_venue_change_event_has_its_own_key_and_does_not_change_the_rsvp_version(
    setup: Setup,
) -> None:
    with (
        Session(bind=setup.db, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        row = session.get_one(Rsvp, setup.rsvp)
        for version in (2, 3):
            rsvp_repository.enqueue_update(
                session, row, "req", "venue_changed", schedule_version=version
            )
        rsvp_repository.enqueue_update(session, row, "req", "join")
    keys = setup.db.scalars(text("SELECT idempotency_key FROM outbox_events")).all()
    assert len(keys) == 3 and sum("venue_changed" in key for key in keys) == 2
    assert (
        setup.db.scalar(text("SELECT version FROM rsvps WHERE id = :id"), {"id": setup.rsvp}) == 1
    )


def _old_rows(setup: Setup, ended_days_ago: int) -> UUID:
    """An activity that ended `ended_days_ago` days ago, with one row per user and channel."""
    activity = uuid4()
    end = NOW - timedelta(days=ended_days_ago)
    category = setup.db.scalar(text("SELECT id FROM categories WHERE code = 'sports'"))
    venue = setup.db.scalar(
        text("SELECT venue_id FROM activities WHERE id = :id"), {"id": setup.activity}
    )
    with (
        Session(bind=setup.db, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        session.add(
            Activity(
                id=activity,
                organiser_id=setup.host,
                category_id=category,
                venue_id=venue,
                time_range=Range(end - timedelta(hours=1), end),
                title="Old",
                description="",
                min_players=1,
                max_players=4,
                waitlist_capacity=0,
                fee_minor_units=0,
                status="completed",
            )
        )
        session.flush()
        for user in (setup.guest, setup.host):
            for channel in ("email", "in_app"):
                row = uuid4()
                session.add(
                    Notification(
                        id=row,
                        user_id=user,
                        activity_id=activity,
                        kind="t24_standard",
                        channel=channel,
                        idempotency_key=f"old:{row}",
                        status="provider_accepted" if channel == "email" else "delivered",
                        rsvp_version=1,
                    )
                )
    return activity


def _consent(setup: Setup, user: UUID) -> None:
    with (
        Session(bind=setup.db, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        session.add(
            ConsentRecord(id=uuid4(), user_id=user, consent_type="research", consent_version="t")
        )


def _count(setup: Setup, activity: UUID, user: UUID | None = None) -> int:
    where = "activity_id = :activity" + (" AND user_id = :user" if user else "")
    found = setup.db.scalar(
        text(f"SELECT count(*) FROM notifications WHERE {where}"),
        {"activity": activity, "user": user},
    )
    return int(found or 0)


def test_retention_deletes_old_rows_and_keeps_a_snapshot_only_for_research_consent(
    setup: Setup,
) -> None:
    old, recent = _old_rows(setup, 100), _old_rows(setup, 30)
    _consent(setup, setup.guest)
    with Session(bind=setup.db, join_transaction_mode="create_savepoint") as session:
        assert service.purge(session, NOW) == 4
    # The host never consented: deleted. The guest consented: kept as a snapshot.
    assert _count(setup, old, setup.host) == 0
    assert _count(setup, old, setup.guest) == 2
    kept = setup.db.execute(
        text(
            "SELECT kind, status, research_snapshot_at FROM notifications"
            " WHERE activity_id = :a AND channel = 'email'"
        ),
        {"a": old},
    ).one()
    assert (kept.kind, kept.status) == ("t24_standard", "provider_accepted")
    assert kept.research_snapshot_at is not None
    # Inside the 90 days nothing changes, and a second run finds nothing more.
    assert _count(setup, recent) == 4
    with Session(bind=setup.db, join_transaction_mode="create_savepoint") as session:
        assert service.purge(session, NOW) == 0
    assert _count(setup, old) == 2


def test_withdrawing_research_consent_deletes_the_snapshots_and_nothing_else(
    setup: Setup,
) -> None:
    old, recent = _old_rows(setup, 100), _old_rows(setup, 10)
    _consent(setup, setup.guest)
    with Session(bind=setup.db, join_transaction_mode="create_savepoint") as session:
        service.purge(session, NOW)
    assert _count(setup, old, setup.guest) == 2
    with (
        Session(bind=setup.db, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        app.state.consent_hooks.research_withdrawn(session, setup.guest)
    assert _count(setup, old) == 0
    # Working records inside retention are not research data and stay.
    assert _count(setup, recent, setup.guest) == 2


def test_a_reminder_reaches_mailpit(setup: Setup, monkeypatch: pytest.MonkeyPatch) -> None:
    """The real SMTP adapter and a real server: subject and text arrive, with no attachment."""
    monkeypatch.setattr(smtp, "send", _REAL_SEND)
    setup.sql("INSERT INTO user_settings (user_id, locale) VALUES (:u, 'zh-CN')", u=setup.guest)
    _reminder(setup)
    assert setup.drain() == 1
    address = f"{setup.guest.hex}@example.com"
    with httpx.Client(base_url=MAILPIT, timeout=5) as mailpit:
        found = mailpit.get("/api/v1/search", params={"query": f"to:{address}"}).json()
        assert found["messages_count"] == 1
        message = mailpit.get(f"/api/v1/message/{found['messages'][0]['ID']}").json()
        mailpit.request("DELETE", "/api/v1/messages", json={"IDs": [message["ID"]]})
    assert message["Subject"] == "明天的活动：Friday futsal"
    assert f"/a/{setup.slug}" in message["Text"]
    assert not message["Attachments"]
    for word in (ADDRESS, "101.654321"):
        assert word not in message["Text"]


# Notification center (T-W5.02) ------------------------------------------------------------------

INBOX = "/api/v1/notifications"


def _created_events(setup: Setup) -> list[dict[str, str]]:
    return list(
        setup.db.scalars(
            text(
                "SELECT payload FROM outbox_events WHERE event_type = 'notification.created'"
                " ORDER BY created_at, id"
            )
        )
    )


def _inbox(
    setup: Setup, user: UUID | None = None, params: dict[str, Any] | None = None
) -> dict[str, Any]:
    found = setup.client.get(INBOX, headers=setup.headers(user or setup.guest), params=params)
    assert found.status_code == 200, found.text
    assert found.headers["cache-control"] == "no-store"
    return dict(found.json())


def _cookie_headers(setup: Setup, user: UUID) -> dict[str, str]:
    from http.cookies import SimpleCookie

    from fastapi import Response

    from gatherx.core.web_session import CSRF_COOKIE, CSRF_HEADER, set_session

    response = Response()
    set_session(
        response,
        issue_access_token(user, setup.secret, datetime.now(UTC)),
        token_urlsafe(32),
        900,
        setup.secret,
    )
    cookies: SimpleCookie = SimpleCookie()
    for name, value in response.raw_headers:
        if name == b"set-cookie":
            cookies.load(value.decode())
    return {
        "Cookie": "; ".join(f"{name}={item.value}" for name, item in cookies.items()),
        "Origin": ORIGIN,
        "X-GatherX-Client": "web",
        CSRF_HEADER: cookies[CSRF_COOKIE].value,
    }


def test_each_new_in_app_row_queues_one_notification_created_and_a_repeat_queues_none(
    setup: Setup,
) -> None:
    event = setup.event("confirmed", "join")
    setup.event("confirmed", "join", event_id=event)
    (row,) = setup.rows("in_app")
    assert _created_events(setup) == [
        {
            "activity_id": str(setup.activity),
            "notification_id": str(row.id),
            "user_id": str(setup.guest),
        }
    ]
    # A reminder job that runs twice (the same job id) makes one row and one event as well.
    job = uuid4()
    for _ in range(2):
        service.enqueue_reminder(
            job, setup.activity, setup.rsvp, 1, "t24_standard", "req", schedule_version=1
        )
    assert len(setup.rows("in_app", "t24_standard")) == 1
    assert len(_created_events(setup)) == 2


def test_notification_created_is_published_only_by_the_dispatcher_after_the_commit(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    published: list[str] = []
    monkeypatch.setattr(
        dispatch, "publish_activity_event", lambda claim: published.append(claim.kind)
    )
    # A transaction that rolls back leaves no row and no event.
    with Session(bind=setup.db, join_transaction_mode="create_savepoint") as session:
        session.begin()
        service._enqueue_for_user(
            session, setup.guest, setup.activity, setup.rsvp, uuid4(), "rsvp_expired", "req"
        )
        session.rollback()
    assert setup.rows("in_app") == [] and _created_events(setup) == []
    # A committed row is queued, and nothing reaches Redis until the outbox is drained.
    setup.event("expired", "expire", version=2)
    assert published == []
    assert dispatch.drain_outbox() == 1
    assert published == ["notification.created"]


def test_the_list_shows_only_the_callers_in_app_rows_newest_first_without_snapshots(
    setup: Setup,
) -> None:
    setup.event("confirmed", "join")
    setup.event("withdrawn", "time_changed", version=2)
    setup.event("expired", "expire", version=3)
    confirmed, changed, expired = (
        setup.rows("in_app", kind) for kind in ("rsvp_confirmed", "rsvp_changed", "rsvp_expired")
    )
    for minutes, rows in ((30, confirmed), (20, changed), (10, expired)):
        setup.sql(
            "UPDATE notifications SET created_at = now() - make_interval(mins => :m)"
            " WHERE id = :id",
            m=minutes,
            id=rows[0].id,
        )
    # A research snapshot is never shown.
    setup.sql(
        "UPDATE notifications SET research_snapshot_at = now() WHERE id = :id", id=changed[0].id
    )
    page = _inbox(setup)
    assert [item["kind"] for item in page["items"]] == ["rsvp_expired", "rsvp_confirmed"]
    assert page["unread_count"] == 2 and page["next_cursor"] is None
    item = page["items"][0]
    assert item["read_at"] is None and item["offer"] is None
    assert item["activity"] == {
        "id": str(setup.activity),
        "public_slug": setup.slug,
        "title": "Friday futsal",
        "starts_at": item["activity"]["starts_at"],
        "status": "published",
    }
    assert set(item) == {"id", "kind", "created_at", "read_at", "activity", "offer"}
    body = setup.client.get(INBOX, headers=setup.headers(setup.guest)).text
    for word in (ADDRESS, "Secret Court", "101.654321", "Channels fixture"):
        assert word not in body
    # The host has none of the guest's notifications.
    assert _inbox(setup, setup.host) == {"items": [], "next_cursor": None, "unread_count": 0}


def test_the_cursor_pages_without_gaps_or_repeats_and_refuses_a_foreign_cursor(
    setup: Setup,
) -> None:
    for version in range(1, 6):
        setup.event("expired", "expire", version=version)
    ids = [row.id for row in setup.rows("in_app")]
    assert len(ids) == 5
    seen: list[str] = []
    cursor = None
    while True:
        params: dict[str, object] = {"limit": 2}
        if cursor:
            params["cursor"] = cursor
        page = _inbox(setup, params=params)
        seen.extend(item["id"] for item in page["items"])
        cursor = page["next_cursor"]
        if cursor is None:
            break
    assert sorted(seen) == sorted(str(id_) for id_ in ids) and len(seen) == len(set(seen))
    for limit in (0, 51):
        assert (
            setup.client.get(
                INBOX, headers=setup.headers(setup.guest), params={"limit": limit}
            ).status_code
            == 422
        )
    # Another user's row as a cursor is refused like an unknown one.
    refused = setup.client.get(
        INBOX, headers=setup.headers(setup.host), params={"cursor": str(ids[0])}
    )
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "VALIDATION_FAILED"


def test_an_offer_row_carries_its_deadline_only_while_the_offer_is_open_to_the_caller(
    setup: Setup,
) -> None:
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 2,"
        " offer_expires_at = now() + interval '1 hour' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=2)
    (item,) = _inbox(setup)["items"]
    assert item["offer"]["rsvp_id"] == str(setup.rsvp) and item["offer"]["version"] == 2
    assert item["offer"]["expires_at"]
    # Past its deadline (before the worker marks it), taken up, or a newer version: no offer.
    for change in (
        "UPDATE rsvps SET offer_expires_at = now() - interval '1 second' WHERE id = :id",
        "UPDATE rsvps SET status = 'confirmed', offer_expires_at = NULL, version = 3"
        " WHERE id = :id",
    ):
        setup.sql(change, id=setup.rsvp)
        (item,) = _inbox(setup)["items"]
        assert item["offer"] is None


def test_opening_marks_one_row_read_once_and_hides_every_other_row(setup: Setup) -> None:
    setup.event("confirmed", "join")
    row = setup.rows("in_app")[0]
    email = uuid4()
    setup.sql(
        "INSERT INTO notifications (id, user_id, activity_id, kind, channel, status,"
        " idempotency_key) VALUES"
        " (:id, :user, :activity, 'activity_cancelled', 'email', 'queued', :key)",
        id=email,
        user=setup.guest,
        activity=setup.activity,
        key=f"email-row:{email}",
    )
    path = f"{INBOX}/{row.id}/opened"
    assert setup.client.post(path, headers=setup.headers(setup.guest)).status_code == 204
    first = _inbox(setup)["items"][0]["read_at"]
    assert first is not None
    assert setup.client.post(path, headers=setup.headers(setup.guest)).status_code == 204
    assert _inbox(setup)["items"][0]["read_at"] == first
    assert _inbox(setup)["unread_count"] == 0
    # Someone else's row, an email row, a snapshot and an unknown id all answer the same 404.
    snapshot = setup.rows("in_app")[0]
    setup.event("expired", "expire", version=2)
    setup.sql(
        "UPDATE notifications SET research_snapshot_at = now() WHERE id = :id", id=snapshot.id
    )
    for user, target in (
        (setup.host, row.id),
        (setup.guest, email),
        (setup.guest, snapshot.id),
        (setup.guest, uuid4()),
    ):
        refused = setup.client.post(f"{INBOX}/{target}/opened", headers=setup.headers(user))
        assert refused.status_code == 404
        assert refused.json()["error"]["code"] == "NOTIFICATION_NOT_FOUND"


def test_a_cookie_session_needs_the_csrf_header_to_mark_read(setup: Setup) -> None:
    setup.event("confirmed", "join")
    path = f"{INBOX}/{setup.rows('in_app')[0].id}/opened"
    headers = _cookie_headers(setup, setup.guest)
    forged = {key: value for key, value in headers.items() if key.lower() != "x-csrf-token"}
    assert setup.client.post(path, headers=forged).status_code == 403
    assert setup.client.post(path, headers=headers).status_code == 204


def test_read_all_marks_only_the_callers_rows_made_up_to_now(setup: Setup) -> None:
    setup.event("confirmed", "join")
    setup.event("expired", "expire", version=2)
    later = setup.rows("in_app", "rsvp_expired")[0]
    # A row the caller has not seen yet (made after the request) stays unread.
    setup.sql(
        "UPDATE notifications SET created_at = now() + interval '1 hour' WHERE id = :id",
        id=later.id,
    )
    other = uuid4()
    setup.sql(
        "INSERT INTO notifications (id, user_id, activity_id, kind, channel, status,"
        " idempotency_key) VALUES (:id, :user, :activity, 'rsvp_expired', 'in_app', 'delivered',"
        " :key)",
        id=other,
        user=setup.host,
        activity=setup.activity,
        key=f"host-row:{other}",
    )
    done = setup.client.post(f"{INBOX}/read-all", headers=setup.headers(setup.guest))
    assert done.status_code == 200 and done.json() == {"unread_count": 1}
    items = {item["kind"]: item["read_at"] for item in _inbox(setup)["items"]}
    assert items["rsvp_confirmed"] is not None and items["rsvp_expired"] is None
    assert _inbox(setup, setup.host)["unread_count"] == 1


@pytest.mark.parametrize("deselect", [True, False])
def test_user_reminder_email_rechecks_the_selection_and_preference(
    setup: Setup, deselect: bool
) -> None:
    _chosen_reminder(setup)
    reminder_id = uuid4()
    for _ in range(2):
        service.enqueue_reminder(
            reminder_id,
            setup.activity,
            setup.rsvp,
            1,
            "user_reminder",
            "req",
            schedule_version=1,
            offset_minutes=180,
        )
    rows = setup.rows(kind="user_reminder")
    assert sorted((row.channel, row.reminder_offset_minutes) for row in rows) == [
        ("email", 180),
        ("in_app", 180),
    ]
    if deselect:
        _clear_choice(setup)
        _reminder(setup, "user_reminder")
        assert len(setup.rows(kind="user_reminder")) == 2
    else:
        setup.sql(
            "INSERT INTO user_settings (user_id, email_notifications) VALUES (:user, false)",
            user=setup.guest,
        )
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email", "user_reminder")[0]) == (
        "cancelled",
        "stale" if deselect else "email_opt_out",
    )


def test_inbox_reminders_are_filtered_before_pagination(setup: Setup) -> None:
    _chosen_reminder(setup)
    _reminder(setup, "user_reminder")
    _reminder(setup)
    setup.event("confirmed", "join")
    url = "/api/v1/notifications"
    reply = setup.client.get(
        url, headers=setup.headers(setup.guest), params={"limit": 1, "reminders_only": True}
    )
    assert reply.status_code == 200, reply.text
    page = reply.json()
    assert page["unread_count"] == 3
    assert len(page["items"]) == 1 and page["next_cursor"]
    next_page = setup.client.get(
        url,
        headers=setup.headers(setup.guest),
        params={"limit": 1, "reminders_only": True, "cursor": page["next_cursor"]},
    ).json()
    assert {page["items"][0]["kind"], next_page["items"][0]["kind"]} == {
        "user_reminder",
        "t24_standard",
    }
    assert next_page["next_cursor"] is None


def test_user_reminder_runs_through_the_scheduled_worker(setup: Setup) -> None:
    _chosen_reminder(setup)
    setup.sql(
        """
        INSERT INTO scheduled_tasks
            (id, kind, activity_id, rsvp_id, rsvp_version, due_at, idempotency_key)
        VALUES (gen_random_uuid(), 'user_reminder', :activity, :rsvp, 1,
                now() - interval '1 minute', :key)
        """,
        activity=setup.activity,
        rsvp=setup.rsvp,
        key=f"{setup.rsvp}:user_reminder:180:1",
    )
    assert dispatch.drain_scheduled() == 1
    assert dispatch.drain_scheduled() == 0
    assert [row.reminder_offset_minutes for row in setup.rows("in_app", "user_reminder")] == [180]
    assert setup.drain() == 1 and len(setup.sent) == 1
    assert str(setup.sent[0]["Subject"]).startswith("Your reminder:")
