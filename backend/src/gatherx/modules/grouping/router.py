from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.redis_client import get_redis
from gatherx.core.security import require_user_id
from gatherx.modules.grouping import service
from gatherx.modules.grouping.schemas import (
    ConfirmTeams,
    SetResult,
    SuggestTeams,
    TeamList,
    TeamSuggestion,
)

router = APIRouter(
    prefix="/api/v1/activities/{activity_id}/teams",
    tags=["teams"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 404, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
RedisDep = Annotated[Redis, Depends(get_redis)]
UserId = Annotated[UUID, Depends(require_user_id)]
_conflict: dict[int | str, dict[str, object]] = {409: {"model": ErrorEnvelope}}


@router.get("")
def get_teams(
    activity_id: UUID, session: SessionDep, user_id: UserId, response: Response
) -> TeamList:
    """The confirmed teams and their result.

    For the host and everyone with a confirmed seat or an open offer."""
    response.headers["Cache-Control"] = "no-store"
    return service.read(session, activity_id, user_id)


@router.post("/suggestion", responses={**_conflict, 429: {"model": ErrorEnvelope}})
def suggest_teams(
    activity_id: UUID,
    data: SuggestTeams,
    session: SessionDep,
    redis: RedisDep,
    user_id: UserId,
    response: Response,
) -> TeamSuggestion:
    """New teams for the host to look at and change. Nothing is saved and nobody is told."""
    response.headers["Cache-Control"] = "no-store"
    return service.suggest(session, redis, activity_id, user_id, data.team_count)


@router.put("", responses=_conflict)
def confirm_teams(
    activity_id: UUID,
    data: ConfirmTeams,
    request: Request,
    session: SessionDep,
    user_id: UserId,
    response: Response,
) -> TeamList:
    """Save the host's teams. Members see them from now on, and the chat gets one notice."""
    response.headers["Cache-Control"] = "no-store"
    return service.confirm(session, activity_id, user_id, data, request.state.request_id)


@router.put("/result", responses=_conflict)
def set_result(
    activity_id: UUID, data: SetResult, session: SessionDep, user_id: UserId, response: Response
) -> TeamList:
    """Enter, change or clear the result, from the start until 24 hours after the end. Host only.

    Members see it. Nobody is told."""
    response.headers["Cache-Control"] = "no-store"
    return service.set_result(session, activity_id, user_id, data)
