from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope, error_response
from gatherx.core.security import optional_user_id
from gatherx.modules.media.exceptions import MediaNotFound
from gatherx.modules.profiles import service
from gatherx.modules.profiles.schemas import HistoryPage, ProfileStats, ProfileView
from gatherx.modules.users.schemas import ProfileMediaKind

router = APIRouter(
    prefix="/api/v1",
    tags=["profiles"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 404, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
Viewer = Annotated[UUID | None, Depends(optional_user_id)]
media_router = APIRouter(tags=["media"])
_MEDIA_HEADERS = {
    "Cache-Control": "private, no-cache",
    "Vary": "Cookie, Authorization",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}


@media_router.get(
    "/media/{kind}/{file_id}.webp",
    response_class=Response,
    responses={
        200: {"content": {"image/webp": {"schema": {"type": "string", "format": "binary"}}}},
        304: {"description": "Authorized image is unchanged"},
        401: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
def get_profile_media(
    kind: str, file_id: str, request: Request, session: SessionDep, viewer: Viewer
) -> Response:
    try:
        parsed_id = UUID(file_id)
        image = service.get_media(session, viewer, ProfileMediaKind(kind), parsed_id)
    except ValueError, MediaNotFound:
        missing = MediaNotFound()
        response = error_response(request, missing.status, missing.code, missing.message)
        response.headers.update(_MEDIA_HEADERS)
        return response
    etag = f'"{parsed_id.hex}-1"'
    headers = {**_MEDIA_HEADERS, "ETag": etag}
    # Compare weakly on GET, after visibility and existence have been checked.
    condition = request.headers.get("If-None-Match", "")
    if condition.strip() == "*" or etag in {
        tag.strip().removeprefix("W/") for tag in condition.split(",")
    }:
        return Response(status_code=304, headers=headers)
    return Response(image, media_type="image/webp", headers=headers)


@router.get("/users/{username}")
def get_profile(
    username: str, response: Response, session: SessionDep, viewer: Viewer
) -> ProfileView:
    """The profile header, if the owner's `profile_visibility` lets this viewer see it.

    A username its owner gave up in the last 90 days answers too: `username` is then the current
    name, for the client to move the link to.
    """
    response.headers["Cache-Control"] = "no-store"
    return service.get_profile(session, viewer, username)


@router.get("/users/{username}/stats")
def get_stats(
    username: str, response: Response, session: SessionDep, viewer: Viewer
) -> ProfileStats:
    """20-week heatmap and category mix from host-confirmed attendance; the owner's show-up rate."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_stats(session, viewer, username)


@router.get("/users/{username}/history")
def get_history(
    username: str,
    response: Response,
    session: SessionDep,
    viewer: Viewer,
    cursor: str | None = None,
    limit: Annotated[
        int, Query(ge=1, le=service.MAX_HISTORY_LIMIT)
    ] = service.DEFAULT_HISTORY_LIMIT,
) -> HistoryPage:
    """Past activities, newest first. Others see hosted and verifiably attended public ones."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_history(session, viewer, username, cursor=cursor, limit=limit)
