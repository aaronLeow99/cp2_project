import os
from uuid import UUID, uuid4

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
BEFORE, AFTER = "0046_push_notifications", "0047_server_commands"
COLUMNS = text(
    "SELECT column_name, is_nullable FROM information_schema.columns"
    " WHERE table_name = 'audit_logs' ORDER BY ordinal_position"
)
# Every column that 0046 has, so that a changed value of any of them is noticed.
KEPT = text("SELECT to_jsonb(a) - 'taken_down_at' FROM activities a WHERE id = :id")


def _activity(conn: Connection) -> UUID:
    """An activity that was cancelled before the server commands existed."""
    ids = {"user": uuid4(), "venue": uuid4(), "id": uuid4()}
    for statement in (
        "INSERT INTO users (id, email, password_hash, display_name)"
        " VALUES (:user, :email, 'fixture', 'Person')",
        "INSERT INTO venues (id, name, address, area_id, created_by, location) SELECT :venue,"
        " 'Hall', '1 Jalan', id, :user, 'SRID=4326;POINT(101.62 3.11)' FROM regions"
        " WHERE code = 'my-sgr-petaling-jaya'",
        "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug, title,"
        " description, time_range, min_players, max_players, waitlist_capacity,"
        " fee_minor_units, status, cancelled_at) SELECT :id, :user, id, :venue, 'Abcde12345',"
        " 'Doubles', 'Bring water', tstzrange(now() + interval '1 day', now() + interval '2 days'),"
        " 1, 4, 4, 0, 'cancelled', now() FROM categories WHERE code = 'sports'",
    ):
        bound = ids | {"email": f"{ids['user'].hex}@example.test"}
        conn.execute(text(statement), {k: v for k, v in bound.items() if f":{k}" in statement})
    return ids["id"]


def test_migration_0047_from_an_empty_database(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    assert {name: nullable for name, nullable in conn.execute(COLUMNS).tuples()} == {
        "id": "NO",
        "actor_id": "YES",
        "action": "NO",
        "entity_type": "NO",
        "entity_id": "NO",
        "request_id": "NO",
        "metadata": "NO",
        "created_at": "NO",
    }
    insert = text(
        "INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, request_id,"
        " metadata) VALUES (:id, :actor, 'account.restore', 'user', :id, 'cli-1', '{}')"
    )
    conn.execute(insert, {"id": uuid4(), "actor": None})
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(insert, {"id": uuid4(), "actor": uuid4()})


def test_migration_0047_keeps_the_activities_of_0046(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, BEFORE)
    activity = _activity(conn)
    before = conn.execute(KEPT, {"id": activity}).scalar_one()

    command.upgrade(config, AFTER)
    # Cancelled by its host, so not taken down: its emails keep their words.
    taken_down = text("SELECT taken_down_at FROM activities WHERE id = :id")
    assert conn.execute(taken_down, {"id": activity}).scalar_one() is None
    assert conn.execute(KEPT, {"id": activity}).scalar_one() == before

    command.downgrade(config, BEFORE)
    assert conn.execute(COLUMNS).all() == []
    assert conn.execute(KEPT, {"id": activity}).scalar_one() == before
    command.upgrade(config, "head")
    assert conn.execute(KEPT, {"id": activity}).scalar_one() == before
