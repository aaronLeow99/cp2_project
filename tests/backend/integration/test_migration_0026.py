import os

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


def test_chat_migration_up_and_down(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "0026_chat")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("chat_user_state")["constrained_columns"] == [
        "activity_id",
        "user_id",
    ]
    assert any(
        rule["column_names"] == ["user_id", "client_message_id"]
        for rule in schema.get_unique_constraints("chat_messages")
    )
    assert {"first_chat_access_at", "cancelled_with_seat"} <= {
        item["name"] for item in schema.get_columns("rsvps")
    }
    connection.commit()
    command.downgrade(config, "0025_activity_gear")
    connection.commit()
    schema = inspect(connection)
    assert set(schema.get_table_names()).isdisjoint({"chat_messages", "chat_user_state"})
    assert {"first_chat_access_at", "cancelled_with_seat"}.isdisjoint(
        item["name"] for item in schema.get_columns("rsvps")
    )
