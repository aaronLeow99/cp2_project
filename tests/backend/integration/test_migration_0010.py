import logging
import os
from collections.abc import Iterator
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, create_engine, make_url, text

from gatherx.core.config import get_settings

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with PostgreSQL (CREATE DATABASE allowed)",
    ),
]


@pytest.fixture
def scratch() -> Iterator[tuple[Connection, Config]]:
    """An empty database with the init extensions, migrated by alembic through `connection`."""
    url = make_url(get_settings().database_url)
    name = f"gatherx_mig_{uuid4().hex[:12]}"
    admin = create_engine(url, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    engine = create_engine(url.set(database=name))
    try:
        with engine.connect() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS btree_gist"))
            conn.commit()
            config = Config("backend/alembic.ini")
            config.attributes["connection"] = conn
            yield conn, config
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


def _venue(conn: Connection, name: str, longitude: float, latitude: float) -> str:
    venue_id = str(uuid4())
    conn.execute(
        text("INSERT INTO venues (id, name, address, location) VALUES (:id, :name, 'x', :point)"),
        {"id": venue_id, "name": name, "point": f"SRID=4326;POINT({longitude} {latitude})"},
    )
    return venue_id


def test_0010_backfills_areas_renames_duplicates_and_round_trips(
    scratch: tuple[Connection, Config], caplog: pytest.LogCaptureFixture
) -> None:
    conn, config = scratch
    command.upgrade(config, "0009_attendance")
    conn.commit()
    first = _venue(conn, "Court A", 101.6070, 3.1080)  # Petaling Jaya
    second = _venue(conn, "court a", 101.6060, 3.1070)  # Petaling Jaya, same name
    third = _venue(conn, "COURT A", 101.6060, 3.1070)  # Petaling Jaya, same name
    other = _venue(conn, "Court A", 101.6710, 3.1300)  # Bangsar, same name allowed
    far = _venue(conn, "Hall", 87.935424, 7.367915)  # outside KL/Selangor
    conn.commit()

    with caplog.at_level(logging.WARNING, logger="alembic.runtime.migration"):
        command.upgrade(config, "0010_regions_categories")
    conn.commit()

    rows = {
        str(row.id): (row.name, row.code)
        for row in conn.execute(
            text("SELECT v.id, v.name, r.code FROM venues v JOIN regions r ON r.id = v.area_id")
        )
    }
    kept, renamed = sorted([first, second, third])[0], sorted([first, second, third])[1:]
    assert rows[kept][1] == rows[renamed[0]][1] == "my-sgr-petaling-jaya"
    assert rows[other] == ("Court A", "my-kl-bangsar")
    assert rows[far][1].startswith("my-")
    assert [rows[venue_id][0].rsplit(" ", 1)[1] for venue_id in renamed] == ["(2)", "(3)"]
    renames = [record.getMessage() for record in caplog.records if "renamed" in record.message]
    assert len(renames) == 2 and all(venue_id in " ".join(renames) for venue_id in renamed)

    nullable = conn.execute(
        text("""
        SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_name = 'venues' AND column_name IN ('area_id', 'location')
        """)
    )
    assert {row.column_name: row.is_nullable for row in nullable} == {
        "area_id": "NO",
        "location": "YES",
    }
    assert conn.execute(text("SELECT count(*) FROM categories")).scalar_one() == 12

    command.downgrade(config, "0009_attendance")
    conn.commit()
    assert conn.execute(text("SELECT count(*) FROM categories")).scalar_one() == 3
    assert conn.execute(text("SELECT to_regclass('regions')")).scalar_one() is None

    command.upgrade(config, "head")
    conn.commit()
    assert conn.execute(text("SELECT count(*) FROM regions")).scalar_one() == 39
