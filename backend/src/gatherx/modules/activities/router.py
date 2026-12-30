from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Path, Query, Request, Response
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.core.redis_client import get_redis
from gatherx.core.security import require_user_id
from gatherx.integrations.realtime import signal_cancelled, signal_membership
from gatherx.modules.activities import service, tags
from gatherx.modules.activities.schemas import (
    ActivityCoverUpload,
    ActivityCreate,
    ActivityPage,
    ActivityPatch,
    ActivitySearch,
    ActivityStatus,
    ActivityView,
    CancelRequest,
    CategoryList,
    EffectiveCategoryPrefs,
    HomeCategorySections,
    InviteCreate,
    InviteCreated,
    InvitePage,
    InviteToken,
    PublishRequest,
    TagView,
    VenueAddressPatch,
    VenueAddressResult,
    VenueCreate,
    VenueCreated,
    VenueSuggestion,
)
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.media.uploads import UPLOAD_FORM_OPENAPI, read_upload
from gatherx.modules.users.schemas import CategoryPrefs, CategorySelection

# Public reference data (no auth): signup, onboarding and logged-out browsing need it.
catalog_router = APIRouter(prefix="/api/v1", tags=["activities"])
_CATALOG_CACHE = "public, max-age=3600"


@catalog_router.get("/categories")
def list_categories(
    response: Response, session: Annotated[Session, Depends(get_session)]
) -> CategoryList:
    response.headers["Cache-Control"] = _CATALOG_CACHE
    return service.list_categories(session)


@catalog_router.get("/activity-tags")
def list_tags(response: Response) -> list[TagView]:
    response.headers["Cache-Control"] = _CATALOG_CACHE
    return list(tags.CATALOG)


# The signed-in user's catalogue view. Pins are stored by users; the default rule needs category
# metadata, which activities owns (D-19).
me_router = APIRouter(
    prefix="/api/v1",
    tags=["users"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 422, 503)},
)


@me_router.get("/users/me/category-prefs")
def get_category_prefs(
    response: Response,
    session: Annotated[Session, Depends(get_session)],
    user_id: Annotated[UUID, Depends(require_user_id)],
) -> EffectiveCategoryPrefs:
    """The 1 to 3 pinned categories in effect; `is_default` when derived from interests."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_category_prefs(session, user_id)


@me_router.put("/users/me/category-prefs")
def replace_category_prefs(
    prefs: CategoryPrefs,
    session: Annotated[Session, Depends(get_session)],
    user_id: Annotated[UUID, Depends(require_user_id)],
) -> CategoryPrefs:
    """Pin one to three active categories, in display order (T-W2.02, T-W2.04)."""
    return service.set_category_prefs(session, user_id, prefs)


@me_router.put("/users/me/categories")
def replace_category_selection(
    selection: CategorySelection,
    response: Response,
    session: Annotated[Session, Depends(get_session)],
    user_id: Annotated[UUID, Depends(require_user_id)],
) -> CategorySelection:
    """Save the user's interests, self-rated levels and ordered pins together."""
    response.headers["Cache-Control"] = "no-store"
    return service.set_category_selection(session, user_id, selection)


router = APIRouter(
    prefix="/api/v1/activities",
    tags=["activities"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 422, 503)},
)
SessionDep = Annotated[Session, Depends(get_session)]
RedisDep = Annotated[Redis, Depends(get_redis)]
CreateKey = Annotated[
    str | None, Header(alias="Idempotency-Key", pattern=r"^[A-Za-z0-9._:-]{1,128}$")
]
CurrentUserId = Annotated[UUID, Depends(require_user_id)]
missing: dict[int | str, dict[str, object]] = {404: {"model": ErrorEnvelope}}
change_errors: dict[int | str, dict[str, object]] = {**missing, 409: {"model": ErrorEnvelope}}


def rsvp_hooks(request: Request) -> service.ActivityRsvpHooks:
    return cast(service.ActivityRsvpHooks, request.app.state.activity_rsvp_hooks)


RsvpHooks = Annotated[service.ActivityRsvpHooks, Depends(rsvp_hooks)]


venue_errors: dict[int | str, dict[str, object]] = {
    code: {"model": ErrorEnvelope} for code in (401, 403, 422, 503)
}


@catalog_router.get("/venues", responses=venue_errors)
def list_venues(
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
    area_id: UUID | None = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    owned_only: Annotated[bool, Query(description="Only venues created by the caller")] = False,
) -> list[VenueSuggestion]:
    response.headers["Cache-Control"] = "no-store"
    return service.list_venues(session, user_id, area_id, hooks, owned_only=owned_only, q=q)


@catalog_router.post("/venues", responses={**venue_errors, 429: {"model": ErrorEnvelope}})
def create_venue(
    data: VenueCreate,
    session: SessionDep,
    user_id: CurrentUserId,
    redis: RedisDep,
    key: CreateKey = None,
) -> VenueCreated:
    return service.create_venue(session, user_id, data, redis, key)


