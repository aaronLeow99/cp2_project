import os
from uuid import uuid4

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


def test_inv30_migration_0038_preserves_existing_accounts(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0037_levels")
    user_id = uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (:id, 'revocation-0038@example.test', 'fixture', 'Tester')"
        ),
        {"id": user_id},
    )
    command.upgrade(config, "0038_legacy_access_revocation")
    assert conn.execute(
        text("SELECT account_status, legacy_access_revoked FROM users WHERE id = :id"),
        {"id": user_id},
    ).one() == ("active", False)
