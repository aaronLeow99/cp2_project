from enum import StrEnum
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class RegionLevel(StrEnum):
    COUNTRY = "country"
    STATE = "state"
    AREA = "area"


class RegionView(BaseModel):
    """A seeded region; centroids stay server-side (RQ1 distance only)."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    parent_id: UUID | None
    level: RegionLevel
    code: str
    name: str
    sort_order: int


class RegionList(BaseModel):
    items: list[RegionView]
