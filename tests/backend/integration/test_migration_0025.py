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


def test_gear_migration_up_and_down(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "head")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("gear_claims")["constrained_columns"] == ["item_id"]
    assert schema.get_pk_constraint("gear_checks")["constrained_columns"] == ["item_id", "user_id"]
    assert any(
        rule["column_names"] == ["activity_id", "label_key"]
        for rule in schema.get_unique_constraints("gear_items")
    )
    connection.commit()
    command.downgrade(config, "0024_share_clicks")
    connection.commit()
    assert set(inspect(connection).get_table_names()).isdisjoint(
        {"gear_items", "gear_checks", "gear_claims"}
    )
