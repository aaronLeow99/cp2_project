import os
import re
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Connection, delete, select, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.integrations import smtp, task_queue
from gatherx.modules.auth import service as auth_service
from gatherx.modules.auth.schemas import Registration
from gatherx.modules.auth.service import EmailPurpose
from gatherx.modules.notifications import service as notifications_service
from gatherx.modules.users.models import User
from gatherx.outbox import service as outbox_service
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("GATHERX_RUN_INTEGRATION") != "1", reason="Requires migrated PostgreSQL"
    ),
]
LINK = re.compile(r"(http://localhost:5173/(verify-email|reset-password))#token=([A-Za-z0-9_-]+)")


@dataclass
class Mailbox:
    db: Connection
    user: UUID
    email: str
    secret: str
    sent: list[EmailMessage] = field(default_factory=list)

    def issue(self, purpose: EmailPurpose = "verify_email") -> None:
        with Session(bind=self.db, join_transaction_mode="create_savepoint") as session:
            with session.begin():
                auth_service.issue_email_token(
                    session, self.user, purpose, self.secret, datetime.now(UTC), "mail-fixture"
                )

    def links(self) -> list[tuple[str, str]]:
        found = []
        for message in self.sent:
            body = message.get_content()
            match = LINK.search(body)
            assert match is not None, body
            found.append((match.group(2), match.group(3)))
        return found

    def outbox(self) -> list[tuple[str, dict[str, object]]]:
        rows = self.db.execute(
            text("SELECT status, payload FROM outbox_events ORDER BY created_at")
        )
        return [(row.status, row.payload) for row in rows]


@pytest.fixture
def mailbox(monkeypatch: pytest.MonkeyPatch) -> Iterator[Mailbox]:
    user = uuid4()
    email = f"{user.hex}@example.com"
    secret = token_urlsafe(48)
    with get_engine().connect() as db:
        transaction = db.begin()
        db.execute(
            text("CREATE TEMP TABLE outbox_events (LIKE public.outbox_events INCLUDING ALL)")
        )
        with Session(bind=db, join_transaction_mode="create_savepoint") as session, session.begin():
            session.add(User(id=user, email=email, password_hash="x", display_name="Mail"))
        box = Mailbox(db, user, email, secret)
        monkeypatch.setattr(auth_service, "get_engine", lambda: db)
        monkeypatch.setattr(outbox_service, "get_engine", lambda: db)
        monkeypatch.setattr(dispatch, "get_signing_key", lambda: secret)
        monkeypatch.setattr(smtp, "send", box.sent.append)
        try:
            yield box
        finally:
            transaction.rollback()


def test_token_is_stored_only_as_a_hash_and_the_email_carries_the_link(mailbox: Mailbox) -> None:
    mailbox.issue("verify_email")
    row = mailbox.db.execute(
        text(
            "SELECT id, token_hash, expires_at - clock_timestamp() AS life"
            " FROM email_tokens WHERE user_id = :user"
        ),
        {"user": mailbox.user},
    ).one()
    assert re.fullmatch(r"[0-9a-f]{64}", row.token_hash)
    assert timedelta(hours=23, minutes=59) < row.life <= timedelta(hours=24)
    [(status, payload)] = mailbox.outbox()
    assert status == "pending"
    assert payload == {"token_id": str(row.id), "purpose": "verify_email"}

    assert dispatch.drain_email() == 1
    [message] = mailbox.sent
    [(page, raw)] = mailbox.links()
    assert page == "verify-email"
    assert message["To"] == mailbox.email
    assert message["Message-ID"] == f"<{row.id}.verify_email@localhost>"
    # Only the digest is persisted: neither the token nor the link is in any row.
    assert sha256(raw.encode()).hexdigest() == row.token_hash
    assert raw != row.token_hash
    dumped = mailbox.db.execute(
        text(
            "SELECT (SELECT json_agg(e) FROM email_tokens e WHERE e.user_id = :user)::text"
            " || (SELECT json_agg(o) FROM outbox_events o)::text"
        ),
        {"user": mailbox.user},
    ).scalar_one()
    assert raw not in dumped
    assert mailbox.outbox()[0][0] == "published"
    assert dispatch.drain_email() == 0
    assert len(mailbox.sent) == 1


def test_reset_token_lasts_one_hour(mailbox: Mailbox) -> None:
    mailbox.issue("reset_password")
    life = mailbox.db.execute(
        text("SELECT expires_at - clock_timestamp() FROM email_tokens WHERE user_id = :user"),
        {"user": mailbox.user},
    ).scalar_one()
    assert timedelta(minutes=59) < life <= timedelta(hours=1)
    assert dispatch.drain_email() == 1
    [(page, _raw)] = mailbox.links()
    assert page == "reset-password"
    assert mailbox.sent[0]["Subject"] == "Reset your GatherX password"


def test_rolled_back_transaction_queues_no_email(mailbox: Mailbox) -> None:
    with pytest.raises(RuntimeError):
        with Session(bind=mailbox.db, join_transaction_mode="create_savepoint") as session:
            with session.begin():
                auth_service.issue_email_token(
                    session, mailbox.user, "verify_email", mailbox.secret, datetime.now(UTC), "x"
                )
                raise RuntimeError("rollback")
    assert (
        mailbox.db.execute(
            text("SELECT count(*) FROM email_tokens WHERE user_id = :user"), {"user": mailbox.user}
        ).scalar_one()
        == 0
    )
    assert mailbox.outbox() == []
    assert dispatch.drain_email() == 0
    assert mailbox.sent == []


