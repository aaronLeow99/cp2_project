from datetime import datetime, timedelta
from typing import Annotated
from uuid import UUID, uuid4

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import InvalidTokenError

from gatherx.core.config import get_settings
from gatherx.core.errors import ApiError
from gatherx.core.web_session import ACCESS_COOKIE, require_csrf

_ACCESS_DURATION = timedelta(minutes=15)
_ISSUER = "gatherx"
_ALGORITHM = "HS256"
_bearer = HTTPBearer(auto_error=False)


class InvalidCredentials(ApiError):
    status = 401
    code = "AUTH_REQUIRED"
    message = "Authentication failed"


class AuthUnavailable(ApiError):
    status = 503
    code = "SERVICE_UNAVAILABLE"
    message = "Authentication is temporarily unavailable"


def get_signing_key() -> str:
    configured = get_settings().jwt_secret
    if configured is None or len(configured.get_secret_value().encode("utf-8")) < 32:
        raise AuthUnavailable
    return configured.get_secret_value()


def issue_access_token(user_id: UUID, secret: str, now: datetime) -> str:
    return jwt.encode(
        {
            "sub": str(user_id),
            "iat": now,
            "exp": now + _ACCESS_DURATION,
            "jti": str(uuid4()),
            "iss": _ISSUER,
        },
        secret,
        algorithm=_ALGORITHM,
    )


def require_user_id(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    secret: Annotated[str, Depends(get_signing_key)],
) -> UUID:
    token = (
        credentials.credentials if credentials is not None else request.cookies.get(ACCESS_COOKIE)
    )
    if not token:
        raise InvalidCredentials
    if credentials is None and request.method not in {"GET", "HEAD", "OPTIONS"}:
        require_csrf(request, secret)
    return decode_access_token(token, secret)


def optional_user_id(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    secret: Annotated[str, Depends(get_signing_key)],
) -> UUID | None:
    """The signed-in user, or None without a token. A token that does not verify is still a 401."""
    token = (
        credentials.credentials if credentials is not None else request.cookies.get(ACCESS_COOKIE)
    )
    if not token:
        return None
    return decode_access_token(token, secret)


def decode_access_token(token: str, secret: str) -> UUID:
    try:
        claims = jwt.decode(
            token,
            secret,
            algorithms=[_ALGORITHM],
            issuer=_ISSUER,
            options={"require": ["sub", "iat", "exp", "jti", "iss"]},
        )
        return UUID(claims["sub"])
    except (InvalidTokenError, ValueError, TypeError) as exc:
        raise InvalidCredentials from exc
