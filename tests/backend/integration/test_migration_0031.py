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


def test_user_reminder_migration_up_and_down(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "0031_user_reminders")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("rsvp_reminders")["constrained_columns"] == [
        "rsvp_id",
        "offset_minutes",
    ]
    assert schema.get_foreign_keys("rsvp_reminders")[0]["options"] == {"ondelete": "CASCADE"}
    assert {rule["name"] for rule in schema.get_check_constraints("rsvp_reminders")} == {
        "ck_rsvp_reminders_offset"
    }
    assert "reminder_offset_minutes" in {c["name"] for c in schema.get_columns("notifications")}
    connection.commit()
    command.downgrade(config, "0030_notification_inbox")
    connection.commit()
    schema = inspect(connection)
    assert "rsvp_reminders" not in schema.get_table_names()
    assert "reminder_offset_minutes" not in {c["name"] for c in schema.get_columns("notifications")}
