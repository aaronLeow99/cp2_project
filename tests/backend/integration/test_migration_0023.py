import os

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]


@pytest.mark.parametrize("from_previous", [False, True])
def test_invites_upgrade_and_downgrade(
    scratch: tuple[Connection, Config], from_previous: bool
) -> None:
    connection, config = scratch
    if from_previous:
        command.upgrade(config, "0022_activity_cancellation")
        connection.commit()
    command.upgrade(config, "head")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("activity_invite_redemptions")["constrained_columns"] == [
        "invite_id",
        "user_id",
    ]
    assert {"activity_invites", "activity_invite_redemptions"} <= set(schema.get_table_names())
    assert any(key["name"] == "fk_rsvps_invite" for key in schema.get_foreign_keys("rsvps"))
    connection.commit()
    command.downgrade(config, "0022_activity_cancellation")
    connection.commit()
    schema = inspect(connection)
    assert {"activity_invites", "activity_invite_redemptions"}.isdisjoint(schema.get_table_names())
    assert all(column["name"] != "invite_id" for column in schema.get_columns("rsvps"))
    assert all(column["name"] != "opened_to_public" for column in schema.get_columns("activities"))
