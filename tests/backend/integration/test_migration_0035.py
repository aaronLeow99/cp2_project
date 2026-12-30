"""Migration 0035 drops the badges (ADR 0026, PR 4); a downgrade brings back the tables only."""

import logging
import os
from uuid import UUID, uuid4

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

BADGE_TABLES = {"user_badges", "badge_attendance"}


def _world(connection: Connection) -> dict[str, UUID]:
    """At 0034: one booking with a label, one earned badge, its notice and their events."""
    row = connection.execute(
        text("""
        WITH guest AS (
            INSERT INTO users (id, email, password_hash, display_name)
            VALUES (gen_random_uuid(), 'migration-0035@example.com', 'fixture', 'Guest')
            RETURNING id
        ), venue AS (
            INSERT INTO venues (id, name, address, area_id)
            SELECT gen_random_uuid(), 'Venue', 'Fixture address', id
            FROM regions WHERE code = 'my-kl-city-centre' RETURNING id
        ), activity AS (
            INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
                time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
                skill_min, skill_max, status, public_slug, schedule_version)
            SELECT gen_random_uuid(), guest.id, categories.id, venue.id, 'Played', '',
                tstzrange('2026-01-02 10:00+00', '2026-01-02 11:00+00'), 1, 4, 0, 0, 1, 5,
                'published', 'BadgeMig01', 1
            FROM guest CROSS JOIN venue CROSS JOIN categories WHERE categories.code = 'futsal'
            RETURNING id, category_id
        ), rsvp AS (
            INSERT INTO rsvps (id, activity_id, user_id, status, time_range, version)
            SELECT gen_random_uuid(), activity.id, guest.id, 'confirmed',
                tstzrange('2026-01-02 10:00+00', '2026-01-02 11:00+00'), 1
            FROM activity CROSS JOIN guest RETURNING id
        )
        SELECT guest.id, activity.id, activity.category_id, rsvp.id
        FROM guest CROSS JOIN activity CROSS JOIN rsvp
    """)
    ).one()
    ids = {"user": row[0], "activity": row[1], "category": row[2], "rsvp": row[3]}
    ids |= {"badge": uuid4(), "badge_notice": uuid4(), "other_notice": uuid4()}
    connection.execute(
        text(
            "INSERT INTO attendance_labels (id, rsvp_id, label, label_version, source, created_at)"
            " VALUES (gen_random_uuid(), :rsvp, 'attended', 1, 'organiser', now())"
        ),
        ids,
    )
    connection.execute(
        text(
            "INSERT INTO badge_attendance (rsvp_id, user_id, activity_id, category_id,"
            " verified_at, revision) VALUES (:rsvp, :user, :activity, :category, now(), 1)"
        ),
        ids,
    )
    connection.execute(
        text(
            "INSERT INTO user_badges (id, user_id, badge_code, catalog_version,"
            " source_activity_id, awarded_at)"
            " VALUES (:badge, :user, 'attended_1', 'badges_v1', :activity, now())"
        ),
        ids,
    )
    for notice, kind, badge in (
        ("badge_notice", "badge_awarded", ids["badge"]),
        ("other_notice", "rsvp_confirmed", None),
    ):
        connection.execute(
            text(
                "INSERT INTO notifications (id, user_id, activity_id, rsvp_id, kind, channel,"
                " idempotency_key, status, badge_id) VALUES (:id, :user, :activity, :rsvp,"
                " :kind, 'in_app', :key, 'delivered', :badge)"
            ),
            ids | {"id": ids[notice], "kind": kind, "key": f"0035:{notice}", "badge": badge},
        )
    for event_type, aggregate_type, aggregate in (
        ("attendance.verified", "activity", ids["activity"]),
        ("badge.awarded", "user_badge", ids["badge"]),
        ("notification.created", "notification", ids["badge_notice"]),
        ("notification.created", "notification", ids["other_notice"]),
        ("rsvp.updated", "rsvp", ids["rsvp"]),
    ):
        connection.execute(
            text(
                "INSERT INTO outbox_events (id, event_type, event_version, aggregate_type,"
                " aggregate_id, payload, correlation_id, idempotency_key) VALUES"
                " (gen_random_uuid(), :type, 1, :aggregate_type, :aggregate, '{}', 'fixture',"
                " :key)"
            ),
            {
                "type": event_type,
                "aggregate_type": aggregate_type,
                "aggregate": aggregate,
                "key": f"0035:{event_type}:{aggregate}",
            },
        )
    return ids


