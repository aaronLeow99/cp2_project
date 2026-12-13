import asyncio
from dataclasses import dataclass
from time import monotonic
from uuid import UUID, uuid4

import structlog
from fastapi import APIRouter, WebSocket
from redis.asyncio.client import PubSub
from redis.exceptions import RedisError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

from gatherx.core.database import get_engine
from gatherx.core.errors import ApiError
from gatherx.core.security import (
    AuthUnavailable,
    InvalidCredentials,
    decode_access_token,
    get_signing_key,
)
from gatherx.core.web_session import ACCESS_COOKIE, check_origin
from gatherx.integrations.realtime import subscribe_activity
from gatherx.modules.activities.service import is_activity_owner
from gatherx.modules.rsvp.service import has_activity_seat
from gatherx.modules.users.service import get_account_roles
from gatherx.realtime.schemas import ActivityCancelled, RsvpUpdated, parse_activity_event

router = APIRouter()
logger = structlog.get_logger()
_RECHECK_SECONDS = 5


@dataclass(frozen=True)
class Member:
    user_id: UUID
    organiser: bool
    seat: bool

    @property
    def allowed(self) -> bool:
        return self.organiser or self.seat


def _socket_token(socket: WebSocket) -> str:
    if socket.url.query:
        raise InvalidCredentials
    authorization = socket.headers.get("authorization")
    if authorization is not None:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token:
            raise InvalidCredentials
        check_origin(socket, required=False)
        return token
    check_origin(socket)
    cookie = socket.cookies.get(ACCESS_COOKIE)
    if not cookie:
        raise InvalidCredentials
    return cookie


def _membership(activity_id: UUID, token: str) -> Member:
    user_id = decode_access_token(token, get_signing_key())
    with Session(get_engine()) as session:
        roles = get_account_roles(session, user_id)
        organiser = "organiser" in roles and is_activity_owner(session, activity_id, user_id)
        seat = "participant" in roles and has_activity_seat(session, activity_id, user_id)
    return Member(user_id, organiser, seat)


async def _send_events(
    socket: WebSocket, subscription: PubSub, activity_id: UUID, token: str
) -> None:
    checked_at = monotonic()
    while True:
        message = await subscription.get_message(ignore_subscribe_messages=True, timeout=1)
        event = parse_activity_event(message["data"], activity_id) if message else None
        if event is None and monotonic() - checked_at < _RECHECK_SECONDS:
            continue
        member = await run_in_threadpool(_membership, activity_id, token)
        checked_at = monotonic()
        own_rsvp = isinstance(event, RsvpUpdated) and event.payload.user_id == member.user_id
        if (
            event is not None
            and (member.allowed or own_rsvp or isinstance(event, ActivityCancelled))
            and (not isinstance(event, RsvpUpdated) or own_rsvp or member.organiser)
        ):
            await socket.send_json(event.model_dump(mode="json"))
        if not member.allowed:
            await socket.close(code=1008)
            return


async def _wait_for_disconnect(socket: WebSocket) -> None:
    while (await socket.receive())["type"] != "websocket.disconnect":
        pass


@router.websocket("/ws/activities/{activity_id}")
async def activity_socket(socket: WebSocket, activity_id: UUID) -> None:
    request_id = uuid4().hex
    try:
        token = _socket_token(socket)
        member = await run_in_threadpool(_membership, activity_id, token)
        if not member.allowed:
            await socket.close(code=1008)
            return
        async with subscribe_activity(activity_id) as subscription:
            await socket.accept(headers=[(b"x-request-id", request_id.encode("ascii"))])
            sender = asyncio.create_task(_send_events(socket, subscription, activity_id, token))
            receiver = asyncio.create_task(_wait_for_disconnect(socket))
            try:
                done, _ = await asyncio.wait(
                    (sender, receiver), return_when=asyncio.FIRST_COMPLETED
                )
                for task in done:
                    task.result()
            finally:
                sender.cancel()
                receiver.cancel()
                await asyncio.gather(sender, receiver, return_exceptions=True)
    except AuthUnavailable, RedisError, SQLAlchemyError:
        await socket.close(code=1013)
    except ApiError:
        await socket.close(code=1008)
    except WebSocketDisconnect:
        pass
    finally:
        logger.info("activity_socket_closed", request_id=request_id)
