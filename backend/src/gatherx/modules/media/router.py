from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.media import service
from gatherx.modules.media.schemas import MediaKind, MediaUpload
from gatherx.modules.media.uploads import UPLOAD_FORM_OPENAPI, read_upload
from gatherx.modules.users.schemas import ProfileMediaKind

router = APIRouter(
    prefix="/api/v1/users/me",
    tags=["media"],
    responses={status: {"model": ErrorEnvelope} for status in (401, 403, 413, 415, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
Owner = Annotated[UUID, Depends(require_user_id)]


async def _avatar_bytes(request: Request, _owner: Owner) -> bytes:
    return await read_upload(request, MediaKind.AVATAR)


async def _banner_bytes(request: Request, _owner: Owner) -> bytes:
    return await read_upload(request, MediaKind.BANNER)


def _upload(
    request: Request, session: Session, owner: UUID, kind: ProfileMediaKind, content: bytes
) -> MediaUpload:
    file_id = service.change(session, owner, kind, request.state.request_id, content)
    url = service.media_url(kind, file_id)
    assert url is not None
    return MediaUpload(url=url)


@router.post("/avatar", openapi_extra=UPLOAD_FORM_OPENAPI)
def upload_avatar(
    request: Request,
    owner: Owner,
    session: SessionDep,
    content: Annotated[bytes, Depends(_avatar_bytes)],
) -> MediaUpload:
    return _upload(request, session, owner, ProfileMediaKind.AVATAR, content)


@router.post("/banner", openapi_extra=UPLOAD_FORM_OPENAPI)
def upload_banner(
    request: Request,
    owner: Owner,
    session: SessionDep,
    content: Annotated[bytes, Depends(_banner_bytes)],
) -> MediaUpload:
    return _upload(request, session, owner, ProfileMediaKind.BANNER, content)


@router.delete("/avatar", status_code=204, response_class=Response)
def delete_avatar(request: Request, owner: Owner, session: SessionDep) -> None:
    service.change(session, owner, ProfileMediaKind.AVATAR, request.state.request_id, None)


@router.delete("/banner", status_code=204, response_class=Response)
def delete_banner(request: Request, owner: Owner, session: SessionDep) -> None:
    service.change(session, owner, ProfileMediaKind.BANNER, request.state.request_id, None)
