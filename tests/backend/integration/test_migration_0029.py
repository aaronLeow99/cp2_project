import os
from uuid import UUID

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


def _fixture(connection: Connection) -> tuple[UUID, UUID, UUID, UUID]:
    row = connection.execute(
        text("""
        WITH guest AS (
            INSERT INTO users (id, email, password_hash, display_name)
            VALUES (gen_random_uuid(), 'migration-0029@example.com', 'fixture', 'Guest')
            RETURNING id
        ), device AS (
            INSERT INTO device_tokens (id, user_id, expo_token, push_capable, last_seen_at)
            SELECT gen_random_uuid(), guest.id, 'ExpoPushToken[0029]', true, now() FROM guest
            RETURNING id
        ), venue AS (
            INSERT INTO venues (id, name, address, area_id)
            SELECT gen_random_uuid(), 'Venue', 'Fixture address', id
            FROM regions WHERE code = 'my-kl-city-centre' RETURNING id
        ), activity AS (
            INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
                time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
                skill_min, skill_max, status, public_slug, schedule_version)
            SELECT gen_random_uuid(), guest.id, categories.id, venue.id, 'Existing', '',
                tstzrange('2030-01-02 10:00+00', '2030-01-02 11:00+00'), 1, 4, 0, 0, 1, 5,
                'published', 'NotifMig01', 3
            FROM guest CROSS JOIN venue CROSS JOIN categories WHERE categories.code = 'futsal'
            RETURNING id
        ), rsvp AS (
            INSERT INTO rsvps (id, activity_id, user_id, status, time_range, version)
            SELECT gen_random_uuid(), activity.id, guest.id, 'confirmed',
                tstzrange('2030-01-02 10:00+00', '2030-01-02 11:00+00'), 1
            FROM activity CROSS JOIN guest RETURNING id
        )
        SELECT guest.id, device.id, activity.id, rsvp.id
        FROM guest CROSS JOIN device CROSS JOIN activity CROSS JOIN rsvp
    """)
    ).one()
    return row[0], row[1], row[2], row[3]


def _notification(
    connection: Connection,
    ids: tuple[UUID, UUID, UUID, UUID],
    key: str,
    *,
    channel: str,
    device: bool,
    kind: str = "t24_standard",
    status: str = "queued",
) -> None:
    user, device_id, activity, rsvp = ids
    connection.execute(
        text("""
        INSERT INTO notifications (id, user_id, activity_id, rsvp_id, rsvp_version, device_id,
            device_generation, kind, channel, idempotency_key, status)
        VALUES (gen_random_uuid(), :user, :activity, :rsvp, 1, :device, :generation, :kind,
            :channel, :key, :status)
    """),
        {
            "user": user,
            "activity": activity,
            "rsvp": rsvp,
            "device": device_id if device else None,
            "generation": 1 if device else None,
            "kind": kind,
            "channel": channel,
            "key": key,
            "status": status,
        },
    )


def test_notifications_can_be_email_or_in_app_without_a_device(
    scratch: tuple[Connection, Config],
) -> None:
    connection, config = scratch
    command.upgrade(config, "0028_chat_polls")
    connection.commit()
    ids = _fixture(connection)
    _notification(connection, ids, "before-push", channel="push", device=True)
    _notification(connection, ids, "before-old", channel="push", device=True, kind="rsvp_offer")
    connection.commit()
    with pytest.raises(IntegrityError):
        _notification(connection, ids, "no-device", channel="email", device=False)
    connection.rollback()

    command.upgrade(config, "0029_notification_channels")
    connection.commit()
    columns = {
        column["name"]: column for column in inspect(connection).get_columns("notifications")
    }
    assert columns["device_id"]["nullable"] and columns["device_generation"]["nullable"]
    assert {"schedule_version", "research_snapshot_at"} <= set(columns)
    # A queued reminder gets the schedule version it was made for.
    assert (
        connection.scalar(
            text("SELECT schedule_version FROM notifications WHERE idempotency_key = 'before-push'")
        )
        == 3
    )
    assert (
        connection.scalar(
            text("SELECT schedule_version FROM notifications WHERE idempotency_key = 'before-old'")
        )
        is None
    )
    _notification(connection, ids, "email", channel="email", device=False)
    _notification(connection, ids, "app", channel="in_app", device=False, status="delivered")
    connection.commit()
    # Push keeps its device, the channel and status lists are closed.
    for key, channel, device, status in (
        ("push-no-device", "push", False, "queued"),
        ("sms", "sms", False, "queued"),
        ("odd-status", "email", False, "sent"),
    ):
        with pytest.raises(IntegrityError):
            _notification(connection, ids, key, channel=channel, device=device, status=status)
        connection.rollback()
    indexes = {index["name"] for index in inspect(connection).get_indexes("notifications")}
    assert {"ix_notifications_activity", "ix_notifications_user_created"} <= indexes

    command.downgrade(config, "0028_chat_polls")
    connection.commit()
    # Rows that have no device cannot exist before this revision and go with it.
    assert connection.scalar(text("SELECT count(*) FROM notifications")) == 2
    columns = {
        column["name"]: column for column in inspect(connection).get_columns("notifications")
    }
    assert not columns["device_id"]["nullable"] and "schedule_version" not in columns
    command.upgrade(config, "0029_notification_channels")
