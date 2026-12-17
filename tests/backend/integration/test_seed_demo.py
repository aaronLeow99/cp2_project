"""The dev-only demo seed (backend/scripts/seed_demo.py, T-W2.01) on a scratch database."""

import importlib.util
import os
import re
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from random import Random
from types import ModuleType
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, text
from sqlalchemy.orm import Session

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]
SCRIPT = Path(__file__).parents[3] / "backend" / "scripts" / "seed_demo.py"
TODAY = date(2026, 12, 11)


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("seed_demo", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses look the module up while it loads
    spec.loader.exec_module(module)
    return module


seed_demo = _load()


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+psycopg://gatherx@db.example.com:5432/gatherx",
        "postgresql+psycopg://gatherx@10.0.0.5/gatherx",
        "postgresql+psycopg://gatherx@/gatherx",
    ],
)
def test_guard_refuses_a_database_that_is_not_local(url: str) -> None:
    with pytest.raises(SystemExit, match="Refusing"):
        seed_demo.check_target(url, True)


def test_guard_needs_the_confirmation_flag() -> None:
    url = "postgresql+psycopg://gatherx@127.0.0.1:5432/gatherx"
    with pytest.raises(SystemExit, match="--i-am-on-dev"):
        seed_demo.check_target(url, False)
    seed_demo.check_target(url, True)
    seed_demo.check_target("postgresql+psycopg://gatherx@postgres:5432/gatherx", True)


def _counts(conn: Connection) -> dict[str, int]:
    demo = f"%@{seed_demo.DEMO_DOMAIN}"
    queries = {
        "users": "SELECT count(*) FROM users WHERE email LIKE :demo",
        "activities": "SELECT count(*) FROM activities a JOIN users u ON u.id = a.organiser_id"
        " WHERE u.email LIKE :demo",
        "venues": "SELECT count(*) FROM venues WHERE id = ANY(:venues)",
        "rsvps": "SELECT count(*) FROM rsvps",
        "outbox": "SELECT count(*) FROM outbox_events",
        "tasks": "SELECT count(*) FROM scheduled_tasks",
    }
    venues = [seed_demo.demo_venue_id(name) for name, *_ in seed_demo.VENUES]
    return {
        key: conn.execute(text(sql), {"demo": demo, "venues": venues}).scalar_one()
        for key, sql in queries.items()
    }


def _seed(conn: Connection, join_as: str | None = None) -> None:
    with Session(bind=conn) as session:
        seed_demo.reset(session)
        seed_demo.seed(session, today=TODAY, rng=Random(2026), join_as=join_as)
        session.commit()


def test_seed_writes_realistic_rows_without_side_effects_and_reruns_cleanly(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    conn.commit()
    owner = uuid4()
    conn.execute(
        text("""
        INSERT INTO users (id, email, password_hash, display_name, username)
        VALUES (:id, 'owner@example.com', 'x', 'Owner', 'owner_1')
    """),
        {"id": owner},
    )
    conn.commit()

    _seed(conn, join_as="owner_1")
    first = _counts(conn)

    assert first["users"] == 40
    assert first["venues"] == 16
    assert 45 <= first["activities"] <= 75
    assert first["rsvps"] > first["activities"]
    assert (first["outbox"], first["tasks"]) == (0, 0)
    rows = (
        conn.execute(
            text("""
        SELECT a.title, a.fee_minor_units, a.status, lower(a.time_range) AS starts,
            a.max_players, a.public_slug, c.code, r.level,
            (SELECT count(*) FROM rsvps x WHERE x.activity_id = a.id
                AND x.status = 'confirmed') AS taken
        FROM activities a
        JOIN categories c ON c.id = a.category_id
        JOIN venues v ON v.id = a.venue_id
        JOIN regions r ON r.id = v.area_id
    """)
        )
        .mappings()
        .all()
    )
    assert all(row["status"] == "published" for row in rows)
    assert all(row["level"] == "area" for row in rows)
    assert all(row["taken"] <= row["max_players"] for row in rows)
    assert all(re.fullmatch(r"[0-9A-Za-z]{10}", row["public_slug"]) for row in rows)
    tomorrow = datetime(2026, 12, 12, tzinfo=UTC) - timedelta(hours=8)
    assert all(tomorrow <= row["starts"] < tomorrow + timedelta(days=22) for row in rows)
    pilot = sum(row["code"] in {"badminton", "futsal", "board-games"} for row in rows)
    assert pilot / len(rows) > 0.45
    assert {row["fee_minor_units"] for row in rows} & {0}
    owner_bookings = conn.execute(
        text("SELECT count(*) FROM rsvps WHERE user_id = :id AND status = 'confirmed'"),
        {"id": owner},
    ).scalar_one()
    assert owner_bookings == 2
    # Every demo account holds `participant`, hosts included (owner, 2026-12-17).
    assert (
        conn.execute(
            text("""
        SELECT count(*) FROM users u WHERE u.email LIKE :demo AND NOT EXISTS (
            SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'participant')
    """),
            {"demo": f"%@{seed_demo.DEMO_DOMAIN}"},
        ).scalar_one()
        == 0
    )
    # Each venue's creator is its activities' host (the 0018 rule); unused venues have none.
    assert (
        conn.execute(
            text("""
        SELECT count(*) FROM venues v WHERE v.id = ANY(:ids) AND v.created_by IS DISTINCT FROM (
            SELECT a.organiser_id FROM activities a WHERE a.venue_id = v.id
            ORDER BY a.created_at, a.id LIMIT 1)
    """),
            {"ids": [seed_demo.demo_venue_id(name) for name, *_ in seed_demo.VENUES]},
        ).scalar_one()
        == 0
    )
    usernames = conn.execute(
        text("SELECT username FROM users WHERE email LIKE :demo"),
        {"demo": f"%@{seed_demo.DEMO_DOMAIN}"},
    ).scalars()
    assert all(re.fullmatch(r"[a-z0-9_]{3,20}", name) for name in usernames)

    _seed(conn)
    second = _counts(conn)
    assert second == {**first, "rsvps": second["rsvps"]}
    assert (
        conn.execute(
            text("SELECT count(*) FROM rsvps WHERE user_id = :id"), {"id": owner}
        ).scalar_one()
        == 0
    )

    with Session(bind=conn) as session:
        seed_demo.reset(session)
        session.commit()
    after = _counts(conn)
    assert (after["users"], after["activities"], after["venues"], after["rsvps"]) == (0, 0, 0, 0)
    assert (
        conn.execute(text("SELECT count(*) FROM users WHERE id = :id"), {"id": owner}).scalar_one()
        == 1
    )
