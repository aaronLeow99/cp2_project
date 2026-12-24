from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated
from uuid import UUID, uuid4

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import InvalidTokenError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_session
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


@dataclass(frozen=True)
class AccessSession:
    user_id: UUID
    family_id: UUID | None


def issue_access_token(
    user_id: UUID, secret: str, now: datetime, *, family_id: UUID | None = None
) -> str:
    claims = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + _ACCESS_DURATION,
        "jti": str(uuid4()),
        "iss": _ISSUER,
    }
    if family_id is not None:
        claims["sid"] = str(family_id)
    return jwt.encode(claims, secret, algorithm=_ALGORITHM)


def require_access(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    secret: Annotated[str, Depends(get_signing_key)],
    session: Annotated[Session, Depends(get_session)],
) -> AccessSession:
    """The signed-in user and the login (refresh-token family) this request comes from."""
    token = (
        credentials.credentials if credentials is not None else request.cookies.get(ACCESS_COOKIE)
    )
    if not token:
        raise InvalidCredentials
    if credentials is None and request.method not in {"GET", "HEAD", "OPTIONS"}:
        require_csrf(request, secret)
    return _authenticated(request, session, token, secret)


def require_user_id(access: Annotated[AccessSession, Depends(require_access)]) -> UUID:
    return access.user_id


def optional_user_id(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    secret: Annotated[str, Depends(get_signing_key)],
    session: Annotated[Session, Depends(get_session)],
) -> UUID | None:
    """The signed-in user, or None without a token. A token that does not verify is still a 401."""
    token = (
        credentials.credentials if credentials is not None else request.cookies.get(ACCESS_COOKIE)
    )
    if not token:
        return None
    return _authenticated(request, session, token, secret).user_id


def _authenticated(request: Request, session: Session, token: str, secret: str) -> AccessSession:
    access = decode_access_session(token, secret)
    try:
        with session.begin():  # The endpoint service owns its separate transaction.
            request.app.state.validate_access_session(session, access)
    except SQLAlchemyError as exc:
        raise AuthUnavailable from exc
    return access


def decode_access_session(token: str, secret: str) -> AccessSession:
    try:
        claims = jwt.decode(
            token,
            secret,
            algorithms=[_ALGORITHM],
            issuer=_ISSUER,
            options={"require": ["sub", "iat", "exp", "jti", "iss"]},
        )
        family = UUID(claims["sid"]) if "sid" in claims else None
        return AccessSession(UUID(claims["sub"]), family)
    except (InvalidTokenError, ValueError, TypeError) as exc:
        raise InvalidCredentials from exc
