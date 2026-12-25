from datetime import datetime
from enum import StrEnum
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr

from gatherx.core.reminders import ReminderOffsets
from gatherx.modules.activities.schemas import RsvpLevel

# Re-exported: other packages read RsvpStatus from this public file, not from state_machine.
from gatherx.modules.rsvp.state_machine import RsvpStatus as RsvpStatus


class RsvpVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)]


class JoinSource(StrEnum):
    """Where the join started (T-W3.02), for offline RQ1 attribution (ADR 0014)."""

    FOR_YOU = "for_you"
    EXPLORE = "explore"
    SEARCH = "search"
    SHARE_LINK = "share_link"
    OTHER = "other"


class JoinRequest(RsvpVersion):
    """`version` is the activity's. `source` and `impression_id` are optional (additive): an
    old client sends only `version`. They are stored only with active research consent (O1),
    and `impression_id` only when it was served to this user for this activity."""

    source: JoinSource | None = None
    impression_id: UUID | None = None
    invite_token: SecretStr | None = None
    # The participant's own level: required when the category asks for one, refused otherwise
    # (ADR 0026 decision 4). Accepting an offer keeps the level given here.
    level: RsvpLevel | None = None


class LevelChange(BaseModel):
    """A participant's new level for their RSVP, until the activity starts (ADR 0026)."""

    model_config = ConfigDict(extra="forbid")
    level: RsvpLevel


class Booking(BaseModel):
    """One RSVP seen from a profile: what happened to the person in one activity (T-W6.01)."""

    model_config = ConfigDict(frozen=True)
    id: UUID
    activity_id: UUID
    status: RsvpStatus
    is_organiser: bool
    cancellation_reason: str | None
    confirmed_at: datetime | None
    cancelled_at: datetime | None
    starts_at: datetime
    ends_at: datetime


class RsvpView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    activity_id: UUID
    status: RsvpStatus
    version: int
    queued_at: datetime
    offer_expires_at: datetime | None
    # Only the RSVP's owner and the host see it (INV-29); null for anyone else, when the category
    # asks for no level, or for an RSVP from before levels ("Not set").
    level: RsvpLevel | None = None


class ReminderSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    offsets: ReminderOffsets


class PersonalRsvp(RsvpView):
    reminder_offsets: ReminderOffsets = Field(default_factory=list)
    activity_title: str
    activity_starts_at: datetime


class PersonalRsvpPage(BaseModel):
    items: list[PersonalRsvp]
    next_cursor: UUID | None


class RosterEntry(RsvpView):
    # `Deleted user` when `is_deleted`; clients show their own translation (ADR 0028).
    display_name: str
    is_deleted: bool = Field(default_factory=bool)
    is_organiser: bool = False


class RosterPage(BaseModel):
    items: list[RosterEntry]
    next_cursor: UUID | None
