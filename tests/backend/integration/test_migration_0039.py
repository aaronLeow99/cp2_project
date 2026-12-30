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


def test_migration_0039_keeps_0038_venue_and_activity_data(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0038_legacy_access_revocation")
    venue_id, host_id, activity_id = uuid4(), uuid4(), uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (:id, 'form-0039@example.test', 'fixture', 'Host')"
        ),
        {"id": host_id},
    )
    conn.execute(
        text(
            "INSERT INTO venues (id, created_by, area_id, name, address)"
            " SELECT :venue, :host, id, 'Court', 'Old address' FROM regions WHERE level = 'area'"
            " LIMIT 1"
        ),
        {"venue": venue_id, "host": host_id},
    )
    conn.execute(
        text(
            "INSERT INTO activities (id, organiser_id, venue_id, category_id, public_slug,"
            " title, description, time_range, min_players, max_players, waitlist_capacity,"
            " fee_minor_units, payment_note)"
            " SELECT :activity, :host, :venue, id, 'Migration9', 'Old activity', '',"
            " tstzrange(now(), now() + interval '1 hour'), 1, 1, 52, 25, 'Old note'"
            " FROM categories WHERE code = 'sports'"
        ),
        {"activity": activity_id, "host": host_id, "venue": venue_id},
    )
    command.upgrade(config, "0039_create_form_fields")
    assert conn.execute(
        text(
            "SELECT a.venue_id, a.meeting_point, a.tags, a.payment_note, a.max_players,"
            " a.waitlist_capacity, a.fee_minor_units, v.address, v.superseded_at"
            " FROM activities a JOIN venues v ON a.venue_id = v.id WHERE a.id = :id"
        ),
        {"id": activity_id},
    ).one() == (venue_id, None, [], "Old note", 1, 52, 25, "Old address", None)
