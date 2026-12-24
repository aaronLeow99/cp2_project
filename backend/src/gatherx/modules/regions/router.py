from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorEnvelope
from gatherx.modules.regions import service
from gatherx.modules.regions.schemas import RegionList

# Public reference data (no auth): signup, onboarding and logged-out browsing need it.
# Keep the existing activities tag for client compatibility.
router = APIRouter(prefix="/api/v1", tags=["activities"])
_CACHE = "public, max-age=3600"


@router.get("/regions", responses={422: {"model": ErrorEnvelope}})
def list_regions(
    response: Response,
    session: Annotated[Session, Depends(get_session)],
    include_empty: Annotated[
        bool, Query(description="Include states and federal territories with no seeded areas.")
    ] = False,
) -> RegionList:
    response.headers["Cache-Control"] = _CACHE
    return service.list_regions(session, include_empty=include_empty)
