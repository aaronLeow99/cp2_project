import os

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]

_INDEX = "SELECT indexdef FROM pg_indexes WHERE indexname = 'ix_notifications_inbox'"


def test_inbox_index_is_partial_on_in_app_rows_without_snapshots_and_downgrades(
    scratch: tuple[Connection, Config],
) -> None:
    connection, config = scratch
    command.upgrade(config, "0029_notification_channels")
    connection.commit()
    assert connection.scalar(text(_INDEX)) is None

    command.upgrade(config, "0030_notification_inbox")
    connection.commit()
    definition = connection.scalar(text(_INDEX))
    assert definition is not None
    assert "(user_id, created_at DESC, id DESC)" in definition
    assert "channel" in definition and "'in_app'" in definition
    assert "research_snapshot_at IS NULL" in definition

    command.downgrade(config, "0029_notification_channels")
    connection.commit()
    assert connection.scalar(text(_INDEX)) is None
