from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.users import service
from gatherx.modules.users.schemas import (
    Consent,
    ConsentGrant,
    DeviceRegistration,
    DeviceRegistrationView,
    Interest,
    Profile,
    ProfilePatch,
    Settings,
    SettingsPatch,
    UsernameChange,
)

router = APIRouter(
    prefix="/api/v1",
    tags=["users"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
CurrentUserId = Annotated[UUID, Depends(require_user_id)]


@router.post("/devices", responses={409: {"model": ErrorEnvelope}})
def register_device(
    data: DeviceRegistration,
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
) -> DeviceRegistrationView:
    response.headers["Cache-Control"] = "no-store"
    return service.register_device(session, user_id, data)


@router.delete("/devices/{device_id}", status_code=204, responses={404: {"model": ErrorEnvelope}})
def revoke_device(device_id: UUID, session: SessionDep, user_id: CurrentUserId) -> Response:
    service.revoke_device(session, user_id, device_id)
    return Response(status_code=204)


@router.get("/users/me")
def get_profile(response: Response, session: SessionDep, user_id: CurrentUserId) -> Profile:
    response.headers["Cache-Control"] = "no-store"
    return service.get_profile(session, user_id)


@router.patch("/users/me", responses={409: {"model": ErrorEnvelope}})
def patch_profile(patch: ProfilePatch, session: SessionDep, user_id: CurrentUserId) -> Profile:
    return service.patch_profile(session, user_id, patch)


@router.put("/users/me/username", responses={409: {"model": ErrorEnvelope}})
def change_username(data: UsernameChange, session: SessionDep, user_id: CurrentUserId) -> Profile:
    """Change the username, once every 30 days (`USERNAME_CHANGE_TOO_SOON`).

    The old name leads to the profile for 90 days and is never given to anyone else.
    """
    return service.change_username(session, user_id, data.username)


@router.get("/users/me/settings")
def get_settings(response: Response, session: SessionDep, user_id: CurrentUserId) -> Settings:
    """The user's display settings; `locale` is null until one is saved (follow the browser)."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_settings(session, user_id)


@router.patch("/users/me/settings")
def patch_settings(patch: SettingsPatch, session: SessionDep, user_id: CurrentUserId) -> Settings:
    """Change the fields sent. The first change creates the row; send the locale shown with it."""
    return service.patch_settings(session, user_id, patch)


@router.put("/users/me/interests")
def replace_interests(
    interests: list[Interest], session: SessionDep, user_id: CurrentUserId
) -> list[Interest]:
    return service.set_interests(session, user_id, interests)


@router.post("/consents", status_code=201)
def grant_consent(data: ConsentGrant, session: SessionDep, user_id: CurrentUserId) -> Consent:
    return service.grant_consent(session, user_id, data)


@router.delete("/consents/{consent_id}", status_code=204, responses={404: {"model": ErrorEnvelope}})
def withdraw_consent(
    consent_id: UUID, request: Request, session: SessionDep, user_id: CurrentUserId
) -> Response:
    hooks = cast(service.ConsentHooks, request.app.state.consent_hooks)
    service.withdraw_consent(session, user_id, consent_id, hooks)
    return Response(status_code=204)
