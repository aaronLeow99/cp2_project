from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Request, Response
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ApiError, ErrorEnvelope, error_response
from gatherx.core.redis_client import get_redis
from gatherx.core.security import (
    AccessSession,
    InvalidCredentials,
    get_signing_key,
    require_access,
)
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
from gatherx.integrations.realtime import signal_logout
from gatherx.modules.auth import service
from gatherx.modules.auth.schemas import (
    Credentials,
    EmailAddress,
    EmailLinkToken,
    PasswordChange,
    PasswordReset,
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
    secret: SigningKey,
    client: WebClient = None,
) -> RegistrationAccepted:
    if client == "web":
        require_csrf(request, secret)
    service.limit_attempt(redis, "register", data.email)
    service.register(session, data, secret, request.state.request_id)
    return RegistrationAccepted()


_MAIL_RESPONSES: dict[int | str, dict[str, object]] = {
    403: {"model": ErrorEnvelope},
    429: {"model": ErrorEnvelope},
    503: {"model": ErrorEnvelope},
}
_TOKEN_RESPONSES: dict[int | str, dict[str, object]] = {
    403: {"model": ErrorEnvelope},
    503: {"model": ErrorEnvelope},
}


@router.post("/resend-verification", status_code=202, responses=_MAIL_RESPONSES)
def resend_verification(
    data: EmailAddress,
    request: Request,
    session: SessionDep,
    redis: RedisDep,
    secret: SigningKey,
    client: WebClient = None,
) -> RegistrationAccepted:
    """Accepted for every address; mail goes only to an active, unverified account."""
    if client == "web":
        require_csrf(request, secret)
    service.limit_attempt(redis, "resend", data.email)
    service.resend_verification(session, data.email, secret, request.state.request_id)
    return RegistrationAccepted()


@router.post("/forgot-password", status_code=202, responses=_MAIL_RESPONSES)
def forgot_password(
    data: EmailAddress,
    request: Request,
    session: SessionDep,
    redis: RedisDep,
    secret: SigningKey,
    client: WebClient = None,
) -> RegistrationAccepted:
    """Accepted for every address, so the answer never tells whether an account exists."""
    if client == "web":
        require_csrf(request, secret)
    service.limit_attempt(redis, "forgot", data.email)
    service.forgot_password(session, data.email, secret, request.state.request_id)
    return RegistrationAccepted()


@router.post("/verify-email", status_code=204, responses=_TOKEN_RESPONSES)
def verify_email(
    data: EmailLinkToken,
    request: Request,
    session: SessionDep,
    secret: SigningKey,
    client: WebClient = None,
) -> Response:
    """Use a verification link once. 422 when it is invalid, expired or already used."""
    if client == "web":
        require_csrf(request, secret)
    service.verify_email(session, data.token.get_secret_value())
    return _browser_response()


@router.post("/reset-password", status_code=204, responses=_TOKEN_RESPONSES)
def reset_password(
    data: PasswordReset,
    request: Request,
    session: SessionDep,
    secret: SigningKey,
    client: WebClient = None,
) -> Response:
    """Use a reset link once. Every session and push device of the account is revoked.

    422 when the link is invalid, expired or already used.
    """
    if client == "web":
        require_csrf(request, secret)
    service.reset_password(session, data, request.state.request_id)
    response = _browser_response()
    if client == "web":
        clear_session(response)
    return response


@router.post(
    "/change-password",
    status_code=204,
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 429, 503)},
)
def change_password(
    data: PasswordChange,
    request: Request,
    session: SessionDep,
    redis: RedisDep,
    access: Annotated[AccessSession, Depends(require_access)],
) -> Response:
    """Change the password with the current one (422 `WRONG_PASSWORD` when it is not correct).

    This login stays. Every other one is signed out at once (INV-30).
    """
    service.limit_attempt(redis, "current_password", str(access.user_id))
    service.change_password(session, access, data, request.state.request_id)
    service.clear_attempts(redis, "current_password", str(access.user_id))
    return _browser_response()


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
    service.limit_attempt(redis, "login", service.login_limit_key(session, data))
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
        pair = service.refresh(session, raw_token, secret, request.state.request_id)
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
        family_id = service.logout(session, raw_token)
        if family_id is not None:
            signal_logout(family_id, request.state.request_id)
    response = _browser_response()
    if client == "web":
        clear_session(response)
    return response
