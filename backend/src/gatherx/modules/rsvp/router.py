from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.integrations.realtime import signal_membership
from gatherx.modules.rsvp import service
from gatherx.modules.rsvp.schemas import (
    JoinRequest,
    LevelChange,
    PersonalRsvpPage,
    ReminderSelection,
    RosterPage,
    RsvpVersion,
    RsvpView,
)

router = APIRouter(
    prefix="/api/v1",
    tags=["rsvp"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 404, 409, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
UserId = Annotated[UUID, Depends(require_user_id)]
RequestKey = Annotated[str, Header(alias="Idempotency-Key", pattern=r"^[A-Za-z0-9._:-]{1,128}$")]


@router.get("/users/me/rsvps")
def list_my_rsvps(
    response: Response,
    session: SessionDep,
    user_id: UserId,
    activity_id: UUID | None = None,
    cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    upcoming: bool = False,
) -> PersonalRsvpPage:
    """`upcoming=true`: active RSVPs (confirmed, offered, waitlisted) not yet started, soonest
    first; the cursor stays the last RSVP id."""
    response.headers["Cache-Control"] = "no-store"
    return service.my_rsvps(session, user_id, activity_id, cursor, limit, upcoming)


@router.get("/activities/{activity_id}/rsvps")
def list_roster(
    activity_id: UUID,
    response: Response,
    session: SessionDep,
    user_id: UserId,
    cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> RosterPage:
    response.headers["Cache-Control"] = "no-store"
    return service.roster(session, activity_id, user_id, cursor, limit)


@router.post("/activities/{activity_id}/rsvps", status_code=201)
def join_activity(
    activity_id: str,
    data: JoinRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: UserId,
    key: RequestKey,
) -> RsvpView:
    response.headers["Cache-Control"] = "no-store"
    result = service.join(
        session,
        activity_id,
        user_id,
        data.version,
        key,
        request.state.request_id,
        invite_token=data.invite_token.get_secret_value() if data.invite_token else None,
        level=data.level,
        attribution=service.JoinAttribution(
            data.source, data.impression_id, request.app.state.rsvp_hooks
        ),
    )

    signal_membership(result.activity_id, user_id, request.state.request_id)
    return result


@router.post("/rsvps/{rsvp_id}/accept")
def accept_offer(
    rsvp_id: UUID,
    data: RsvpVersion,
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: UserId,
    key: RequestKey,
) -> RsvpView:
    response.headers["Cache-Control"] = "no-store"
    result = service.accept(session, rsvp_id, user_id, data.version, key, request.state.request_id)
    signal_membership(result.activity_id, user_id, request.state.request_id)
    return result


@router.put("/rsvps/{rsvp_id}/level")
def set_level(
    rsvp_id: UUID,
    data: LevelChange,
    response: Response,
    session: SessionDep,
    user_id: UserId,
) -> RsvpView:
    """Change the caller's own level for an active RSVP before the activity starts. Only the
    caller and the host see it (INV-29); nobody is notified."""
    response.headers["Cache-Control"] = "no-store"
    return service.change_level(session, rsvp_id, user_id, data.level)


@router.put("/rsvps/{rsvp_id}/reminders")
def set_reminders(
    rsvp_id: UUID,
    data: ReminderSelection,
    response: Response,
    session: SessionDep,
    user_id: UserId,
) -> ReminderSelection:
    """Replace the caller's extra reminders for a confirmed upcoming RSVP."""
    response.headers["Cache-Control"] = "no-store"
    return service.set_reminders(session, rsvp_id, user_id, data)


@router.post("/rsvps/{rsvp_id}/cancel")
def cancel_rsvp(
    rsvp_id: UUID,
    data: RsvpVersion,
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: UserId,
) -> RsvpView:
    response.headers["Cache-Control"] = "no-store"
    result = service.cancel(session, rsvp_id, user_id, data.version, request.state.request_id)
    signal_membership(result.activity_id, user_id, request.state.request_id)
    return result


@router.post("/activities/{activity_id}/rsvps/{rsvp_id}/remove")
def remove_rsvp(
    activity_id: UUID,
    rsvp_id: UUID,
    data: RsvpVersion,
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: UserId,
) -> RsvpView:
    response.headers["Cache-Control"] = "no-store"
    result = service.remove_by_host(
        session, activity_id, rsvp_id, user_id, data.version, request.state.request_id
    )
    signal_membership(result.activity_id, None, request.state.request_id)
    return result
