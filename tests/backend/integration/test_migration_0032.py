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


def test_badge_migration_up_and_down(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "0032_attendance_badges")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("badge_attendance")["constrained_columns"] == ["rsvp_id"]
    assert {c["name"] for c in schema.get_columns("user_badges")} >= {
        "user_id",
        "badge_code",
        "category_id",
        "catalog_version",
        "source_activity_id",
        "awarded_at",
    }
    assert "badge_id" in {c["name"] for c in schema.get_columns("notifications")}
    connection.commit()
    command.downgrade(config, "0031_user_reminders")
    connection.commit()
    schema = inspect(connection)
    assert "user_badges" not in schema.get_table_names()
    assert "badge_attendance" not in schema.get_table_names()
    assert "badge_id" not in {c["name"] for c in schema.get_columns("notifications")}


def test_a_badge_is_unique_even_without_a_category(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "0032_attendance_badges")
    connection.commit()
    user = uuid4()
    connection.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) "
            "VALUES (:id, :email, 'x', 'Badge test')"
        ),
        {"id": user, "email": f"{user}@example.com"},
    )
    insert = text(
        "INSERT INTO user_badges (id, user_id, badge_code, catalog_version, awarded_at) "
        "VALUES (:id, :user, 'attended_1', 'badges_v1', now())"
    )
    connection.execute(insert, {"id": uuid4(), "user": user})
    with pytest.raises(IntegrityError):
        connection.execute(insert, {"id": uuid4(), "user": user})
    connection.rollback()
