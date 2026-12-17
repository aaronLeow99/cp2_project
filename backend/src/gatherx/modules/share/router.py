from html import escape
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope, error_response
from gatherx.modules.share import service
from gatherx.modules.share.schemas import ShareClickRequest, SharePreview

router = APIRouter(tags=["share"], responses={422: {"model": ErrorEnvelope}})
SessionDep = Annotated[Session, Depends(get_session)]
_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
_OG_ART = frozenset(("badminton", "futsal", "board-games"))


@router.get("/share/activity/{slug}", response_class=HTMLResponse)
def share_page(slug: str, session: SessionDep) -> HTMLResponse:
    """The crawler and browser both receive the same metadata page."""
    data = service.preview(session, slug)
    origin = get_settings().web_origin.rstrip("/")
    title = data.title if data else "GatherX"
    description = (
        f"{data.category_name} in {data.area_name}"
        if data and data.area_name
        else data.category_name
        if data
        else "Find your people. Fill the table."
    )
    canonical = f"{origin}/share/activity/{slug}" if data else f"{origin}/"
    image = data.category_code if data and data.category_code in _OG_ART else "gatherx"
    robots = '<meta name="robots" content="noindex">' if data is None or data.unlisted else ""
    content = f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)}</title>
{robots}
<meta property="og:type" content="website">
<meta property="og:site_name" content="GatherX">
<meta property="og:title" content="{escape(title)}">
<meta property="og:description" content="{escape(description)}">
<meta property="og:url" content="{escape(canonical)}">
<meta property="og:image" content="{escape(f"{origin}/og/{image}.png")}">
<script src="/share-entry.js" defer></script>
</head><body data-share-visible="{str(data is not None).lower()}">
<main><a href="/">Open GatherX</a></main>
</body></html>"""
    return HTMLResponse(content, headers=_HEADERS)


@router.get(
    "/api/v1/share/activity/{slug}",
    response_model=SharePreview,
    responses={404: {"model": ErrorEnvelope}},
)
def share_preview(
    slug: str, response: Response, request: Request, session: SessionDep
) -> SharePreview | Response:
    data = service.preview(session, slug)
    if data is None:
        missing = error_response(request, 404, "ACTIVITY_NOT_FOUND", "Activity not found")
        missing.headers.update(_HEADERS)
        return missing
    response.headers.update(_HEADERS)
    return data


@router.post("/api/v1/share/activity/{slug}/click", status_code=204)
def share_click(slug: str, payload: ShareClickRequest, session: SessionDep) -> Response:
    service.count_click(session, slug, payload.ref)
    return Response(status_code=204, headers=_HEADERS)
