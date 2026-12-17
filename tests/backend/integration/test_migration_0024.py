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


def test_share_clicks_upgrade_and_downgrade(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "head")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("share_clicks")["constrained_columns"] == [
        "link_type",
        "target_id",
        "ref_user_id",
        "day",
    ]
    assert {column["name"] for column in schema.get_columns("share_clicks")} == {
        "link_type",
        "target_id",
        "ref_user_id",
        "day",
        "count",
    }
    connection.commit()
    command.downgrade(config, "0023_activity_invites")
    connection.commit()
    assert "share_clicks" not in inspect(connection).get_table_names()