def _count(connection: Connection, table: str) -> int:
    return int(connection.scalar(text(f"SELECT count(*) FROM {table}")) or 0)


def _kept(connection: Connection) -> dict[str, object]:
    """What the badges never owned: it must survive every step."""
    return {
        "users": _count(connection, "users"),
        "activities": _count(connection, "activities"),
        "rsvps": _count(connection, "rsvps"),
        "attendance_labels": _count(connection, "attendance_labels"),
        "notifications": sorted(
            connection.scalars(text("SELECT kind FROM notifications ORDER BY kind"))
        ),
        "outbox": sorted(
            connection.scalars(text("SELECT event_type FROM outbox_events ORDER BY event_type"))
        ),
    }


def test_badges_up_down_and_up_again(
    scratch: tuple[Connection, Config], caplog: pytest.LogCaptureFixture
) -> None:
    connection, config = scratch
    command.upgrade(config, "0034_drop_user_roles")
    connection.commit()
    ids = _world(connection)
    connection.commit()

    with caplog.at_level(logging.INFO, logger="alembic.runtime.migration"):
        command.upgrade(config, "0035_drop_badges")
    connection.commit()
    assert [r.getMessage() for r in caplog.records if r.getMessage().startswith("0035:")] == [
        "0035: deleted 1 notification.created events for badge notices",
        "0035: deleted 1 badge notices",
        "0035: deleted 2 attendance.verified and badge.awarded events",
    ]
    schema = inspect(connection)
    assert not BADGE_TABLES & set(schema.get_table_names())
    assert "badge_id" not in {c["name"] for c in schema.get_columns("notifications")}
    after = {
        "users": 1,
        "activities": 1,
        "rsvps": 1,
        "attendance_labels": 1,
        "notifications": ["rsvp_confirmed"],
        "outbox": ["notification.created", "rsvp.updated"],
    }
    assert _kept(connection) == after
    assert (
        connection.scalar(
            text("SELECT aggregate_id FROM outbox_events WHERE event_type = 'notification.created'")
        )
        == (ids["other_notice"])
    )

    command.downgrade(config, "0034_drop_user_roles")
    connection.commit()
    # The structure only: badges, the ledger and the notices come back from a backup alone.
    schema = inspect(connection)
    assert BADGE_TABLES <= set(schema.get_table_names())
    assert _count(connection, "user_badges") == _count(connection, "badge_attendance") == 0
    assert schema.get_pk_constraint("badge_attendance")["constrained_columns"] == ["rsvp_id"]
    assert {c["name"] for c in schema.get_columns("user_badges")} == {
        "id",
        "user_id",
        "badge_code",
        "category_id",
        "catalog_version",
        "source_activity_id",
        "awarded_at",
    }
    badge_fk = [fk for fk in schema.get_foreign_keys("notifications") if fk["name"]]
    assert any(
        fk["referred_table"] == "user_badges" and fk["options"].get("ondelete") == "CASCADE"
        for fk in badge_fk
    )
    assert _kept(connection) == after
    insert = text(
        "INSERT INTO user_badges (id, user_id, badge_code, catalog_version, awarded_at)"
        " VALUES (gen_random_uuid(), :user, :code, 'badges_v1', now())"
    )
    connection.execute(insert, {"user": ids["user"], "code": "attended_1"})
    with pytest.raises(IntegrityError):
        connection.execute(insert, {"user": ids["user"], "code": "attended_1"})
    connection.rollback()
    with pytest.raises(IntegrityError):
        connection.execute(insert, {"user": ids["user"], "code": "attended_2"})
    connection.rollback()

    command.upgrade(config, "0035_drop_badges")
    connection.commit()
    assert not BADGE_TABLES & set(inspect(connection).get_table_names())
    assert _kept(connection) == after
