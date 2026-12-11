from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.activities.service import ActivityRsvpHooks
from gatherx.modules.recommend import service
from gatherx.modules.recommend.schemas import RecommendationList

router = APIRouter(
    prefix="/api/v1",
    tags=["recommendations"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
CurrentUserId = Annotated[UUID, Depends(require_user_id)]


@router.get("/recommendations")
def recommendations(
    request: Request, response: Response, session: SessionDep, user_id: CurrentUserId
) -> RecommendationList:
    """For You: at most 10 cards. Every call is recorded as a recommendation request (ADR 0014)."""
    response.headers["Cache-Control"] = "no-store"
    hooks = cast(ActivityRsvpHooks, request.app.state.activity_rsvp_hooks)
    return service.recommend(session, user_id, request.state.request_id, hooks)
