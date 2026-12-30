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
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]
# Every column that 0045 has, so that a changed value of any of them is noticed.
KEPT = text(
    "SELECT locale, theme, profile_visibility, invite_policy, email_notifications,"
    " extra_reminder_offsets, browse_region_id FROM user_settings WHERE user_id = :user"
)
PUSH = text("SELECT push_notifications FROM user_settings WHERE user_id = :user")
COLUMN = text(
    "SELECT data_type, is_nullable, column_default FROM information_schema.columns"
    " WHERE table_name = 'user_settings' AND column_name = 'push_notifications'"
)


def _user(conn: Connection) -> UUID:
    user = uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (:id, :email, 'fixture', 'Person')"
        ),
        {"id": user, "email": f"{user.hex}@example.test"},
    )
    return user


def _settings_from_before(conn: Connection) -> UUID:
    """A person who switched email off and set a reminder, before the push switch existed."""
    user = _user(conn)
    conn.execute(
        text(
            "INSERT INTO user_settings (user_id, locale, theme, email_notifications,"
            " extra_reminder_offsets) VALUES (:user, 'ms', 'dark', false, '{30,180}')"
        ),
        {"user": user},
    )
    return user


def test_migration_0046_from_an_empty_database(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    assert tuple(conn.execute(COLUMN).one()) == ("boolean", "NO", "true")

    user = _user(conn)
    conn.execute(text("INSERT INTO user_settings (user_id) VALUES (:user)"), {"user": user})
    assert conn.execute(PUSH, {"user": user}).scalar_one() is True
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(text("UPDATE user_settings SET push_notifications = NULL"))


def test_migration_0046_keeps_the_settings_of_0045(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0045_activity_cover")
    user = _settings_from_before(conn)
    before = conn.execute(KEPT, {"user": user}).one()

    command.upgrade(config, "0046_push_notifications")
    # On, although this person had switched email off: the two switches are separate.
    assert conn.execute(PUSH, {"user": user}).scalar_one() is True
    assert conn.execute(KEPT, {"user": user}).one() == before


def test_migration_0046_goes_back_to_0045_and_up_again(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0046_push_notifications")
    user = _settings_from_before(conn)
    conn.execute(text("UPDATE user_settings SET push_notifications = false"))
    before = conn.execute(KEPT, {"user": user}).one()

    command.downgrade(config, "0045_activity_cover")
    assert conn.execute(COLUMN).one_or_none() is None
    assert conn.execute(KEPT, {"user": user}).one() == before

    command.upgrade(config, "head")
    assert conn.execute(PUSH, {"user": user}).scalar_one() is True
    assert conn.execute(KEPT, {"user": user}).one() == before
