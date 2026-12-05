from functools import lru_cache
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope, error_response

router = APIRouter(tags=["health"])


class Liveness(BaseModel):
    status: Literal["ok"] = "ok"


class Readiness(Liveness):
    db: Literal["ok"] = "ok"
    redis: Literal["ok"] = "ok"


@lru_cache
def get_redis() -> Redis:
    return Redis.from_url(get_settings().redis_url, socket_timeout=2, socket_connect_timeout=2)


@router.get("/health/live", operation_id="get_liveness")
def live() -> Liveness:
    return Liveness()


@router.get(
    "/health/ready",
    operation_id="get_readiness",
    response_model=Readiness,
    responses={503: {"model": ErrorEnvelope}},
)
def ready(
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Readiness | JSONResponse:
    db_status: Literal["ok", "unavailable"] = "ok"
    redis_status: Literal["ok", "unavailable"] = "unavailable"
    try:
        session.execute(text("SELECT 1"))
    except SQLAlchemyError:
        db_status = "unavailable"
    try:
        if redis.ping() is True:
            redis_status = "ok"
    except RedisError:
        pass
    if db_status == redis_status == "ok":
        return Readiness()
    return error_response(request, 503, "SERVICE_UNAVAILABLE", "Readiness checks failed", {
        "db": db_status,
        "redis": redis_status,
    })