def test_failed_send_retries_with_backoff(
    mailbox: Mailbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    mailbox.issue()

    def unavailable(_message: EmailMessage) -> None:
        raise smtp.MailError("ConnectionRefusedError")

    monkeypatch.setattr(smtp, "send", unavailable)
    assert dispatch.drain_email() == 0
    assert [status for status, _ in mailbox.outbox()] == ["retry_pending"]
    assert dispatch.drain_email() == 0  # backoff: not due yet
    mailbox.db.execute(text("UPDATE outbox_events SET available_at = now() - interval '1 second'"))
    monkeypatch.setattr(smtp, "send", mailbox.sent.append)
    assert dispatch.drain_email() == 1
    assert len(mailbox.sent) == 1


def test_superseded_used_expired_or_verified_tokens_send_nothing(mailbox: Mailbox) -> None:
    mailbox.issue()
    mailbox.issue()  # the second supersedes the first before either is sent
    assert dispatch.drain_email() == 2
    assert len(mailbox.sent) == 1
    current = mailbox.db.execute(
        text(
            "SELECT token_hash FROM email_tokens"
            " WHERE user_id = :user AND expires_at > clock_timestamp()"
        ),
        {"user": mailbox.user},
    ).scalar_one()
    assert sha256(mailbox.links()[0][1].encode()).hexdigest() == current

    mailbox.issue()
    mailbox.db.execute(
        text(
            "UPDATE email_tokens SET used_at = clock_timestamp()"
            " WHERE user_id = :user AND expires_at > clock_timestamp()"
        ),
        {"user": mailbox.user},
    )
    mailbox.issue("reset_password")
    mailbox.db.execute(
        text(
            "UPDATE email_tokens SET expires_at = clock_timestamp()"
            " WHERE user_id = :user AND purpose = 'reset_password'"
        ),
        {"user": mailbox.user},
    )
    mailbox.issue()
    mailbox.db.execute(
        text("UPDATE users SET email_verified_at = clock_timestamp() WHERE id = :id"),
        {"id": mailbox.user},
    )
    assert dispatch.drain_email() == 3
    assert len(mailbox.sent) == 1


def test_email_drain_bypasses_push_backlog(
    mailbox: Mailbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    mailbox.db.execute(
        text("""
        INSERT INTO outbox_events (
            id, event_type, event_version, aggregate_type, aggregate_id, payload,
            correlation_id, idempotency_key, available_at
        )
        SELECT gen_random_uuid(), 'notification.send', 1, 'user', :user,
            jsonb_build_object('notification_id', gen_random_uuid()), 'backlog',
            CAST(seq AS text), clock_timestamp() - interval '1 hour'
        FROM generate_series(1, 300) AS seq
    """),
        {"user": mailbox.user},
    )
    mailbox.issue()
    assert dispatch.drain_email() == 1
    assert len(mailbox.sent) == 1
    assert (
        mailbox.db.scalar(
            text("""
        SELECT count(*) FROM outbox_events
        WHERE event_type = 'notification.send' AND status = 'pending' AND attempts = 0
    """)
        )
        == 300
    )

    mailbox.issue()
    pushed: list[UUID] = []
    monkeypatch.setattr(
        notifications_service,
        "send",
        lambda notification_id, attempts: pushed.append(notification_id),
    )
    assert dispatch.drain_push() == 25
    assert len(pushed) == 25 and len(mailbox.sent) == 1
    assert (
        mailbox.db.scalar(
            text("""
        SELECT count(*) FROM outbox_events WHERE event_type = 'email.send' AND status = 'pending'
    """)
        )
        == 1
    )


@pytest.mark.parametrize("roll_back", [False, True])
def test_email_kick_only_after_commit(monkeypatch: pytest.MonkeyPatch, roll_back: bool) -> None:
    address = f"{uuid4().hex}@example.com"
    kicked: list[str] = []

    def kick(request_id: str) -> None:
        with Session(get_engine()) as verify:
            assert (
                verify.scalar(
                    text("SELECT count(*) FROM users WHERE email = :email"), {"email": address}
                )
                == 1
            )
        kicked.append(request_id)

    def fail(*args: object, **kwargs: object) -> None:
        raise RuntimeError("transaction failure")

    monkeypatch.setattr(task_queue, "kick_email", kick)
    if roll_back:
        monkeypatch.setattr(auth_service, "enqueue_email", fail)
    data = Registration.model_validate(
        {"email": address, "password": "isolation-test-strong-password", "display_name": "Ava"}
    )
    try:
        with Session(get_engine()) as session:
            if roll_back:
                with pytest.raises(RuntimeError, match="transaction failure"):
                    auth_service.register(session, data, "fixture-signing-key", "register-test")
            else:
                auth_service.register(session, data, "fixture-signing-key", "register-test")
        assert kicked == ([] if roll_back else ["register-test"])
    finally:
        with Session(get_engine()) as session, session.begin():
            user = select(User.id).where(User.email == address)
            session.execute(
                text(
                    "DELETE FROM outbox_events WHERE aggregate_id IN "
                    "(SELECT id FROM users WHERE email = :email)"
                ),
                {"email": address},
            )
            session.execute(delete(User).where(User.id.in_(user)))


def test_broker_kick_failure_leaves_email_for_beat(
    mailbox: Mailbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unavailable(name: str) -> None:
        raise OSError("broker offline")

    monkeypatch.setattr(task_queue, "import_module", unavailable)
    with Session(bind=mailbox.db, join_transaction_mode="create_savepoint") as session:
        auth_service.resend_verification(session, mailbox.email, mailbox.secret, "fallback")
    assert dispatch.drain_email() == 1
    assert len(mailbox.sent) == 1
