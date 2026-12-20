import os

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect, text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


def test_profile_media_migration_up_and_down(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "0033_profile_media")
    connection.commit()
    schema = inspect(connection)
    assert schema.get_pk_constraint("media_files")["constrained_columns"] == ["id"]
    assert {
        tuple(fk["constrained_columns"])
        for fk in schema.get_foreign_keys("users")
        if fk["referred_table"] == "media_files" and fk["options"].get("ondelete") == "SET NULL"
    } == {("avatar_media_id",), ("banner_media_id",)}
    connection.commit()
    command.downgrade(config, "0032_attendance_badges")
    connection.commit()
    schema = inspect(connection)
    assert "media_files" not in schema.get_table_names()
    columns = connection.scalars(
        text("SELECT column_name FROM information_schema.columns WHERE table_name = 'users'")
    )
    assert {"avatar_media_id", "banner_media_id"}.isdisjoint(columns)
