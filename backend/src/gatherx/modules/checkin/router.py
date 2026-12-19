from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.checkin import service
from gatherx.modules.checkin.schemas import AttendancePage, AttendanceResult, AttendanceUpdate

router = APIRouter(
    prefix="/api/v1/activities",
    tags=["attendance"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 404, 409, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
UserId = Annotated[UUID, Depends(require_user_id)]


@router.get("/{activity_id}/attendance")
def list_attendance(
    activity_id: UUID,
    response: Response,
    session: SessionDep,
    user_id: UserId,
    cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> AttendancePage:
    response.headers["Cache-Control"] = "no-store"
    return service.read_attendance(session, activity_id, user_id, cursor, limit)


@router.put("/{activity_id}/attendance")
def verify_attendance(
    activity_id: UUID,
    data: AttendanceUpdate,
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: UserId,
) -> AttendanceResult:
    response.headers["Cache-Control"] = "no-store"
    return service.verify_attendance(session, activity_id, user_id, data, request.state.request_id)
