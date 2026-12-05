import re
from collections.abc import Awaitable, Callable
from uuid import uuid4

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException

from gatherx.core.errors import error_response
from gatherx.core.health import router

structlog.configure(
    processors=[
        structlog.contextvars.merge_contextvars,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        structlog.processors.add_log_level,
        structlog.processors.JSONRenderer(),
    ],
)
logger = structlog.get_logger()
app = FastAPI(title="GatherX", version="0.1.0")
app.include_router(router)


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
