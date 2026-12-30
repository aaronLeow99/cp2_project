from typing import Literal

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel


class ApiError(Exception):
    status: int
    code: str
    message: str


class ErrorBody(BaseModel):
    code: str
    message: str
    request_id: str
    details: dict[str, Literal["ok", "unavailable"]] | None = None


class ErrorEnvelope(BaseModel):
    error: ErrorBody


def error_response(
    request: Request,
    status: int,
    code: str,
    message: str,
    details: dict[str, Literal["ok", "unavailable"]] | None = None,
) -> JSONResponse:
    envelope = ErrorEnvelope(
        error=ErrorBody(
            code=code,
            message=message,
            request_id=request.state.request_id,
            details=details,
        ),
    )
    return JSONResponse(status_code=status, content=envelope.model_dump(exclude_none=True))
