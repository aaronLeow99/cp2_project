import re
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Self
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    field_validator,
    model_validator,
)


class Role(StrEnum):
    PARTICIPANT = "participant"
    ORGANISER = "organiser"
    RESEARCHER = "researcher"
    ADMIN = "admin"


class ConsentType(StrEnum):
    TERMS = "terms"
    RESEARCH = "research"


class DeviceRegistration(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expo_token: SecretStr

    @field_validator("expo_token")
    @classmethod
    def validate_token(cls, token: SecretStr) -> SecretStr:
        if not re.fullmatch(
            r"(?:Exponent|Expo)PushToken\[[A-Za-z0-9_-]{1,230}\]", token.get_secret_value()
        ):
            raise ValueError("Enter a valid Expo push token")
        return token


class DeviceRegistrationView(BaseModel):
    id: UUID


class HomePoint(BaseModel):
    model_config = ConfigDict(extra="forbid")
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
        | None
    ) = None
    home_point: HomePoint | None = None

    @model_validator(mode="after")
    def validate_patch(self) -> Self:
        if "display_name" in self.model_fields_set and self.display_name is None:
            raise ValueError("display_name cannot be null")
        return self


class Interest(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)
    category_id: UUID
    self_skill: int = Field(ge=1, le=5, strict=True)


class ConsentGrant(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_type: ConsentType
    consent_version: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
    ]


class Consent(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    consent_type: ConsentType
    consent_version: str
    granted_at: datetime
    withdrawn_at: datetime | None


class Profile(BaseModel):
    id: UUID
    email: str
    email_verified: bool
    display_name: str
    roles: list[Role]
    interests: list[Interest]
    home_point: HomePoint | None
    consents: list[Consent]