@catalog_router.patch(
    "/venues/{venue_id}/address",
    responses={**venue_errors, **change_errors, 429: {"model": ErrorEnvelope}},
)
def replace_venue_address(
    venue_id: UUID,
    data: VenueAddressPatch,
    request: Request,
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
    redis: RedisDep,
) -> VenueAddressResult:
    response.headers["Cache-Control"] = "no-store"
    return service.replace_venue_address(
        session, user_id, venue_id, data, hooks, request.state.request_id, redis
    )


@router.post("", status_code=201, responses={**missing, 429: {"model": ErrorEnvelope}})
def create_activity(
    data: ActivityCreate,
    request: Request,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
    redis: RedisDep,
    key: CreateKey = None,
) -> ActivityView:
    create_gear = cast(service.CreateGear, request.app.state.create_gear)
    return service.create_activity(session, user_id, data, hooks, key, create_gear, redis=redis)


@router.get("")
def list_activities(
    filters: Annotated[ActivitySearch, Query()],
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> ActivityPage:
    response.headers["Cache-Control"] = "no-store"
    return service.list_activities(session, user_id, filters, hooks)


@router.get("/home-sections")
def home_category_sections(
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
    per_category: Annotated[int, Query(ge=1, le=12)] = 6,
) -> HomeCategorySections:
    """Upcoming public activities grouped by category in the viewer's saved region."""
    response.headers["Cache-Control"] = "no-store"
    return service.home_category_sections(session, user_id, hooks, per_category)


@router.get("/{activity_id}", responses=missing)
def get_activity(
    activity_id: Annotated[str, Path(description="The activity UUID or its public_slug (§9.1)")],
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> ActivityView:
    response.headers["Cache-Control"] = "no-store"
    return service.get_activity(session, user_id, activity_id, hooks)


@router.patch("/{activity_id}", responses=change_errors)
def update_activity(
    activity_id: UUID,
    data: ActivityPatch,
    request: Request,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> ActivityView:
    return service.update_activity(
        session, user_id, activity_id, data, hooks, request.state.request_id
    )


@router.post("/{activity_id}/publish", responses=change_errors)
def publish_activity(
    activity_id: UUID,
    data: PublishRequest,
    request: Request,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> ActivityView:
    result = service.transition_activity(
        session,
        user_id,
        activity_id,
        data.version,
        ActivityStatus.PUBLISHED,
        hooks,
        request.state.request_id,
        host_plays=data.host_plays,
    )
    signal_membership(activity_id, user_id, request.state.request_id)
    return result


@router.post("/{activity_id}/cancel", responses=change_errors)
def cancel_activity(
    activity_id: UUID,
    data: CancelRequest,
    request: Request,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> ActivityView:
    result = service.transition_activity(
        session,
        user_id,
        activity_id,
        data.version,
        ActivityStatus.CANCELLED,
        hooks,
        request.state.request_id,
        cancellation=data,
    )
    signal_cancelled(activity_id, result.version, request.state.request_id)
    return result


async def _cover_bytes(request: Request, _user_id: CurrentUserId) -> bytes:
    return await read_upload(request, MediaKind.COVER)


cover_upload_errors: dict[int | str, dict[str, object]] = {
    **change_errors,
    413: {"model": ErrorEnvelope},
    415: {"model": ErrorEnvelope},
    429: {"model": ErrorEnvelope},
}


@router.post(
    "/{activity_id}/cover",
    openapi_extra=UPLOAD_FORM_OPENAPI,
    responses=cover_upload_errors,
)
def upload_cover(
    activity_id: UUID,
    request: Request,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
    redis: RedisDep,
    content: Annotated[bytes, Depends(_cover_bytes)],
    version: Annotated[int | None, Query(ge=1)] = None,
) -> ActivityCoverUpload:
    return service.upload_cover(
        session, user_id, activity_id, content, hooks, redis, request.state.request_id, version
    )


@router.delete(
    "/{activity_id}/cover",
    status_code=204,
    response_class=Response,
    responses=missing,
)
def delete_cover(
    activity_id: UUID,
    request: Request,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> None:
    service.delete_cover(session, user_id, activity_id, hooks, request.state.request_id)


@router.post("/{activity_id}/invites", status_code=201, responses=change_errors)
def create_invite(
    activity_id: UUID,
    data: InviteCreate,
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> InviteCreated:
    response.headers["Cache-Control"] = "no-store"
    return service.create_invite(session, user_id, activity_id, data, hooks)


@router.get("/{activity_id}/invites", responses=missing)
def list_invites(
    activity_id: UUID,
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
    cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> InvitePage:
    response.headers["Cache-Control"] = "no-store"
    return service.list_invites(session, user_id, activity_id, hooks, cursor, limit)


@router.post("/{activity_id}/invites/redeem", responses=missing)
def redeem_invite(
    activity_id: str,
    data: InviteToken,
    response: Response,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> ActivityView:
    response.headers["Cache-Control"] = "no-store"
    return service.get_activity(
        session,
        user_id,
        activity_id,
        hooks,
        token=data.token.get_secret_value() if data.token else "",
    )


@router.delete("/{activity_id}/invites/{invite_id}", status_code=204, responses=missing)
def revoke_invite(
    activity_id: UUID,
    invite_id: UUID,
    session: SessionDep,
    user_id: CurrentUserId,
    hooks: RsvpHooks,
) -> Response:
    service.revoke_invite(session, user_id, activity_id, invite_id, hooks)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
