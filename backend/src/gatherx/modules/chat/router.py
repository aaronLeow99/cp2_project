from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.redis_client import get_redis
from gatherx.core.security import require_user_id
from gatherx.modules.chat import service
from gatherx.modules.chat.schemas import (
    CastVote,
    ChatPage,
    CreatePoll,
    Message,
    MessagePage,
    MuteChat,
    Poll,
    ReadChat,
    SendMessage,
)

router = APIRouter(
    prefix="/api/v1",
    tags=["chat"],
    responses={401: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
)
SessionDep = Annotated[Session, Depends(get_session)]
UserId = Annotated[UUID, Depends(require_user_id)]
RedisDep = Annotated[Redis, Depends(get_redis)]
PageSize = Annotated[int, Query(ge=1, le=100)]
ActivityErrors: dict[int | str, dict[str, object]] = {
    403: {"model": ErrorEnvelope},
    404: {"model": ErrorEnvelope},
}


@router.get("/chats")
def list_chats(
    session: SessionDep,
    user_id: UserId,
    response: Response,
    limit: PageSize = 20,
    cursor: Annotated[str | None, Query(max_length=90)] = None,
) -> ChatPage:
    response.headers["Cache-Control"] = "no-store"
    return service.list_chats(session, user_id, limit, cursor)


@router.get("/activities/{activity_id}/messages", responses=ActivityErrors)
def chat_history(
    activity_id: UUID,
    session: SessionDep,
    user_id: UserId,
    response: Response,
    limit: PageSize = 30,
    before: UUID | None = None,
    after: UUID | None = None,
) -> MessagePage:
    response.headers["Cache-Control"] = "no-store"
    return service.history(session, activity_id, user_id, limit, before, after)


@router.post(
    "/activities/{activity_id}/messages",
    status_code=201,
    responses={
        **ActivityErrors,
        **{code: {"model": ErrorEnvelope} for code in (409, 429, 503)},
    },
)
def send_chat_message(
    activity_id: UUID,
    data: SendMessage,
    request: Request,
    session: SessionDep,
    redis: RedisDep,
    user_id: UserId,
) -> Message:
    return service.send(session, redis, activity_id, user_id, data, request.state.request_id)


@router.post("/activities/{activity_id}/chat/read", status_code=204, responses=ActivityErrors)
def mark_chat_read(activity_id: UUID, data: ReadChat, session: SessionDep, user_id: UserId) -> None:
    service.read_through(session, activity_id, user_id, data.message_id)


@router.put("/activities/{activity_id}/chat/mute", status_code=204, responses=ActivityErrors)
def mute_chat(activity_id: UUID, data: MuteChat, session: SessionDep, user_id: UserId) -> None:
    service.mute(session, activity_id, user_id, data.muted_until)


@router.post(
    "/activities/{activity_id}/polls",
    status_code=201,
    responses={
        **ActivityErrors,
        **{code: {"model": ErrorEnvelope} for code in (409, 429, 503)},
    },
)
def create_poll(
    activity_id: UUID,
    data: CreatePoll,
    request: Request,
    session: SessionDep,
    redis: RedisDep,
    user_id: UserId,
) -> Message:
    return service.create_poll(session, redis, activity_id, user_id, data, request.state.request_id)


@router.put(
    "/activities/{activity_id}/polls/{message_id}/vote",
    responses={**ActivityErrors, 409: {"model": ErrorEnvelope}},
)
def vote_in_poll(
    activity_id: UUID,
    message_id: UUID,
    data: CastVote,
    request: Request,
    session: SessionDep,
    user_id: UserId,
) -> Poll:
    return service.cast_vote(
        session, activity_id, message_id, user_id, data.option_id, request.state.request_id
    )


@router.delete(
    "/activities/{activity_id}/polls/{message_id}/vote",
    responses={**ActivityErrors, 409: {"model": ErrorEnvelope}},
)
def withdraw_poll_vote(
    activity_id: UUID,
    message_id: UUID,
    request: Request,
    session: SessionDep,
    user_id: UserId,
) -> Poll:
    return service.withdraw_vote(
        session, activity_id, message_id, user_id, request.state.request_id
    )
