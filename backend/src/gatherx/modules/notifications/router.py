from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.notifications import service
from gatherx.modules.notifications.schemas import NotificationPage, UnreadCount

router = APIRouter(
    prefix="/api/v1",
    tags=["notifications"],
    responses={401: {"model": ErrorEnvelope}, 422: {"model": ErrorEnvelope}},
)
SessionDep = Annotated[Session, Depends(get_session)]
UserId = Annotated[UUID, Depends(require_user_id)]


@router.get(
    "/activities/{activity_id}/ics",
    tags=["activities"],
    response_class=Response,
    responses={
        200: {"content": {"text/calendar": {"schema": {"type": "string"}}}},
        404: {"model": ErrorEnvelope},
    },
)
def download_calendar(activity_id: str, session: SessionDep, user_id: UserId) -> Response:
    """Export an activity by its UUID or public slug as an iCalendar file."""
    return Response(
        service.download_calendar(session, activity_id, user_id),
        media_type="text/calendar",
        headers={
            "Content-Disposition": 'attachment; filename="gatherx.ics"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/notifications")
def list_notifications(
    session: SessionDep,
    user_id: UserId,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    cursor: UUID | None = None,
    reminders_only: bool = False,
) -> NotificationPage:
    """The caller's in-app notifications, newest first, with the unread count (T-W5.02)."""
    response.headers["Cache-Control"] = "no-store"
    return service.inbox(session, user_id, cursor, limit, reminders_only=reminders_only)


@router.post(
    "/notifications/{notification_id}/opened",
    status_code=204,
    responses={404: {"model": ErrorEnvelope}},
)
def open_notification(notification_id: UUID, session: SessionDep, user_id: UserId) -> None:
    """Mark one notification read; reading it again changes nothing."""
    service.open_notification(session, user_id, notification_id)


@router.post("/notifications/read-all")
def read_all_notifications(session: SessionDep, user_id: UserId) -> UnreadCount:
    """Mark every notification made up to now read; returns what is still unread."""
    return UnreadCount(unread_count=service.read_all(session, user_id))
