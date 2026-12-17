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


def test_cancellation_empty_upgrade_and_downgrade(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "head")
    connection.commit()
    columns = {column["name"]: column for column in inspect(connection).get_columns("activities")}
    assert columns["cancellation_reason"]["nullable"]
    assert not columns["cancelled_after_start"]["nullable"]
    assert columns["cancelled_after_start"]["default"] == "false"
    connection.commit()
    command.downgrade(config, "0021_activity_create_key")
    connection.commit()
    assert not {"cancellation_reason", "cancelled_after_start"} & {
        column["name"] for column in inspect(connection).get_columns("activities")
    }
