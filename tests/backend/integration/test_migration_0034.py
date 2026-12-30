"""Migration 0034 drops account roles (ADR 0026, PR 3); a downgrade restores only `participant`."""

import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect, text
from sqlalchemy.exc import IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


def _roles(connection: Connection) -> set[tuple[str, str]]:
    rows = connection.execute(text("SELECT user_id::text, role FROM user_roles")).tuples()
    return set(rows)


def test_user_roles_up_down_and_up_again(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "0033_profile_media")
    connection.commit()
    users = [uuid4() for _ in range(3)]
    for user in users:
        connection.execute(
            text(
                "INSERT INTO users (id, email, password_hash, display_name) "
                "VALUES (:id, :email, 'x', 'Role test')"
            ),
            {"id": user, "email": f"{user}@example.com"},
        )
    connection.execute(
        text(
            "INSERT INTO user_roles (user_id, role) VALUES "
            "(:a, 'participant'), (:a, 'organiser'), (:b, 'researcher'), (:c, 'admin')"
        ),
        {"a": users[0], "b": users[1], "c": users[2]},
    )
    connection.commit()

    command.upgrade(config, "0034_drop_user_roles")
    connection.commit()
    assert "user_roles" not in inspect(connection).get_table_names()
    assert connection.scalar(text("SELECT count(*) FROM users")) == 3

    command.downgrade(config, "0033_profile_media")
    connection.commit()
    # Every user gets `participant` back; organiser, researcher and admin only from a backup.
    assert _roles(connection) == {(str(user), "participant") for user in users}
    schema = inspect(connection)
    assert schema.get_pk_constraint("user_roles")["constrained_columns"] == ["user_id", "role"]
    assert [fk["options"].get("ondelete") for fk in schema.get_foreign_keys("user_roles")] == [
        "CASCADE"
    ]
    with pytest.raises(IntegrityError):
        connection.execute(
            text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'host')"), {"id": users[0]}
        )
    connection.rollback()

    command.upgrade(config, "0034_drop_user_roles")
    connection.commit()
    assert "user_roles" not in inspect(connection).get_table_names()
    assert connection.scalar(text("SELECT count(*) FROM users")) == 3
