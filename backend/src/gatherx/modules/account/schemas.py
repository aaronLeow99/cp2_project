from typing import Annotated
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, SecretStr

from gatherx.core.errors import ErrorEnvelope


class AccountDeletion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class OpenActivity(BaseModel):
    """An activity the person hosts that has not ended, for a link to its manage page."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    public_slug: str
    title: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime


class HostingNotEndedEnvelope(ErrorEnvelope):
    activities: list[OpenActivity]
