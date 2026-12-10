from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

# Re-exported: other packages read RsvpStatus from this public file, not from state_machine.
from gatherx.modules.rsvp.state_machine import RsvpStatus as RsvpStatus


class RsvpVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)]


class RsvpView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    activity_id: UUID
    status: RsvpStatus
    version: int
    queued_at: datetime
    offer_expires_at: datetime | None


class PersonalRsvp(RsvpView):
    activity_title: str
    activity_starts_at: datetime


class PersonalRsvpPage(BaseModel):
    items: list[PersonalRsvp]
    next_cursor: UUID | None


class RosterEntry(RsvpView):
    display_name: str


class RosterPage(BaseModel):
    items: list[RosterEntry]
    next_cursor: UUID | None
