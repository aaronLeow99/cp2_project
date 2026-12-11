from uuid import UUID

from pydantic import BaseModel

from gatherx.modules.activities.schemas import ActivityView


class RecommendationItem(BaseModel):
    """One served card. Send `impression_id` back with view and click events (§11.2)."""

    impression_id: UUID
    position: int
    activity: ActivityView


class RecommendationList(BaseModel):
    recommendation_id: UUID
    items: list[RecommendationItem]
