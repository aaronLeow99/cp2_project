"""Migration 0045 tests: upgrade from empty DB, upgrade from 0044, and downgrade/re-upgrade."""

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


def _refused(conn: Connection, statement: str, **values: object) -> None:
    with pytest.raises(IntegrityError), conn.begin_nested():
        conn.execute(text(statement), values)


def _seed_host_and_activities(conn: Connection) -> tuple[UUID, UUID, UUID]:
    host, venue, act_a, act_b = uuid4(), uuid4(), uuid4(), uuid4()
    conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (:id, 'host-0045@example.test', 'fixture', 'Host')"
        ),
        {"id": host},
    )
    conn.execute(
        text(
            "INSERT INTO venues (id, name, address, area_id, created_by) SELECT :id, 'Hall',"
            " '1 Jalan Test', id, :host FROM regions WHERE code = 'my-sgr-petaling-jaya'"
        ),
        {"id": venue, "host": host},
    )
    for act_id, slug in ((act_a, "a0b1c2d3e4"), (act_b, "f5e4d3c2b1")):
        conn.execute(
            text(
                "INSERT INTO activities (id, organiser_id, category_id, venue_id, public_slug,"
                " title, description, time_range, min_players, max_players, waitlist_capacity,"
                " fee_minor_units, status) SELECT :id, :host, id, :venue, :slug, 'Doubles', '',"
                " tstzrange(now(), now() + interval '2 hours'), 2, 8, 0, 0, 'published'"
                " FROM categories WHERE code = 'sports'"
            ),
            {"id": act_id, "host": host, "venue": venue, "slug": slug},
        )
    return host, act_a, act_b


def test_migration_0045_from_empty_db_enforces_cover_constraints(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "head")
    host, act_a, act_b = _seed_host_and_activities(conn)

    # Both activities start with NULL cover_media_id (partial unique index allows multiple NULLs).
    nulls = conn.execute(
        text("SELECT count(*) FROM activities WHERE cover_media_id IS NULL")
    ).scalar_one()
    assert nulls == 2

    # media_files.kind widened to VARCHAR(16) and accepts 1600x900 covers, rejects wrong sizes.
    kind_len = conn.execute(
        text(
            "SELECT character_maximum_length FROM information_schema.columns"
            " WHERE table_name = 'media_files' AND column_name = 'kind'"
        )
    ).scalar_one()
    assert kind_len == 16

    bad_cover = uuid4()
    _refused(
        conn,
        "INSERT INTO media_files (id, owner_id, kind, path, width, height, bytes)"
        " VALUES (:id, :owner, 'cover', :path, 800, 450, 1024)",
        id=bad_cover,
        owner=host,
        path=f"cover/{bad_cover}.webp",
    )

    cover_id = uuid4()
    conn.execute(
        text(
            "INSERT INTO media_files (id, owner_id, kind, path, width, height, bytes)"
            " VALUES (:id, :owner, 'cover', :path, 1600, 900, 12345)"
        ),
        {"id": cover_id, "owner": host, "path": f"cover/{cover_id}.webp"},
    )
    conn.execute(
        text("UPDATE activities SET cover_media_id = :cover WHERE id = :id"),
        {"cover": cover_id, "id": act_a},
    )

    # Partial unique index forbids sharing the same cover across two activities.
    _refused(
        conn,
        "UPDATE activities SET cover_media_id = :cover WHERE id = :id",
        cover=cover_id,
        id=act_b,
    )

    # ON DELETE SET NULL clears activities.cover_media_id if the media_files row is removed.
    conn.execute(text("DELETE FROM media_files WHERE id = :id"), {"id": cover_id})
    assert (
        conn.execute(
            text("SELECT cover_media_id FROM activities WHERE id = :id"), {"id": act_a}
        ).scalar_one()
        is None
    )


def test_migration_0045_upgrades_from_0044_and_downgrades_cleanly(
    scratch: tuple[Connection, Config],
) -> None:
    conn, config = scratch
    command.upgrade(config, "0044_team_results")
    host, act_a, _ = _seed_host_and_activities(conn)

    # Existing avatar row from before 0045 must survive upgrade and downgrade.
    avatar_id = uuid4()
    conn.execute(
        text(
            "INSERT INTO media_files (id, owner_id, kind, path, width, height, bytes)"
            " VALUES (:id, :owner, 'avatar', :path, 400, 400, 2048)"
        ),
        {"id": avatar_id, "owner": host, "path": f"avatar/{avatar_id}.webp"},
    )
    conn.execute(
        text("UPDATE users SET avatar_media_id = :avatar WHERE id = :id"),
        {"avatar": avatar_id, "id": host},
    )

    command.upgrade(config, "0045_activity_cover")
    assert (
        conn.execute(
            text("SELECT cover_media_id FROM activities WHERE id = :id"), {"id": act_a}
        ).scalar_one()
        is None
    )
    cover_id = uuid4()
    conn.execute(
        text(
            "INSERT INTO media_files (id, owner_id, kind, path, width, height, bytes)"
            " VALUES (:id, :owner, 'cover', :path, 1600, 900, 4096)"
        ),
        {"id": cover_id, "owner": host, "path": f"cover/{cover_id}.webp"},
    )
    conn.execute(
        text("UPDATE activities SET cover_media_id = :cover WHERE id = :id"),
        {"cover": cover_id, "id": act_a},
    )

    # Downgrade back to 0044 removes cover_media_id and cover rows while keeping avatar & activity.
    command.downgrade(config, "0044_team_results")
    has_col = conn.execute(
        text(
            "SELECT count(*) FROM information_schema.columns"
            " WHERE table_name = 'activities' AND column_name = 'cover_media_id'"
        )
    ).scalar_one()
    assert has_col == 0
    assert (
        conn.execute(
            text("SELECT id FROM media_files WHERE id = :id"), {"id": avatar_id}
        ).scalar_one()
        == avatar_id
    )
    assert (
        conn.execute(
            text("SELECT title FROM activities WHERE id = :id"), {"id": act_a}
        ).scalar_one()
        == "Doubles"
    )

    # Re-upgrade back to head works cleanly.
    command.upgrade(config, "head")
    assert (
        conn.execute(
            text("SELECT cover_media_id FROM activities WHERE id = :id"), {"id": act_a}
        ).scalar_one()
        is None
    )
