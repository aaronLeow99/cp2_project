import os

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import text

from gatherx.core.database import get_engine
from gatherx.main import app

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated database and Redis",
    ),
]


def test_health_and_migrated_database() -> None:
    response = TestClient(app).get("/health/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok", "redis": "ok"}
    with get_engine().connect() as conn:
        assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == (
            ScriptDirectory.from_config(Config("backend/alembic.ini")).get_current_head()
        )
        extensions = conn.execute(
            text(
                "SELECT extname FROM pg_extension "
                "WHERE extname IN ('postgis', 'btree_gist', 'pg_trgm')"
            )
        ).scalars()
        assert set(extensions) == {"postgis", "btree_gist", "pg_trgm"}
