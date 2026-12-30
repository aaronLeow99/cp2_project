from collections.abc import Iterator
from uuid import uuid4

import pytest
from alembic.config import Config
from sqlalchemy import Connection, create_engine, make_url, text

from gatherx.core.config import get_settings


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
