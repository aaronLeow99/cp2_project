from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.gear import GearItemInput
from gatherx.core.security import require_user_id
from gatherx.modules.gear import service
from gatherx.modules.gear.schemas import GearList, GearRename, GearSeen

router = APIRouter(
    prefix="/api/v1/activities/{activity_id}/gear",
    tags=["gear"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 404, 409, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
UserId = Annotated[UUID, Depends(require_user_id)]


@router.get("")
def gear_list(
    activity_id: UUID, session: SessionDep, user_id: UserId, response: Response
) -> GearList:
    response.headers["Cache-Control"] = "no-store"
    return service.read(session, activity_id, user_id)


@router.post("", status_code=201)
def add_gear(activity_id: UUID, data: GearItemInput, session: SessionDep, user_id: UserId) -> UUID:
    return service.add(session, activity_id, user_id, data)


@router.patch("/{item_id}", status_code=204)
def rename_gear(
    activity_id: UUID,
    item_id: UUID,
    data: GearRename,
    request: Request,
    session: SessionDep,
    user_id: UserId,
) -> None:
    service.rename(session, activity_id, user_id, item_id, data.label, request.state.request_id)


@router.delete("/{item_id}", status_code=204)
def remove_gear(activity_id: UUID, item_id: UUID, session: SessionDep, user_id: UserId) -> None:
    service.remove(session, activity_id, user_id, item_id)


@router.put("/{item_id}/check", status_code=204)
def check_gear(activity_id: UUID, item_id: UUID, session: SessionDep, user_id: UserId) -> None:
    service.use_item(session, activity_id, user_id, item_id, "personal", True)


@router.delete("/{item_id}/check", status_code=204)
def uncheck_gear(activity_id: UUID, item_id: UUID, session: SessionDep, user_id: UserId) -> None:
    service.use_item(session, activity_id, user_id, item_id, "personal", False)


@router.put("/{item_id}/claim", status_code=204)
def claim_gear(activity_id: UUID, item_id: UUID, session: SessionDep, user_id: UserId) -> None:
    service.use_item(session, activity_id, user_id, item_id, "shared", True)


@router.delete("/{item_id}/claim", status_code=204)
def release_gear(activity_id: UUID, item_id: UUID, session: SessionDep, user_id: UserId) -> None:
    service.use_item(session, activity_id, user_id, item_id, "shared", False)


@router.patch("/{item_id}/claim", status_code=204)
def see_gear_rename(
    activity_id: UUID, item_id: UUID, data: GearSeen, session: SessionDep, user_id: UserId
) -> None:
    service.seen(session, activity_id, user_id, item_id, data.label_version)
