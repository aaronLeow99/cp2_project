"""Email and in-app notifications for web users (T-W5.01, ADR 0022)."""

import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from secrets import token_urlsafe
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
from gatherx.modules.notifications import service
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
            category = session.scalars(select(Category.id).where(Category.code == "futsal")).one()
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
                skill_min=1,
                skill_max=5,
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

    def send(_token: str, *, kind: str) -> str:
        pushed.append(kind)
        return "ticket"

    monkeypatch.setattr(expo_push, "send", send)
    return pushed


def _body(message: EmailMessage) -> str:
    part = message.get_body(("plain",))
    assert part is not None
    content = part.get_content()
    assert isinstance(content, str)
    return content


def _calendar(message: EmailMessage) -> str | None:
    for part in message.iter_attachments():
        if part.get_content_type() == "text/calendar":
            content = part.get_content()
            assert isinstance(content, str)
            return content
    return None


def test_a_join_makes_an_email_and_an_in_app_row_for_a_user_with_no_device(setup: Setup) -> None:
    setup.event("confirmed", "join")
    emails, in_app = setup.rows("email"), setup.rows("in_app")
    assert [row.kind for row in emails] == [row.kind for row in in_app] == ["rsvp_confirmed"]
    assert emails[0].device_id is None and emails[0].status == "queued"
    # An in-app row is delivered when it is made and has nothing to send.
    assert in_app[0].status == "delivered" and in_app[0].device_id is None
    assert setup.rows("push") == []
    assert setup.db.scalars(text("SELECT event_type FROM outbox_events")).all() == [
        "notification.deliver"
    ]


def test_a_user_with_a_device_also_gets_push_and_each_drain_sends_its_own_channel(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[channels]")
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 2,"
        " offer_expires_at = now() + interval '1 hour' WHERE id = :id",
        id=setup.rsvp,
    )
    pushed = _push_spy(monkeypatch)
    setup.event("offered", "offer", version=2)
    assert sorted(row.channel for row in setup.rows()) == ["email", "in_app", "push"]
    assert dispatch.drain_push() == 1 and pushed == ["rsvp_offer"]
    assert setup.sent == []
    assert setup.drain() == 1 and len(setup.sent) == 1
    # The generic drain leaves both delivery events alone.
    assert dispatch.drain_outbox() == 0


def test_the_same_event_twice_makes_each_row_once(setup: Setup) -> None:
    event = setup.event("confirmed", "join")
    setup.event("confirmed", "join", event_id=event)
    assert sorted(row.channel for row in setup.rows()) == ["email", "in_app"]
    assert setup.drain() == 1 and setup.drain() == 0
    assert len(setup.sent) == 1
    assert setup.status(setup.rows("email")[0]) == ("provider_accepted", None)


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
        (None, "You are in: Friday futsal"),
        ("en", "You are in: Friday futsal"),
        ("zh-CN", "已确认参加：Friday futsal"),
        ("ms", "Anda disahkan: Friday futsal"),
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
    setup.event("confirmed", "join")
    (row,) = setup.rows("email")
    assert setup.drain() == 1
    (message,) = setup.sent
    assert message["Subject"] == subject
    assert message["To"] == f"{setup.guest.hex}@example.com"
    assert message["Message-ID"] == f"<{row.id}@localhost>"
    assert f"{ORIGIN}/a/{setup.slug}" in _body(message)
    assert "(UTC+8)" in _body(message)


def test_the_offer_email_links_to_the_activity_with_the_offer_flag_and_acts_on_nothing(
    setup: Setup,
) -> None:
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 2,"
        " offer_expires_at = now() + interval '1 hour' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=2)
    assert setup.drain() == 1
    body = _body(setup.sent[0])
    assert f"{ORIGIN}/a/{setup.slug}?offer=1" in body
    # No token and no action in the link: opening the page signs in and shows the offer only.
    assert "#" not in body and "token" not in body.lower()
    status = setup.db.scalar(text("SELECT status FROM rsvps WHERE id = :id"), {"id": setup.rsvp})
    assert status == "offered"


