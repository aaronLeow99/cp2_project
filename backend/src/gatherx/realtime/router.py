import re
from typing import Annotated
from uuid import uuid4

import structlog
from fastapi import APIRouter, Depends, Request, Response, WebSocket
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from redis.exceptions import RedisError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

from gatherx.core.database import get_session
from gatherx.core.errors import ApiError, ErrorEnvelope
from gatherx.core.security import (
    AuthUnavailable,
    InvalidCredentials,
    get_signing_key,
)
from gatherx.core.web_session import require_csrf
from gatherx.modules.auth.schemas import RefreshRequest
from gatherx.realtime import tickets
from gatherx.realtime.multiplex import Hub, Peer, serve
from gatherx.realtime.schemas import WebSocketTicket

router = APIRouter()
logger = structlog.get_logger()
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
