from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.security import require_user_id
from gatherx.modules.media import service
from gatherx.modules.media.exceptions import InvalidUpload, MediaTooLarge
from gatherx.modules.media.images import LIMITS
from gatherx.modules.media.schemas import MediaUpload
from gatherx.modules.users.schemas import ProfileMediaKind

router = APIRouter(
    prefix="/api/v1/users/me",
    tags=["media"],
    responses={status: {"model": ErrorEnvelope} for status in (401, 403, 413, 415, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
Owner = Annotated[UUID, Depends(require_user_id)]
# Header and boundary allowance in addition to the file bytes. Also enforced without Content-Length.
_MULTIPART_OVERHEAD = 16 * 1024
_FORM: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                }
            }
        },
    }
}


async def _bounded_stream(request: Request, limit: int) -> AsyncGenerator[bytes]:
    remaining = limit
    async with aclosing(request.stream()) as stream:
        async for data in stream:
            remaining -= len(data)
            if remaining < 0:
                raise MediaTooLarge
            yield data


async def _upload_bytes(request: Request, kind: ProfileMediaKind) -> bytes:
    if (
        request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        != "multipart/form-data"
    ):
        raise InvalidUpload
    limit = LIMITS[kind].bytes
    body_limit = limit + _MULTIPART_OVERHEAD
    length = request.headers.get("content-length")
    if length is not None:
        try:
            size = int(length)
        except ValueError as exc:
            raise InvalidUpload from exc
        if size > body_limit:
            raise MediaTooLarge
    try:
        async with aclosing(_bounded_stream(request, body_limit)) as stream:
            form = await MultiPartParser(request.headers, stream, max_files=1, max_fields=0).parse()
    except MultiPartException as exc:
        raise InvalidUpload from exc
    try:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise InvalidUpload
        content = await file.read(limit + 1)
        if len(content) > limit:
            raise MediaTooLarge
        return content
    finally:
        await form.close()


async def _avatar_bytes(request: Request) -> bytes:
    return await _upload_bytes(request, ProfileMediaKind.AVATAR)


async def _banner_bytes(request: Request) -> bytes:
    return await _upload_bytes(request, ProfileMediaKind.BANNER)


def _upload(
    request: Request, session: Session, owner: UUID, kind: ProfileMediaKind, content: bytes
) -> MediaUpload:
    file_id = service.change(session, owner, kind, request.state.request_id, content)
    url = service.media_url(kind, file_id)
    assert url is not None
    return MediaUpload(url=url)


@router.post("/avatar", openapi_extra=_FORM)
def upload_avatar(
    request: Request,
    owner: Owner,
    session: SessionDep,
    content: Annotated[bytes, Depends(_avatar_bytes)],
) -> MediaUpload:
    return _upload(request, session, owner, ProfileMediaKind.AVATAR, content)


@router.post("/banner", openapi_extra=_FORM)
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
