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
ERASE = (
    "UPDATE users SET account_status = 'deleted', deleted_at = now(), email = NULL,"
    " password_hash = NULL, display_name = NULL WHERE id = :id"
)


def _refused(conn: Connection, statement: str, **values: object) -> None:
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(text(statement), values)


def _user(conn: Connection) -> UUID:
    user_id = uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (:id, :email, 'fixture', 'Owner')"
        ),
        {"id": user_id, "email": f"{user_id.hex}@example.test"},
    )
    return user_id


def test_migration_0042_keeps_accounts_and_venues_and_lets_only_deleted_ones_be_empty(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0041_profile_location")
    owner, venue = _user(conn), uuid4()
    conn.execute(
        text(
            "INSERT INTO venues (id, name, address, area_id, created_by) SELECT :id, 'Hall',"
            " '1 Jalan Test', id, :owner FROM regions WHERE code = 'my-sgr-petaling-jaya'"
        ),
        {"id": venue, "owner": owner},
    )
    read = text(
        "SELECT u.email, u.password_hash, u.display_name, u.account_status, v.address"
        " FROM users u JOIN venues v ON v.created_by = u.id WHERE u.id = :id"
    )
    before = conn.execute(read, {"id": owner}).one()

    command.upgrade(config, "0042_account_deletion")
    assert conn.execute(read, {"id": owner}).one() == before

    for column in ("email", "password_hash", "display_name"):
        _refused(conn, f"UPDATE users SET {column} = NULL WHERE id = :id", id=owner)
    _refused(conn, "UPDATE users SET deleted_at = now() WHERE id = :id", id=owner)
    _refused(conn, "UPDATE users SET cleanup_finished_at = now() WHERE id = :id", id=owner)
    _refused(conn, "UPDATE users SET account_status = 'deleted' WHERE id = :id", id=owner)
    # A tombstone with anything personal left on it is refused by the database itself.
    _refused(conn, ERASE.replace("email = NULL,", ""), id=owner)
    for personal in (
        "bio = 'Hi'",
        "username = 'still_here'",
        "home_point = 'SRID=4326;POINT(101 3)'",
        "email_verified_at = now()",
    ):
        _refused(conn, ERASE.replace("email = NULL,", f"email = NULL, {personal},"), id=owner)
    _refused(conn, "UPDATE venues SET address = NULL WHERE id = :id", id=venue)

    # Without anything deleted the way back is open.
    command.downgrade(config, "0041_profile_location")
    assert conn.execute(read, {"id": owner}).one() == before
    command.upgrade(config, "0042_account_deletion")

    gone = [_user(conn), _user(conn)]
    for user_id in gone:  # Two of them: no email is not a duplicate email.
        conn.execute(text(ERASE), {"id": user_id})
    with pytest.raises(RuntimeError, match="deleted account"):
        command.downgrade(config, "0041_profile_location")
    conn.rollback()


def test_migration_0042_does_not_go_back_over_a_cleared_address(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    conn.execute(
        text(
            "INSERT INTO venues (id, name, address, area_id, superseded_at) SELECT :id, 'Hall',"
            " NULL, id, now() FROM regions WHERE code = 'my-sgr-petaling-jaya'"
        ),
        {"id": uuid4()},
    )
    conn.commit()
    with pytest.raises(RuntimeError, match="restore a backup"):
        command.downgrade(config, "0041_profile_location")
    conn.rollback()
    assert conn.execute(text("SELECT count(*) FROM venues WHERE address IS NULL")).scalar() == 1
