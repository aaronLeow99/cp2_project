from hashlib import sha256
from secrets import token_urlsafe
from typing import cast
from uuid import UUID

from redis.exceptions import RedisError
from sqlalchemy.orm import Session
from starlette.requests import HTTPConnection

from gatherx.core.redis_client import get_redis
from gatherx.core.security import AuthUnavailable, InvalidCredentials, decode_access_token
from gatherx.core.web_session import ACCESS_COOKIE, REFRESH_COOKIE
from gatherx.modules.auth.service import websocket_family

_TTL = 30


def _key(ticket: str) -> str:
    return "gatherx:ws:ticket:" + sha256(ticket.encode("ascii")).hexdigest()


def browser_identity(request: HTTPConnection, session: Session, secret: str) -> tuple[UUID, UUID]:
    access = request.cookies.get(ACCESS_COOKIE)
    refresh = request.cookies.get(REFRESH_COOKIE)
    if not access or not refresh:
        raise InvalidCredentials
    user_id = decode_access_token(access, secret)
    return user_id, websocket_family(session, user_id, refresh)


def issue(identity: tuple[UUID, UUID]) -> str:
    token = token_urlsafe(32)
    try:
        if not get_redis().set(_key(token), _encode(identity), ex=_TTL, nx=True):
            raise AuthUnavailable
    except RedisError as exc:
        raise AuthUnavailable from exc
    return token


def _encode(identity: tuple[UUID, UUID]) -> bytes:
    return f"{identity[0]}:{identity[1]}".encode("ascii")


def consume(ticket: str, identity: tuple[UUID, UUID]) -> None:
    # Check the browser binding and take the ticket in one Redis operation.
    script = """
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    return redis.call('DEL', KEYS[1])
    """
    if cast(int, get_redis().eval(script, 1, _key(ticket), _encode(identity))) != 1:
        raise InvalidCredentials
