import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


def test_migration_0041_adds_an_empty_location_and_keeps_0040_accounts(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0040_browse_region")
    user_id = uuid4()
    area = conn.execute(
        text("SELECT id FROM regions WHERE code = 'my-sgr-petaling-jaya'")
    ).scalar_one()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name, username, home_area_id)"
            " VALUES (:id, 'location-0041@example.test', 'fixture', 'Owner', 'owner_0041', :area)"
        ),
        {"id": user_id, "area": area},
    )
    conn.execute(
        text("INSERT INTO username_history (old_username, user_id) VALUES ('before_0041', :id)"),
        {"id": user_id},
    )
    read = text(
        "SELECT u.username, u.home_area_id, h.old_username FROM users u"
        " JOIN username_history h ON h.user_id = u.id WHERE u.id = :id"
    )
    before = conn.execute(read, {"id": user_id}).one()

    command.upgrade(config, "0041_profile_location")
    assert conn.execute(read, {"id": user_id}).one() == before
    location = text("SELECT profile_location_id FROM users WHERE id = :id")
    # The home area is not copied: the location is the person's own choice (ADR 0027).
    assert conn.execute(location, {"id": user_id}).scalar_one() is None

    change = text("UPDATE users SET profile_location_id = :region WHERE id = :id")
    conn.execute(change, {"region": area, "id": user_id})
    assert conn.execute(location, {"id": user_id}).scalar_one() == area
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(change, {"region": uuid4(), "id": user_id})

    command.downgrade(config, "0040_browse_region")
    assert conn.execute(read, {"id": user_id}).one() == before
    command.upgrade(config, "head")
    assert conn.execute(location, {"id": user_id}).scalar_one() is None
