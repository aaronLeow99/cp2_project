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


def test_cancellation_reasons_are_removed_from_chat_messages(
    scratch: tuple[Connection, Config],
) -> None:
    connection, config = scratch
    command.upgrade(config, "0026_chat")
    connection.commit()
    activity_id = connection.execute(
        text("""
        WITH host AS (
            INSERT INTO users (id, email, password_hash, display_name)
            VALUES (gen_random_uuid(), 'migration-0027@example.com', 'fixture', 'Host')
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
            'published', 'ChatNote01'
        FROM host CROSS JOIN venue CROSS JOIN categories WHERE categories.code = 'futsal'
        RETURNING id
    """)
    ).scalar_one()
    for code, params in (
        ("cancelled", '{"reason": "Venue closed"}'),
        ("cancelled", None),
        ("cancelled", '{"reason": "Rain", "other": "kept"}'),
        ("time_changed", '{"reason": "Not a cancellation", "starts_at": "x"}'),
    ):
        connection.execute(
            text("""
            INSERT INTO chat_messages (id, activity_id, kind, body, system_code, system_params,
                created_at)
            VALUES (gen_random_uuid(), :activity, 'system', '', :code,
                CAST(:params AS jsonb), now())
        """),
            {"activity": activity_id, "code": code, "params": params},
        )
    connection.commit()

    command.upgrade(config, "0027_chat_cancel_reason")
    connection.commit()
    rows = [
        tuple(row)
        for row in connection.execute(
            text("""
            SELECT system_code, system_params FROM chat_messages
            ORDER BY system_code, system_params::text NULLS FIRST
        """)
        )
    ]
    assert rows == [
        ("cancelled", None),
        ("cancelled", None),
        ("cancelled", {"other": "kept"}),
        # Only a cancellation notice loses its reason.
        ("time_changed", {"reason": "Not a cancellation", "starts_at": "x"}),
    ]

    # Downgrading keeps the cleaned rows: the removed copies cannot come back.
    command.downgrade(config, "0026_chat")
    connection.commit()
    assert connection.scalar(text("SELECT count(*) FROM chat_messages")) == 4
