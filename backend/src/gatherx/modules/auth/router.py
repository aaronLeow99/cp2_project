from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Request, Response
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ApiError, ErrorEnvelope, error_response
from gatherx.core.redis_client import get_redis
from gatherx.core.security import InvalidCredentials, get_signing_key
from gatherx.core.web_session import (
    CLIENT_HEADER,
    REFRESH_COOKIE,
    BrowserRequestDenied,
    check_origin,
    clear_session,
    require_csrf,
    set_csrf,
    set_session,
)
from gatherx.modules.auth import service
from gatherx.modules.auth.schemas import (
    Credentials,
    RefreshRequest,
    Registration,
    RegistrationAccepted,
    TokenPair,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"], responses={422: {"model": ErrorEnvelope}})
SessionDep = Annotated[Session, Depends(get_session)]
RedisDep = Annotated[Redis, Depends(get_redis)]
SigningKey = Annotated[str, Depends(get_signing_key)]
WebClient = Annotated[Literal["web"] | None, Header(alias=CLIENT_HEADER)]


class RefreshBodyRequired(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Provide a refresh token"


def _browser_response() -> Response:
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


def _refresh_token(
    data: RefreshRequest | None, request: Request, client: WebClient, secret: str | None = None
) -> str | None:
    if client == "web":
        require_csrf(request, secret if secret is not None else get_signing_key())
        return request.cookies.get(REFRESH_COOKIE)
    if data is None:
        raise RefreshBodyRequired
    return data.refresh_token.get_secret_value()


def _browser_session(pair: TokenPair, secret: str) -> Response:
    response = _browser_response()
    set_session(response, pair.access_token, pair.refresh_token, pair.expires_in, secret)
    return response


@router.get(
    "/csrf",
    status_code=204,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
def bootstrap_csrf(request: Request, secret: SigningKey, client: WebClient = None) -> Response:
    if client != "web":
        raise BrowserRequestDenied
    check_origin(request, required=False)
    response = _browser_response()
    set_csrf(response, request.cookies.get(REFRESH_COOKIE, ""), secret)
    return response


@router.post(
    "/register",
    status_code=202,
    responses={
        403: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
def register(
    data: Registration,
    request: Request,
    session: SessionDep,
    redis: RedisDep,
    client: WebClient = None,
) -> RegistrationAccepted:
    if client == "web":
        require_csrf(request, get_signing_key())
    service.limit_attempt(redis, "register", data.email)
    service.register(session, data)
    return RegistrationAccepted()


@router.post(
    "/login",
    response_model=TokenPair,
    responses={
        204: {"description": "Browser session cookies set"},
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
def login(
    data: Credentials,
    request: Request,
    response: Response,
    session: SessionDep,
    redis: RedisDep,
    secret: SigningKey,
    client: WebClient = None,
) -> TokenPair | Response:
    if client == "web":
        require_csrf(request, secret)
    service.limit_attempt(redis, "login", data.email)
    pair = service.login(session, data, secret)
    if client == "web":
        return _browser_session(pair, secret)
    response.headers["Cache-Control"] = "no-store"
    return pair


@router.post(
    "/refresh",
    response_model=TokenPair,
    responses={
        204: {"description": "Browser session cookies rotated"},
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
def refresh(
    request: Request,
    response: Response,
    session: SessionDep,
    secret: SigningKey,
    data: RefreshRequest | None = None,
    client: WebClient = None,
) -> TokenPair | Response:
    raw_token = _refresh_token(data, request, client, secret)
    try:
        if raw_token is None:
            raise InvalidCredentials
        pair = service.refresh(session, raw_token, secret)
    except InvalidCredentials as exc:
        if client != "web":
            raise
        denied = error_response(request, exc.status, exc.code, exc.message)
        clear_session(denied)
        denied.headers["Cache-Control"] = "no-store"
        return denied
    if client == "web":
        return _browser_session(pair, secret)
    response.headers["Cache-Control"] = "no-store"
    return pair


@router.post(
    "/logout",
    status_code=204,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
def logout(
    request: Request,
    session: SessionDep,
    data: RefreshRequest | None = None,
    client: WebClient = None,
) -> Response:
    raw_token = _refresh_token(data, request, client)
    if raw_token is not None:
        service.logout(session, raw_token)
    response = _browser_response()
    if client == "web":
        clear_session(response)
    return response
