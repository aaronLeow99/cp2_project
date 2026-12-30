import logging
import re
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import datetime
from uuid import uuid4

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException

from gatherx.core.config import get_settings
from gatherx.core.errors import ApiError, error_response
from gatherx.core.health import router as health_router
from gatherx.core.logging import OmitAccessQuery
from gatherx.modules.account import service as account_service
from gatherx.modules.account.router import router as account_router
from gatherx.modules.activities.router import catalog_router, me_router
from gatherx.modules.activities.router import router as activities_router
from gatherx.modules.activities.service import ActivityRsvpHooks, RsvpActivity
from gatherx.modules.auth.router import router as auth_router
from gatherx.modules.auth.service import require_access_session
from gatherx.modules.chat import service as chat_service
from gatherx.modules.chat.router import router as chat_router
from gatherx.modules.checkin import service as attendance_service
from gatherx.modules.checkin.router import router as attendance_router
from gatherx.modules.gear import service as gear_service
from gatherx.modules.gear.router import router as gear_router
from gatherx.modules.grouping import service as grouping_service
from gatherx.modules.grouping.router import router as grouping_router
from gatherx.modules.media.router import router as media_write_router
from gatherx.modules.notifications.router import router as notifications_router
from gatherx.modules.prediction.router import router as prediction_router
from gatherx.modules.profiles.router import media_router
from gatherx.modules.profiles.router import router as profiles_router
from gatherx.modules.recommend import service as recommend_service
from gatherx.modules.recommend.router import router as recommend_router
from gatherx.modules.regions.router import router as regions_router
from gatherx.modules.rsvp import service as rsvp_service
from gatherx.modules.rsvp.router import router as rsvp_router
from gatherx.modules.share.router import router as share_router
from gatherx.modules.users.router import router as users_router
from gatherx.modules.users.service import ConsentHooks
from gatherx.realtime.multiplex import Hub
from gatherx.realtime.router import router as realtime_router

structlog.configure(
    processors=[
        structlog.contextvars.merge_contextvars,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        structlog.processors.add_log_level,
        structlog.processors.JSONRenderer(),
    ],
)
logging.getLogger("uvicorn.access").addFilter(OmitAccessQuery())
logging.getLogger("uvicorn.error").addFilter(OmitAccessQuery())
logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    hub = Hub()
    application.state.websocket_hub = hub
    try:
        yield
    finally:
        await hub.close()


def _create_app() -> FastAPI:
    production = get_settings().app_env == "production"
    return FastAPI(
        title="GatherX",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if production else "/docs",
        redoc_url=None if production else "/redoc",
        openapi_url=None if production else "/openapi.json",
    )


def _activity_changed(
    session: Session, previous: RsvpActivity, current: RsvpActivity, now: datetime
) -> None:
    attendance_service.schedule_activity(session, previous, current, now)
    grouping_service.forget_moved_result(session, previous, current)


app = _create_app()
app.state.validate_access_session = require_access_session
app.state.activity_rsvp_hooks = ActivityRsvpHooks(
    reserve_host_seat=rsvp_service.reserve_host_seat,
    confirmed_activities=rsvp_service.confirmed_activities,
    limited_activities=rsvp_service.limited_activities,
    historical_activities=rsvp_service.historical_activities,
    removed_activities=rsvp_service.removed_activities,
    has_confirmed_participant=rsvp_service.has_confirmed_participant,
    can_cancel_after_start=attendance_service.can_cancel_after_start,
    change=rsvp_service.change_activity,
    withdraw=rsvp_service.withdraw_active,
    attendance=_activity_changed,
    record_chat_cancellation=chat_service.record_cancellation,
    seat_counts=rsvp_service.seat_counts,
    occupied_counts=rsvp_service.occupied_counts,
    venue_member_activities=rsvp_service.venue_member_activities,
    viewer_rsvps=rsvp_service.viewer_rsvps,
    member_activities=rsvp_service.member_activities,
    shared_hosts=rsvp_service.shared_activity_users,
    last_levels=rsvp_service.last_levels,
)
app.state.create_gear = gear_service.create_initial
app.state.rsvp_hooks = rsvp_service.RsvpHooks(
    impression_belongs=recommend_service.impression_belongs
)
app.state.consent_hooks = ConsentHooks(research_withdrawn=account_service.forget_research)
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(users_router)
app.include_router(account_router)
app.include_router(regions_router)
app.include_router(catalog_router)
app.include_router(me_router)
app.include_router(activities_router)
app.include_router(rsvp_router)
app.include_router(attendance_router)
app.include_router(prediction_router)
app.include_router(chat_router)
app.include_router(gear_router)
app.include_router(grouping_router)
app.include_router(notifications_router)
app.include_router(recommend_router)
app.include_router(share_router)
app.include_router(profiles_router)
app.include_router(media_router)
app.include_router(media_write_router)
app.include_router(realtime_router)


@app.middleware("http")
async def request_context(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    incoming = request.headers.get("X-Request-ID", "")
    request_id = incoming if re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", incoming) else uuid4().hex
    request.state.request_id = request_id
    structlog.contextvars.clear_contextvars()
    structlog.contextvars.bind_contextvars(request_id=request_id)
    try:
        try:
            response = await call_next(request)
        except Exception as exc:
            logger.error("request_failed", exception_type=type(exc).__name__)
            response = error_response(request, 500, "INTERNAL_ERROR", "An internal error occurred")
        response.headers["X-Request-ID"] = request_id
        logger.info("request_completed", method=request.method, status_code=response.status_code)
        return response
    finally:
        structlog.contextvars.clear_contextvars()


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException) -> Response:
    response = error_response(request, exc.status_code, f"HTTP_{exc.status_code}", "Request failed")
    if exc.headers:
        response.headers.update(exc.headers)
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, _exc: RequestValidationError) -> Response:
    return error_response(request, 422, "VALIDATION_FAILED", "Request validation failed")


@app.exception_handler(ApiError)
async def api_error(request: Request, exc: ApiError) -> Response:
    return error_response(request, exc.status, exc.code, exc.message)
