import os
from datetime import UTC, datetime
from hashlib import sha256
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]
CREATED = datetime(2026, 1, 2, 3, 4, tzinfo=UTC)


def _user(conn: Connection, email: str, created_at: datetime | None = None) -> UUID:
    user = uuid4()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name, created_at)
        VALUES (:id, :email, 'x', 'Migration', coalesce(:created, now()))
    """),
        {"id": user, "email": email, "created": created_at},
    )
    return user


def _token(
    conn: Connection, user: UUID, purpose: str, token_hash: str, new_email: str | None
) -> None:
    conn.execute(
        text("""
        INSERT INTO email_tokens (id, user_id, purpose, token_hash, new_email, expires_at)
        VALUES (:id, :user, :purpose, :hash, :new_email, now() + interval '1 hour')
    """),
        {
            "id": uuid4(),
            "user": user,
            "purpose": purpose,
            "hash": token_hash,
            "new_email": new_email,
        },
    )


def test_0012_backfills_existing_users_and_constrains_tokens(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0011_schedule_version")
    conn.commit()
    existing = _user(conn, "existing@example.com", CREATED)
    conn.commit()

    command.upgrade(config, "0012_email_verification")
    conn.commit()
    verified_at = conn.execute(
        text("SELECT email_verified_at FROM users WHERE id = :id"), {"id": existing}
    ).scalar_one()
    assert verified_at == CREATED
    new = _user(conn, "new@example.com")
    assert (
        conn.execute(
            text("SELECT email_verified_at FROM users WHERE id = :id"), {"id": new}
        ).scalar_one()
        is None
    )

    digest = sha256(b"token").hexdigest()
    _token(conn, new, "verify_email", digest, None)
    conn.commit()
    rejected = [
        ("verify_email", digest, None),  # duplicate hash
        ("verify_email", "not-a-digest", None),  # raw token instead of a digest
        ("verify_email", digest.upper(), None),  # only lowercase hex digests
        ("login", sha256(b"a").hexdigest(), None),  # unknown purpose
        ("change_email", sha256(b"b").hexdigest(), None),  # change_email needs new_email
        ("reset_password", sha256(b"c").hexdigest(), "x@example.com"),  # only change_email has it
    ]
    for purpose, token_hash, new_email in rejected:
        with pytest.raises(IntegrityError), conn.begin_nested():
            _token(conn, new, purpose, token_hash, new_email)
    _token(conn, new, "change_email", sha256(b"d").hexdigest(), "next@example.com")
    conn.commit()

    conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": new})
    conn.commit()
    assert conn.execute(text("SELECT count(*) FROM email_tokens")).scalar_one() == 0

    command.downgrade(config, "0011_schedule_version")
    conn.commit()
    columns = conn.execute(
        text("SELECT column_name FROM information_schema.columns WHERE table_name = 'users'")
    ).scalars()
    assert "email_verified_at" not in set(columns)
    assert conn.execute(text("SELECT to_regclass('email_tokens')")).scalar_one() is None

    command.upgrade(config, "head")
    conn.commit()
    assert (
        conn.execute(
            text("SELECT email_verified_at FROM users WHERE id = :id"), {"id": existing}
        ).scalar_one()
        == CREATED
    )


def test_0012_upgrades_an_empty_database(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    conn.commit()
    assert conn.execute(text("SELECT count(*) FROM email_tokens")).scalar_one() == 0