def test_no_email_or_calendar_file_carries_the_address_coordinates_or_a_cancellation_reason(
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
        messages.append(
            service.email_message(row, rule, contact, activity, attach_ics=rule.attach_ics)
        )
    assert len(messages) == 8 and sum(_calendar(m) is not None for m in messages) == 2
    forbidden = [ADDRESS, "Jalan Rahsia", "Secret Court", "101.654321", "3.123456", "Burst pipe"]
    for message in messages:
        whole = message.as_string() + _body(message) + (_calendar(message) or "")
        for word in forbidden:
            assert word not in whole, (message["Subject"], word)
        calendar = _calendar(message)
        if calendar is not None:
            for field in ("LOCATION", "GEO", "DESCRIPTION", "ATTENDEE", "ORGANIZER"):
                assert f"\r\n{field}" not in calendar


def test_the_confirmation_attaches_a_calendar_file_whose_sequence_follows_the_schedule(
    setup: Setup,
) -> None:
    setup.event("confirmed", "join")
    assert setup.drain() == 1
    first = _calendar(setup.sent[0])
    assert first is not None
    assert f"UID:{setup.activity}@localhost" in first and "SEQUENCE:1" in first
    assert f"URL:{ORIGIN}/a/{setup.slug}" in first and "SUMMARY:Friday futsal" in first
    attachment = next(setup.sent[0].iter_attachments())
    assert attachment.get_filename() == "gatherx.ics"
    assert attachment.get_content_type() == "text/calendar"
    # A time change sends a new file: the same UID, the schedule version as the sequence.
    setup.sql(
        "UPDATE activities SET schedule_version = 2, time_range = tstzrange("
        "now() + interval '30 hours', now() + interval '31 hours') WHERE id = :id",
        id=setup.activity,
    )
    setup.event("confirmed", "time_changed", version=2)
    assert setup.drain() == 1
    second = _calendar(setup.sent[1])
    assert second is not None
    assert f"UID:{setup.activity}@localhost" in second and "SEQUENCE:2" in second
    assert second != first


def test_a_time_change_that_took_the_seat_away_sends_no_calendar_file(setup: Setup) -> None:
    setup.sql("UPDATE rsvps SET status = 'withdrawn', version = 2 WHERE id = :id", id=setup.rsvp)
    setup.event("withdrawn", "time_changed", version=2)
    assert setup.drain() == 1
    assert _calendar(setup.sent[0]) is None


def test_the_email_setting_stops_only_the_booking_confirmation(setup: Setup) -> None:
    setup.sql(
        "INSERT INTO user_settings (user_id, email_notifications) VALUES (:user, false)",
        user=setup.guest,
    )
    setup.event("confirmed", "join")
    for status, reason in [
        ("confirmed", "time_changed"),
        ("confirmed", "venue_changed"),
        ("withdrawn", "removed_by_host"),
        ("withdrawn", "withdraw"),
    ]:
        setup.event(status, reason)
    _reminder(setup)
    assert setup.drain_all() == 6
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 2,"
        " offer_expires_at = now() + interval '1 hour' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=2)
    assert setup.drain_all() == 1
    assert len(setup.sent) == 6
    (confirmation,) = setup.rows("email", "rsvp_confirmed")
    assert setup.status(confirmation) == ("cancelled", "email_opt_out")
    # Every attempt is logged, including the one the setting stopped (INV-24), and the in-app
    # notice is made for all of them.
    assert len(setup.rows("email")) == 7 and len(setup.rows("in_app")) == 7


def test_the_setting_is_read_when_sending_not_when_the_row_was_made(setup: Setup) -> None:
    setup.event("confirmed", "join")
    setup.sql(
        "INSERT INTO user_settings (user_id, email_notifications) VALUES (:user, false)",
        user=setup.guest,
    )
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email")[0]) == ("cancelled", "email_opt_out")


def test_an_unverified_address_or_an_inactive_account_gets_no_email(setup: Setup) -> None:
    setup.sql("UPDATE users SET email_verified_at = NULL WHERE id = :id", id=setup.guest)
    setup.event("withdrawn", "withdraw")
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email")[0]) == ("cancelled", "email_unverified")
    setup.sql(
        "UPDATE users SET email_verified_at = now(), account_status = 'deleted' WHERE id = :id",
        id=setup.guest,
    )
    setup.event("withdrawn", "removed_by_host")
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email", "rsvp_removed")[0]) == ("cancelled", "no_recipient")


def _reminder(setup: Setup, kind: str = "t24_standard", schedule_version: int = 1) -> None:
    service.enqueue_standard_reminder(
        uuid4(), setup.activity, setup.rsvp, 1, kind, "req", schedule_version=schedule_version
    )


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


@pytest.mark.parametrize("kind", ["t24_standard", "t2_standard"])
@pytest.mark.parametrize(
    "change",
    [_change_time, _change_venue, _leave, _removed, _cancel_activity, _seat_lapsed, _started],
    ids=lambda change: change.__name__.strip("_"),
)
def test_a_reminder_made_before_a_change_is_not_sent_after_it(
    setup: Setup, kind: str, change: Callable[[Setup], None]
) -> None:
    if kind == "t2_standard":
        setup.sql(
            "UPDATE activities SET time_range = tstzrange(now() + interval '90 minutes',"
            " now() + interval '150 minutes') WHERE id = :id",
            id=setup.activity,
        )
    _reminder(setup, kind)
    assert [row.kind for row in setup.rows("email")] == [kind]
    change(setup)
    assert setup.drain() == 1
    assert setup.sent == []
    assert setup.status(setup.rows("email")[0]) == ("cancelled", "stale")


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


def test_a_stale_reminder_push_is_cancelled_too(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.sql(DEVICE, user=setup.guest, token="ExpoPushToken[stale]")
    pushed = _push_spy(monkeypatch)
    _reminder(setup)
    _change_time(setup)
    assert dispatch.drain_push() == 1 and pushed == []
    assert setup.status(setup.rows("push")[0])[0] == "cancelled"


def test_an_offer_that_was_taken_up_or_lapsed_is_not_emailed(setup: Setup) -> None:
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 2,"
        " offer_expires_at = now() + interval '1 hour' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=2)
    setup.sql("UPDATE rsvps SET status = 'confirmed', version = 3 WHERE id = :id", id=setup.rsvp)
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email", "rsvp_offer")[0]) == ("cancelled", "stale")
    # Past its deadline an offer is not held, even before the worker marks it expired.
    setup.sql(
        "UPDATE rsvps SET status = 'offered', version = 4,"
        " offer_expires_at = now() - interval '1 minute' WHERE id = :id",
        id=setup.rsvp,
    )
    setup.event("offered", "offer", version=4)
    assert setup.drain() == 1 and setup.sent == []


def test_a_confirmation_for_a_booking_that_was_left_is_not_emailed(setup: Setup) -> None:
    setup.event("confirmed", "join")
    _leave(setup)
    assert setup.drain() == 1 and setup.sent == []
    assert setup.status(setup.rows("email")[0]) == ("cancelled", "stale")


def test_a_failed_send_retries_with_the_same_message_id(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.event("confirmed", "join")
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
    setup.event("withdrawn", "withdraw")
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
    setup.event("withdrawn", "withdraw")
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
    assert changed.json() == {"locale": "en", "theme": "system", "email_notifications": False}
    other = setup.client.get(url, headers=setup.headers(setup.host)).json()
    assert other["email_notifications"] is True
    setup.client.patch(url, headers=headers, json={"theme": "dark"})
    assert setup.client.get(url, headers=headers).json()["email_notifications"] is False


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
    category = setup.db.scalar(text("SELECT id FROM categories WHERE code = 'futsal'"))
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
                skill_min=1,
                skill_max=5,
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


def test_the_confirmation_reaches_mailpit_with_its_calendar_file(
    setup: Setup, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The real SMTP adapter and a real server: subject, text and the `.ics` attachment arrive."""
    monkeypatch.setattr(smtp, "send", _REAL_SEND)
    setup.sql("INSERT INTO user_settings (user_id, locale) VALUES (:u, 'zh-CN')", u=setup.guest)
    setup.event("confirmed", "join")
    assert setup.drain() == 1
    address = f"{setup.guest.hex}@example.com"
    with httpx.Client(base_url=MAILPIT, timeout=5) as mailpit:
        found = mailpit.get("/api/v1/search", params={"query": f"to:{address}"}).json()
        assert found["messages_count"] == 1
        message = mailpit.get(f"/api/v1/message/{found['messages'][0]['ID']}").json()
        mailpit.request("DELETE", "/api/v1/messages", json={"IDs": [message["ID"]]})
    assert message["Subject"] == "已确认参加：Friday futsal"
    assert f"/a/{setup.slug}" in message["Text"]
    (attachment,) = message["Attachments"]
    assert attachment["FileName"] == "gatherx.ics"
    assert attachment["ContentType"].startswith("text/calendar")
    for word in (ADDRESS, "101.654321"):
        assert word not in message["Text"]
