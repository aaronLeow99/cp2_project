import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]
STARTS = datetime(2030, 1, 2, 10, tzinfo=UTC)


def _user(conn: Connection, name: str) -> UUID:
    user = uuid4()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name)
        VALUES (:id, :email, 'x', :name)
    """),
        {"id": user, "email": f"{user.hex}@example.com", "name": name},
    )
    return user


def _venue(conn: Connection, name: str) -> UUID:
    venue = uuid4()
    conn.execute(
        text("""
        INSERT INTO venues (id, name, address, area_id)
        SELECT :id, :name, 'x', id FROM regions WHERE code = 'my-kl-city-centre'
    """),
        {"id": venue, "name": name},
    )
    return venue


def _activity(conn: Connection, host: UUID, venue: UUID, created: datetime, day: int) -> UUID:
    activity = uuid4()
    start = STARTS + timedelta(days=day)
    conn.execute(
        text("""
        INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
            skill_min, skill_max, status, created_at, public_slug)
        SELECT :id, :host, id, :venue, 'Session', '', tstzrange(:lower, :upper), 1, 4, 0, 0,
            1, 5, 'published', :created, :slug
        FROM categories WHERE code = 'futsal'
    """),
        {
            "id": activity,
            "host": host,
            "venue": venue,
            "lower": start,
            "upper": start + timedelta(hours=1),
            "created": created,
            "slug": activity.hex[:10],
        },
    )
    return activity


def _rsvp(conn: Connection, activity: UUID, user: UUID, day: int) -> UUID:
    rsvp = uuid4()
    start = STARTS + timedelta(days=day)
    conn.execute(
        text("""
        INSERT INTO rsvps (id, activity_id, user_id, status, time_range, confirmed_at)
        VALUES (:id, :activity, :user, 'confirmed', tstzrange(:lower, :upper), now())
    """),
        {
            "id": rsvp,
            "activity": activity,
            "user": user,
            "lower": start,
            "upper": start + timedelta(hours=1),
        },
    )
    return rsvp


def test_0018_and_0019_backfill_venue_creators_and_host_seats(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0017_recommendation_reuse")
    conn.commit()
    first, second, player = (_user(conn, name) for name in ("First", "Second", "Player"))
    shared, unused = _venue(conn, "Shared hall"), _venue(conn, "Unused hall")
    earlier = datetime(2029, 1, 1, tzinfo=UTC)
    # The second host's activity was created first, so the venue belongs to them.
    later_activity = _activity(conn, first, shared, earlier + timedelta(days=1), 0)
    first_activity = _activity(conn, second, shared, earlier, 1)
    host_seat = _rsvp(conn, later_activity, first, 0)
    player_seat = _rsvp(conn, later_activity, player, 0)
    other_seat = _rsvp(conn, first_activity, first, 1)
    conn.commit()

    command.upgrade(config, "0019_activity_publish")
    conn.commit()

    creators = dict(conn.execute(text("SELECT id, created_by FROM venues")).tuples().all())
    assert creators == {shared: second, unused: None}
    seats = dict(conn.execute(text("SELECT id, is_organiser FROM rsvps")).tuples().all())
    # A booking is a host seat exactly when the booker hosts that activity.
    assert seats == {host_seat: True, player_seat: False, other_seat: False}
    visibility = conn.execute(text("SELECT DISTINCT visibility FROM activities")).scalars()
    assert list(visibility) == ["public"]


def test_0019_downgrades_to_0017(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    conn.commit()

    command.downgrade(config, "0017_recommendation_reuse")
    conn.commit()
    columns = conn.execute(
        text("""
        SELECT table_name || '.' || column_name FROM information_schema.columns
        WHERE (table_name = 'rsvps' AND column_name = 'is_organiser')
           OR (table_name = 'activities' AND column_name IN ('visibility', 'payment_note'))
           OR (table_name = 'venues' AND column_name = 'created_by')
    """)
    ).all()
    assert columns == []
