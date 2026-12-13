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
from sqlalchemy import Connection, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.integrations import smtp
from gatherx.modules.auth import service as auth_service
from gatherx.modules.auth.service import EmailPurpose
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

    assert dispatch.drain_push() == 1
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
    assert dispatch.drain_push() == 0
    assert len(mailbox.sent) == 1


def test_reset_token_lasts_one_hour(mailbox: Mailbox) -> None:
    mailbox.issue("reset_password")
    life = mailbox.db.execute(
        text("SELECT expires_at - clock_timestamp() FROM email_tokens WHERE user_id = :user"),
        {"user": mailbox.user},
    ).scalar_one()
    assert timedelta(minutes=59) < life <= timedelta(hours=1)
    assert dispatch.drain_push() == 1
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
    assert dispatch.drain_push() == 0
    assert mailbox.sent == []


def test_failed_send_retries_with_backoff(
    mailbox: Mailbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    mailbox.issue()

    def unavailable(_message: EmailMessage) -> None:
        raise smtp.MailError("ConnectionRefusedError")

    monkeypatch.setattr(smtp, "send", unavailable)
    assert dispatch.drain_push() == 0
    assert [status for status, _ in mailbox.outbox()] == ["retry_pending"]
    assert dispatch.drain_push() == 0  # backoff: not due yet
    mailbox.db.execute(text("UPDATE outbox_events SET available_at = now() - interval '1 second'"))
    monkeypatch.setattr(smtp, "send", mailbox.sent.append)
    assert dispatch.drain_push() == 1
    assert len(mailbox.sent) == 1


def test_superseded_used_expired_or_verified_tokens_send_nothing(mailbox: Mailbox) -> None:
    mailbox.issue()
    mailbox.issue()  # the second supersedes the first before either is sent
    assert dispatch.drain_push() == 2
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
    assert dispatch.drain_push() == 3
    assert len(mailbox.sent) == 1
