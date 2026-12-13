from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.modules.regions import service
from gatherx.modules.regions.schemas import RegionList

# Public reference data (no auth): signup, onboarding and logged-out browsing need it.
# The tag stays "activities" so the OpenAPI document and the generated client do not change.
router = APIRouter(prefix="/api/v1", tags=["activities"])
_CACHE = "public, max-age=3600"


@router.get("/regions")
def list_regions(
    response: Response, session: Annotated[Session, Depends(get_session)]
) -> RegionList:
    response.headers["Cache-Control"] = _CACHE
    return service.list_regions(session)
