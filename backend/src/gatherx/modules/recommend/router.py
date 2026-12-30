from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.activities.service import ActivityRsvpHooks
from gatherx.modules.recommend import service
from gatherx.modules.recommend.schemas import RecommendationEvents, RecommendationList

router = APIRouter(
    prefix="/api/v1",
    tags=["recommendations"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
CurrentUserId = Annotated[UUID, Depends(require_user_id)]


@router.get("/recommendations")
def recommendations(
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    browse: bool = False,
) -> RecommendationList:
    """For You: at most 10 cards. Browse mode uses interests and the saved browse region."""
    response.headers["Cache-Control"] = "no-store"
    hooks = cast(ActivityRsvpHooks, request.app.state.activity_rsvp_hooks)
    return service.recommend(session, user_id, request.state.request_id, hooks, browse=browse)


@router.post("/recommendations/events", status_code=204)
def recommendation_events(
    batch: RecommendationEvents, session: SessionDep, user_id: CurrentUserId
) -> Response:
    """Views and clicks of served cards, batched by the web client (§11.2)."""
    service.record_events(session, user_id, batch)
    return Response(status_code=204)
