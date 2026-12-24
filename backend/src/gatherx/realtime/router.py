import asyncio
import re
from dataclasses import dataclass
from time import monotonic
from typing import Annotated
from uuid import UUID, uuid4

import structlog
from fastapi import APIRouter, Depends, Request, Response, WebSocket
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from redis.asyncio.client import PubSub
from redis.exceptions import RedisError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

from gatherx.core.database import get_engine, get_session
from gatherx.core.errors import ApiError, ErrorEnvelope
from gatherx.core.security import (
    AccessSession,
    AuthUnavailable,
    InvalidCredentials,
    decode_access_session,
    get_signing_key,
)
from gatherx.core.web_session import ACCESS_COOKIE, check_origin, require_csrf
from gatherx.integrations.realtime import CONTROL_CHANNEL, subscribe_activity
from gatherx.modules.activities.service import is_activity_owner
from gatherx.modules.auth.schemas import RefreshRequest
from gatherx.modules.auth.service import require_access_session
from gatherx.modules.rsvp.service import has_activity_seat
from gatherx.realtime import tickets
from gatherx.realtime.multiplex import Hub, Peer, serve
from gatherx.realtime.schemas import (
    ActivityCancelled,
    RsvpUpdated,
    WebSocketTicket,
    parse_activity_event,
)

router = APIRouter()
logger = structlog.get_logger()
_RECHECK_SECONDS = 5
_TICKET_SHAPE = re.compile(r"[A-Za-z0-9_-]{43}")
_bearer = HTTPBearer(auto_error=False)


@router.post(
    "/api/v1/ws-tickets",
    status_code=201,
    tags=["realtime"],
    responses={status: {"model": ErrorEnvelope} for status in (401, 403, 422, 503)},
)
def websocket_ticket(
    request: Request,
    response: Response,
    session: Annotated[Session, Depends(get_session)],
    secret: Annotated[str, Depends(get_signing_key)],
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    data: RefreshRequest | None = None,
) -> WebSocketTicket:
    with session.begin():
        if credentials is None:
            require_csrf(request, secret)
            identity = tickets.browser_identity(request, session, secret)
        else:
            if data is None:
                raise InvalidCredentials
            identity = tickets.session_identity(
                "bearer",
                session,
                secret,
                credentials.credentials,
                data.refresh_token.get_secret_value(),
            )
    response.headers["Cache-Control"] = "no-store"
    return WebSocketTicket(ticket=tickets.issue(identity))


def _consume_ticket(socket: WebSocket, token: str) -> Peer:
    identity = tickets.consume(socket, token, get_signing_key())
    return Peer(identity.user_id, identity.family_id)


@router.websocket("/ws/me")
async def web_socket(socket: WebSocket) -> None:
    request_id = uuid4().hex
    try:
        items = socket.query_params.multi_items()
        if len(items) != 1 or items[0][0] != "ticket" or not _TICKET_SHAPE.fullmatch(items[0][1]):
            raise InvalidCredentials
        peer = await run_in_threadpool(_consume_ticket, socket, items[0][1])
        hub: Hub = socket.app.state.websocket_hub
        async with hub.connect(peer):
            await socket.accept(headers=[(b"x-request-id", request_id.encode("ascii"))])
            await serve(socket, peer)
    except AuthUnavailable, RedisError, SQLAlchemyError:
        await socket.close(code=1013)
    except ApiError:
        await socket.close(code=1008)
    except WebSocketDisconnect:
        pass
    finally:
        logger.info("web_socket_closed", request_id=request_id)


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


def _membership(activity_id: UUID, token: str, secret: str) -> Member:
    access: AccessSession = decode_access_session(token, secret)
    with Session(get_engine()) as session:
        require_access_session(session, access)
        organiser = is_activity_owner(session, activity_id, access.user_id)
        seat = has_activity_seat(session, activity_id, access.user_id)
    return Member(access.user_id, organiser, seat)


async def _send_events(
    socket: WebSocket, subscription: PubSub, activity_id: UUID, token: str, secret: str
) -> None:
    checked_at = monotonic()
    while True:
        message = await subscription.get_message(ignore_subscribe_messages=True, timeout=1)
        control = message is not None and message["channel"] == CONTROL_CHANNEL.encode("ascii")
        event = (
            parse_activity_event(message["data"], activity_id) if message and not control else None
        )
        if not control and event is None and monotonic() - checked_at < _RECHECK_SECONDS:
            continue
        member = await run_in_threadpool(_membership, activity_id, token, secret)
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
        secret = get_signing_key()
        async with subscribe_activity(activity_id) as subscription:
            member = await run_in_threadpool(_membership, activity_id, token, secret)
            if not member.allowed:
                await socket.close(code=1008)
                return
            await socket.accept(headers=[(b"x-request-id", request_id.encode("ascii"))])
            sender = asyncio.create_task(
                _send_events(socket, subscription, activity_id, token, secret)
            )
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
