from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.prediction import service
from gatherx.modules.prediction.schemas import ActivityRisk

router = APIRouter(prefix="/api/v1/activities", tags=["risk"])


@router.get(
    "/{activity_id}/risk",
    responses={code: {"model": ErrorEnvelope} for code in (401, 404, 422, 503)},
)
def get_activity_risk(
    activity_id: UUID,
    response: Response,
    session: Annotated[Session, Depends(get_session)],
    user_id: Annotated[UUID, Depends(require_user_id)],
) -> ActivityRisk:
    """Whether too few people may come on the day. Only the host can ask; anyone else gets 404.

    The answer is about the whole activity. It is null outside the 24 hours before the start, with
    fewer than five participants besides the host, and while there are too few attendance records.
    """
    response.headers["Cache-Control"] = "no-store"
    return service.activity_risk(session, activity_id, user_id)
