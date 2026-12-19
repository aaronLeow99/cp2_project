from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import optional_user_id
from gatherx.modules.profiles import service
from gatherx.modules.profiles.schemas import HistoryPage, ProfileStats, ProfileView

router = APIRouter(
    prefix="/api/v1",
    tags=["profiles"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 404, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
Viewer = Annotated[UUID | None, Depends(optional_user_id)]


@router.get("/users/{username}")
def get_profile(
    username: str, response: Response, session: SessionDep, viewer: Viewer
) -> ProfileView:
    """The profile header, if the owner's `profile_visibility` lets this viewer see it."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_profile(session, viewer, username)


@router.get("/users/{username}/stats")
def get_stats(
    username: str, response: Response, session: SessionDep, viewer: Viewer
) -> ProfileStats:
    """52-week heatmap and category mix from verified attendance; the show-up rate for the owner."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_stats(session, viewer, username)


@router.get("/users/{username}/history")
def get_history(
    username: str,
    response: Response,
    session: SessionDep,
    viewer: Viewer,
    cursor: str | None = None,
    limit: Annotated[
        int, Query(ge=1, le=service.MAX_HISTORY_LIMIT)
    ] = service.DEFAULT_HISTORY_LIMIT,
) -> HistoryPage:
    """Past activities, newest first. Others see hosted and verifiably attended public ones."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_history(session, viewer, username, cursor=cursor, limit=limit)
