from datetime import UTC, datetime
from enum import StrEnum
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from gatherx.modules.activities.schemas import ActivityView


class RecommendationItem(BaseModel):
    """Send view and click events only when the served card has an impression ID."""

    impression_id: UUID | None
    position: int
    activity: ActivityView


class RecommendationList(BaseModel):
    recommendation_id: UUID
    items: list[RecommendationItem]


class RecommendationEventType(StrEnum):
    VIEW = "view"  # card at least 50% visible for at least 1 s (§11.2)
    CLICK = "click"  # the served card was activated


class RecommendationEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    impression_id: UUID
    type: RecommendationEventType
    occurred_at: AwareDatetime

    @field_validator("occurred_at")
    @classmethod
    def to_utc(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


class RecommendationEvents(BaseModel):
    model_config = ConfigDict(extra="forbid")
    events: list[RecommendationEvent] = Field(min_length=1, max_length=50)
