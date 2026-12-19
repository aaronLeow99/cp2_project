from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AttendedRsvp(BaseModel):
    model_config = ConfigDict(frozen=True)
    rsvp_id: UUID
    user_id: UUID


class AttendanceVerified(BaseModel):
    """The `attendance.verified` outbox payload: who the host verified as present.

    `attended` may be empty (everyone was marked absent). `revision` grows with every label
    written for the activity, so an older event never overwrites a newer ledger.
    """

    model_config = ConfigDict(frozen=True)
    activity_id: UUID
    category_id: UUID
    verified_at: datetime
    revision: int = Field(ge=1)
    attended: list[AttendedRsvp]


class BadgeAwarded(BaseModel):
    """The `badge.awarded` outbox payload: one earned badge and the booking behind it."""

    model_config = ConfigDict(frozen=True)
    user_id: UUID
    badge_id: UUID
    activity_id: UUID
    rsvp_id: UUID


class EarnedBadge(BaseModel):
    """A badge as a notice or a profile names it."""

    model_config = ConfigDict(frozen=True, from_attributes=True)
    badge_code: str
    category_id: UUID | None
