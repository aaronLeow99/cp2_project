from dataclasses import dataclass
from hashlib import sha256
from secrets import token_urlsafe
from typing import Literal, cast
from uuid import UUID

from redis.exceptions import RedisError
from sqlalchemy.orm import Session
from starlette.requests import HTTPConnection

from gatherx.core.database import get_engine
from gatherx.core.redis_client import get_redis
from gatherx.core.security import AuthUnavailable, InvalidCredentials, decode_access_session
from gatherx.core.web_session import ACCESS_COOKIE, REFRESH_COOKIE, check_origin
from gatherx.modules.auth.service import websocket_family

_TTL = 30


@dataclass(frozen=True)
class Identity:
    source: Literal["cookie", "bearer"]
    user_id: UUID
    family_id: UUID

    def encode(self) -> bytes:
        return f"{self.source}:{self.user_id}:{self.family_id}".encode("ascii")


def _key(ticket: str) -> str:
    return "gatherx:ws:ticket:" + sha256(ticket.encode("ascii")).hexdigest()


def browser_identity(request: HTTPConnection, session: Session, secret: str) -> Identity:
    access = request.cookies.get(ACCESS_COOKIE)
    refresh = request.cookies.get(REFRESH_COOKIE)
    if not access or not refresh:
        raise InvalidCredentials
    return session_identity("cookie", session, secret, access, refresh)


def session_identity(
    source: Literal["cookie", "bearer"],
    session: Session,
    secret: str,
    access_token: str,
    refresh_token: str,
) -> Identity:
    access = decode_access_session(access_token, secret)
    return Identity(source, access.user_id, websocket_family(session, access, refresh_token))


def issue(identity: Identity) -> str:
    token = token_urlsafe(32)
    try:
        if not get_redis().set(_key(token), identity.encode(), ex=_TTL, nx=True):
            raise AuthUnavailable
    except RedisError as exc:
        raise AuthUnavailable from exc
    return token


def consume(socket: HTTPConnection, token: str, secret: str) -> Identity:
    redis = get_redis()
    key = _key(token)
    raw = cast(bytes | None, redis.get(key))
    if raw is None:
        raise InvalidCredentials
    try:
        source, user_id, family_id = raw.decode("ascii").split(":")
        if source not in ("cookie", "bearer"):
            raise InvalidCredentials
        identity = Identity(
            cast(Literal["cookie", "bearer"], source), UUID(user_id), UUID(family_id)
        )
    except ValueError as exc:
        raise InvalidCredentials from exc

    if identity.source == "cookie":
        check_origin(socket)
        with Session(get_engine()) as session:
            if browser_identity(socket, session, secret) != identity:
                raise InvalidCredentials

    # The ticket stays usable after a failed browser binding check. A successful
    # upgrade takes it once, including when two connections race to use it.
    script = """
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    return redis.call('DEL', KEYS[1])
    """
    if cast(int, redis.eval(script, 1, key, raw)) != 1:
        raise InvalidCredentials
    return identity
