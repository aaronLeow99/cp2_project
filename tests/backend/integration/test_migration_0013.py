import os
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


def _user(conn: Connection, email: str) -> UUID:
    user = uuid4()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name)
        VALUES (:id, :email, 'x', 'Migration')
    """),
        {"id": user, "email": email},
    )
    return user


def _set(conn: Connection, user: UUID, column: str, value: object) -> None:
    conn.execute(
        text(f"UPDATE users SET {column} = :value WHERE id = :id"), {"value": value, "id": user}
    )


def _area(conn: Connection) -> UUID:
    area: UUID = conn.execute(
        text("SELECT id FROM regions WHERE level = 'area' ORDER BY code LIMIT 1")
    ).scalar_one()
    return area


def test_0013_adds_onboarding_fields_and_tables(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0012_email_verification")
    conn.commit()
    existing = _user(conn, "existing@example.com")
    conn.commit()

    command.upgrade(config, "0013_onboarding")
    conn.commit()
    row = conn.execute(
        text("SELECT username, bio, home_area_id FROM users WHERE id = :id"), {"id": existing}
    ).one()
    assert tuple(row) == (None, None, None)
    assert conn.execute(text("SELECT count(*) FROM user_settings")).scalar_one() == 0

    _set(conn, existing, "username", "aaron_1")
    _set(conn, existing, "home_area_id", _area(conn))
    _set(conn, existing, "bio", "x" * 160)
    conn.commit()
    other = _user(conn, "other@example.com")
    conn.commit()
    rejected: list[tuple[str, object]] = [
        ("username", "aaron_1"),  # unique
        ("username", "Aaron_1"),  # lowercase only
        ("username", "ab"),  # too short
        ("username", "a" * 21),  # too long (varchar 20)
        ("username", "aaron-1"),  # only a-z, 0-9, _
        ("bio", "x" * 161),
        ("home_area_id", uuid4()),  # not a region
    ]
    for column, value in rejected:
        with pytest.raises(Exception) as caught, conn.begin_nested():
            _set(conn, other, column, value)
        assert caught.type.__name__ in {"IntegrityError", "DataError"}

    conn.execute(text("INSERT INTO user_settings (user_id) VALUES (:id)"), {"id": other})
    defaults = conn.execute(
        text("""
        SELECT locale, theme, profile_visibility, invite_policy, email_notifications,
               extra_reminder_offsets
        FROM user_settings WHERE user_id = :id
    """),
        {"id": other},
    ).one()
    assert tuple(defaults) == ("en", "system", "everyone", "everyone", True, [])
    conn.commit()
    for column, value in [
        ("locale", "fr"),
        ("theme", "blue"),
        ("profile_visibility", "friends"),
        ("invite_policy", "anyone"),
        ("extra_reminder_offsets", [30, 45]),
    ]:
        with pytest.raises(IntegrityError), conn.begin_nested():
            conn.execute(
                text(f"UPDATE user_settings SET {column} = :value WHERE user_id = :id"),
                {"value": value, "id": other},
            )

    conn.execute(
        text("INSERT INTO username_history (old_username, user_id) VALUES ('old_name', :id)"),
        {"id": other},
    )
    conn.commit()
    for old in ("old_name", "Bad-Name"):
        with pytest.raises(IntegrityError), conn.begin_nested():
            conn.execute(
                text("INSERT INTO username_history (old_username, user_id) VALUES (:old, :id)"),
                {"old": old, "id": existing},
            )
    conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": other})
    conn.commit()
    assert conn.execute(text("SELECT count(*) FROM user_settings")).scalar_one() == 0
    assert conn.execute(text("SELECT count(*) FROM username_history")).scalar_one() == 0

    command.downgrade(config, "0012_email_verification")
    conn.commit()
    columns = set(
        conn.execute(
            text("SELECT column_name FROM information_schema.columns WHERE table_name = 'users'")
        ).scalars()
    )
    assert not {"username", "username_changed_at", "bio", "home_area_id"} & columns
    assert conn.execute(text("SELECT to_regclass('user_settings')")).scalar_one() is None
    assert conn.execute(text("SELECT to_regclass('username_history')")).scalar_one() is None

    command.upgrade(config, "head")
    conn.commit()


def test_0013_upgrades_an_empty_database(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    conn.commit()
    assert conn.execute(text("SELECT count(*) FROM username_history")).scalar_one() == 0
