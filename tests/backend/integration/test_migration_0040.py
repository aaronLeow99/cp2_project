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


def test_migration_0040_preserves_0039_areas_and_settings(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0039_create_form_fields")
    user_id = uuid4()
    area = conn.execute(
        text("SELECT id FROM regions WHERE code = 'my-sgr-petaling-jaya'")
    ).scalar_one()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name, home_area_id)"
            " VALUES (:id, 'browse-0040@example.test', 'fixture', 'Owner', :area)"
        ),
        {"id": user_id, "area": area},
    )
    conn.execute(
        text("INSERT INTO user_settings (user_id, locale) VALUES (:id, 'ms')"), {"id": user_id}
    )
    command.upgrade(config, "0040_browse_region")
    assert conn.execute(
        text("SELECT level, count(*) FROM regions GROUP BY level ORDER BY level")
    ).tuples().all() == [("area", 36), ("country", 1), ("state", 16)]
    assert conn.execute(
        text(
            "SELECT u.home_area_id, s.locale, s.browse_region_id FROM users u"
            " JOIN user_settings s ON s.user_id = u.id WHERE u.id = :id"
        ),
        {"id": user_id},
    ).one() == (area, "ms", None)
