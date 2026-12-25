from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from gatherx.modules.activities.schemas import ActivityStatus

AttendanceStatus = Literal["pending", "attended", "no_show", "unknown", "excused", "not_applicable"]
AttendanceSource = Literal["checkin", "organiser", "timeout", "system"]
PositiveVersion = Annotated[int, Field(strict=True, ge=1)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class CurrentLabel(BaseModel):
    """A booking's latest label; `verified` when a host or a check-in set it (INV-26)."""

    model_config = ConfigDict(frozen=True)
    label: AttendanceStatus
    verified: bool
    # Set by the host in verification, not by a check-in; profile statistics count only these.
    host_confirmed: bool
    verified_at: datetime | None


class AttendanceEntry(BaseModel):
    rsvp_id: UUID
    # `Deleted user` when `is_deleted`; clients show their own translation (ADR 0028).
    display_name: str
    is_deleted: bool = Field(default_factory=bool)
    label: AttendanceStatus
    label_version: int
    source: AttendanceSource | None
    verified_at: datetime | None


class AttendancePage(BaseModel):
    activity_version: int
    activity_status: ActivityStatus
    verification_opens_at: datetime
    verification_deadline: datetime
    verification_open: bool
    items: list[AttendanceEntry]
    next_cursor: UUID | None


class VerifyAttendance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["verify"]
    activity_version: PositiveVersion
    rsvp_id: UUID
    label_version: Annotated[int, Field(strict=True, ge=0)]
    label: Literal["attended", "no_show"]
    correction_reason: Reason | None = None


class MarkRemainingPresent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["mark_remaining_present"]
    activity_version: PositiveVersion


AttendanceUpdate = Annotated[VerifyAttendance | MarkRemainingPresent, Field(discriminator="action")]


class AttendanceResult(BaseModel):
    updated: int
