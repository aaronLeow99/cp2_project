from unittest.mock import Mock

from fastapi.testclient import TestClient
from redis import Redis
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.redis_client import get_redis
from gatherx.main import app


def test_liveness_returns_request_id_without_probing_dependencies() -> None:
    response = TestClient(app).get("/health/live", headers={"X-Request-ID": "stage1-test"})

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["X-Request-ID"] == "stage1-test"


def test_readiness_reports_dependency_failures() -> None:
    session = Mock(spec=Session)
    session.execute.side_effect = SQLAlchemyError()
    redis = Mock(spec=Redis)
    redis.ping.side_effect = RedisConnectionError()
    app.dependency_overrides.update({get_session: lambda: session, get_redis: lambda: redis})
    try:
        response = TestClient(app).get("/health/ready", headers={"X-Request-ID": "stage1-test"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {
        "error": {
            "code": "SERVICE_UNAVAILABLE",
            "message": "Readiness checks failed",
            "request_id": "stage1-test",
            "details": {"db": "unavailable", "redis": "unavailable"},
        },
    }
    session.execute.assert_called_once()
    redis.ping.assert_called_once()
