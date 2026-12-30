from datetime import date, datetime
from enum import StrEnum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.users.schemas import ProfileVisibility


class ProfileRelation(StrEnum):
    """How the viewer stands to the profile's owner."""

    SELF = "self"
    # Both held or hosted a seat in the same activity, past or upcoming.
    MEMBER = "member"
    OTHER = "other"
    ANONYMOUS = "anonymous"


class ProfileView(BaseModel):
    username: str
    display_name: str
    bio: str | None
    # These URLs recheck profile visibility on every media request (ADR 0023).
    avatar_url: str | None = None
    banner_url: str | None = None
    member_since: datetime
    home_area_name: str | None
    # The optional location its owner chose (ADR 0027): a region's name, never coordinates.
    location_name: str | None = None
    relation: ProfileRelation
    # The owner's own choice; null for everyone else.
    profile_visibility: ProfileVisibility | None = None


class HeatmapDay(BaseModel):
    # A Malaysia calendar day with at least one verified attendance.
    date: date
    count: int = Field(ge=1)


class CategoryCount(BaseModel):
    category_id: UUID
    count: int = Field(ge=1)


class ShowUpRate(BaseModel):
    """attended / (attended + no_show), verified outcomes only (D-09, owner only)."""

    rate: float = Field(ge=0, le=1)
    attended: int
    no_show: int


class ProfileStats(BaseModel):
    # The last 20 weeks, ending today in Malaysia; days without attendance are left out.
    # It and `categories` count host-confirmed attendance only.
    heatmap: list[HeatmapDay]
    # All time, most attended first.
    categories: list[CategoryCount]
    # The owner only, and only from 3 verified outcomes; null otherwise.
    show_up_rate: ShowUpRate | None


type HistoryOutcome = Literal[
    "hosted",
    "going",
    "pending",
    "attended",
    "no_show",
    "unknown",
    "excused",
    "not_applicable",
    "waitlisted",
    "offered",
    "cancelled",
    "withdrawn",
    "expired",
    "removed",
]


class HistoryItem(BaseModel):
    activity_id: UUID
    public_slug: str
    title: str
    category_id: UUID
    area_name: str | None
    starts_at: datetime
    ends_at: datetime
    status: ActivityStatus
    # The owner only: what happened to them. Null for everyone else.
    outcome: HistoryOutcome | None


class HistoryPage(BaseModel):
    items: list[HistoryItem]
    next_cursor: str | None
