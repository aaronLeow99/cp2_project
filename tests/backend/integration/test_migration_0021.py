import os

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, inspect, text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]


def test_create_key_empty_upgrade_and_downgrade(scratch: tuple[Connection, Config]) -> None:
    connection, config = scratch
    command.upgrade(config, "head")
    connection.commit()
    assert "create_key" in {
        column["name"] for column in inspect(connection).get_columns("activities")
    }
    assert ["organiser_id", "create_key"] in [
        constraint["column_names"]
        for constraint in inspect(connection).get_unique_constraints("activities")
    ]
    command.downgrade(config, "0020_join_attribution")
    connection.commit()
    assert not {"create_key", "create_fingerprint"} & {
        column["name"] for column in inspect(connection).get_columns("activities")
    }
    existing_id = connection.execute(
        text("""
        WITH host AS (
            INSERT INTO users (id, email, password_hash, display_name)
            VALUES (gen_random_uuid(), 'migration-0021@example.com', 'fixture', 'Host')
            RETURNING id
        ), venue AS (
            INSERT INTO venues (id, name, address, area_id)
            SELECT gen_random_uuid(), 'Venue', 'Fixture address', id
            FROM regions WHERE code = 'my-kl-city-centre' RETURNING id
        )
        INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
            skill_min, skill_max, status, public_slug)
        SELECT gen_random_uuid(), host.id, categories.id, venue.id, 'Existing', '',
            tstzrange('2030-01-02 10:00+00', '2030-01-02 11:00+00'), 1, 4, 0, 0, 1, 5,
            'draft', 'KeyTest001'
        FROM host CROSS JOIN venue CROSS JOIN categories WHERE categories.code = 'futsal'
        RETURNING id
    """)
    ).scalar_one()
    connection.commit()
    command.upgrade(config, "head")
    connection.commit()
    assert connection.execute(
        text("SELECT create_key, create_fingerprint FROM activities WHERE id = :id"),
        {"id": existing_id},
    ).one() == (None, None)
    assert "create_fingerprint" in {
        column["name"] for column in inspect(connection).get_columns("activities")
    }
