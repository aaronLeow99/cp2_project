import os
import re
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


def _activities(conn: Connection, count: int) -> list[UUID]:
    user, venue = uuid4(), uuid4()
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
    ids = [uuid4() for _ in range(count)]
    for index, activity in enumerate(ids):
        start = STARTS + timedelta(days=index)
        conn.execute(
            text("""
            INSERT INTO activities (id, organiser_id, category_id, venue_id, title, description,
                time_range, min_players, max_players, waitlist_capacity, fee_minor_units,
                skill_min, skill_max, status)
            SELECT :id, :user, id, :venue, 'Session', '', tstzrange(:lower, :upper), 1, 4, 0, 0,
                1, 5, 'published'
            FROM categories WHERE code = 'futsal'
        """),
            {
                "id": activity,
                "user": user,
                "venue": venue,
                "lower": start,
                "upper": start + timedelta(hours=1),
            },
        )
    return ids


def test_0014_backfills_unique_slugs_and_adds_the_title_index(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0013_onboarding")
    conn.commit()
    ids = _activities(conn, 25)
    conn.commit()

    command.upgrade(config, "0014_activity_slug_search")
    conn.commit()

    slugs = dict(conn.execute(text("SELECT id, public_slug FROM activities")).tuples().all())
    assert set(slugs) == set(ids)
    assert len(set(slugs.values())) == len(ids)
    assert all(re.fullmatch(r"[0-9A-Za-z]{10}", slug) for slug in slugs.values())
    assert (
        conn.execute(text("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'")).scalar_one() == 1
    )
    index = conn.execute(
        text("SELECT indexdef FROM pg_indexes WHERE indexname = 'ix_activities_title_trgm'")
    ).scalar_one()
    assert "gin" in index and "gin_trgm_ops" in index

    taken = slugs[ids[0]]
    for value, constraint in (
        (taken, "uq_activities_public_slug"),
        ("short", "ck_activities_public_slug"),
        ("bad-slug!!", "ck_activities_public_slug"),
        (None, "public_slug"),
    ):
        with pytest.raises(IntegrityError) as error:
            conn.execute(
                text("UPDATE activities SET public_slug = :slug WHERE id = :id"),
                {"slug": value, "id": ids[1]},
            )
        assert constraint in str(error.value)
        conn.rollback()


def test_0014_upgrades_from_empty_and_downgrades(scratch: tuple[Connection, Config]) -> None:
    conn, config = scratch
    command.upgrade(config, "0013_onboarding")
    conn.commit()
    _activities(conn, 1)
    conn.commit()
    command.upgrade(config, "head")
    conn.commit()

    command.downgrade(config, "0013_onboarding")
    conn.commit()
    columns = conn.execute(
        text("""
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'activities' AND column_name = 'public_slug'
    """)
    ).all()
    assert columns == []
    assert conn.execute(text("SELECT to_regclass('ix_activities_title_trgm')")).scalar_one() is None

    command.upgrade(config, "0014_activity_slug_search")
    conn.commit()
    assert (
        conn.execute(
            text("SELECT count(*) FROM activities WHERE public_slug IS NOT NULL")
        ).scalar_one()
        == 1
    )
