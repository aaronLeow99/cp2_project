import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text
from sqlalchemy.exc import IntegrityError

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]
STARTS = datetime(2030, 1, 2, 10, tzinfo=UTC)


def _booking(conn: Connection) -> tuple[UUID, UUID]:
    """One published activity (version 4) with one confirmed RSVP (version 3)."""
    user, venue, activity, rsvp = uuid4(), uuid4(), uuid4(), uuid4()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name)
        VALUES (:id, 'migration@example.com', 'x', 'Migration')
    """),
        {"id": user},
    )
    conn.execute(
        text("""
        INSERT INTO venues (id, name, address, area_id)
        SELECT :id, 'Hall', 'x', id FROM regions WHERE code = 'my-kl-city-centre'
    """),
        {"id": venue},
    )
    window = {"lower": STARTS, "upper": STARTS + timedelta(hours=1)}
    conn.execute(
        text("""
        INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
            time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
            skill_min, skill_max, status, version)
        SELECT :id, :user, id, :venue, 'Session', '', tstzrange(:lower, :upper), 1, 4, 0, 0,
            1, 5, 'published', 4
        FROM categories WHERE code = 'futsal'
    """),
        {"id": activity, "user": user, "venue": venue, **window},
    )
    conn.execute(
        text("""
        INSERT INTO rsvps (id, activity_id, user_id, status, time_range, version)
        VALUES (:id, :activity, :user, 'confirmed', tstzrange(:lower, :upper), 3)
    """),
        {"id": rsvp, "activity": activity, "user": user, **window},
    )
    return activity, rsvp


def _task(
    conn: Connection,
    activity: UUID,
    rsvp: UUID | None,
    kind: str,
    status: str,
    key: str,
    hours_before: int,
) -> None:
    conn.execute(
        text("""
        INSERT INTO scheduled_tasks (id, kind, activity_id, rsvp_id, due_at, status,
            idempotency_key)
        VALUES (:id, :kind, :activity, :rsvp, :due, :status, :key)
    """),
        {
            "id": uuid4(),
            "kind": kind,
            "activity": activity,
            "rsvp": rsvp,
            "due": STARTS - timedelta(hours=hours_before),
            "status": status,
            "key": key,
        },
    )


def _tasks(conn: Connection, *, versions: bool = True) -> dict[str, tuple[str, int | None]]:
    column = "rsvp_version" if versions else "NULL"
    rows = conn.execute(text(f"SELECT idempotency_key, status, {column} AS v FROM scheduled_tasks"))
    return {row.idempotency_key: (row.status, row.v) for row in rows}


def test_0011_dedupes_rekeys_and_round_trips(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0010_regions_categories")
    conn.commit()
    activity, rsvp = _booking(conn)
    a, r = str(activity), str(rsvp)
    # Three unfinished T-24h tasks for one RSVP: only the latest due_at survives. The oldest
    # already has the key the survivor is rewritten to, so it must be renamed first.
    _task(conn, activity, rsvp, "t24_standard", "pending", f"{r}:t24_standard:3", 24)
    _task(conn, activity, rsvp, "t24_standard", "retry_pending", f"{r}:t24_standard:2", 30)
    _task(conn, activity, rsvp, "t24_standard", "processing", f"{r}:t24_standard:1", 40)
    # A sent T-2h owns the key the pending one is rewritten to.
    _task(conn, activity, rsvp, "t2_standard", "succeeded", f"{r}:t2_standard:1", 5)
    _task(conn, activity, rsvp, "t2_standard", "pending", f"{r}:t2_standard:3", 2)
    _task(conn, activity, rsvp, "offer_expiry", "cancelled", f"{r}:offer_expiry:2", 10)
    _task(conn, activity, None, "label_finalise", "pending", f"{a}:label_finalise:v4", -25)
    _task(conn, activity, None, "label_finalise", "pending", f"{a}:label_finalise:v3", -24)
    _task(conn, activity, None, "label_finalise", "cancelled", f"{a}:label_finalise:v1", -23)
    conn.commit()

    command.upgrade(config, "0011_schedule_version")
    conn.commit()
    upgraded = {
        f"{r}:t24_standard:1": ("pending", 3),
        f"{r}:t24_standard:2:legacy": ("cancelled", 2),
        f"{r}:t24_standard:1:legacy": ("cancelled", 1),
        f"{r}:t2_standard:1:legacy": ("succeeded", 1),
        f"{r}:t2_standard:1": ("pending", 3),
        f"{r}:offer_expiry:2": ("cancelled", None),
        f"{a}:label_finalise:v1": ("pending", None),
        f"{a}:label_finalise:v3:legacy": ("cancelled", None),
        f"{a}:label_finalise:v1:legacy": ("cancelled", None),
    }
    assert _tasks(conn) == upgraded
    assert conn.execute(text("SELECT schedule_version FROM activities")).scalar_one() == 1
    with pytest.raises(IntegrityError), conn.begin_nested():
        _task(conn, activity, rsvp, "t2_standard", "pending", "missing-version", 1)
    conn.commit()

    command.downgrade(config, "0010_regions_categories")
    conn.commit()
    assert _tasks(conn, versions=False) == {
        f"{r}:t24_standard:3": ("pending", None),
        f"{r}:t24_standard:2:legacy": ("cancelled", None),
        f"{r}:t24_standard:1:legacy": ("cancelled", None),
        f"{r}:t2_standard:1:legacy": ("succeeded", None),
        f"{r}:t2_standard:3": ("pending", None),
        f"{r}:offer_expiry:2": ("cancelled", None),
        f"{a}:label_finalise:v4": ("pending", None),
        f"{a}:label_finalise:v3:legacy": ("cancelled", None),
        f"{a}:label_finalise:v1:legacy": ("cancelled", None),
    }

    command.upgrade(config, "head")
    conn.commit()
    assert _tasks(conn) == upgraded
