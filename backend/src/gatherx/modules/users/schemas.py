import re
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    field_validator,
    model_validator,
)

from gatherx.core.reminders import ReminderOffset, ReminderOffsets

USERNAME_PATTERN = re.compile(r"[a-z0-9_]{3,20}")


def _username(value: str) -> str:
    value = value.strip().lower()
    if not USERNAME_PATTERN.fullmatch(value):
        raise ValueError("Use 3 to 20 letters, digits or underscores")
    return value


# Stored lowercase (system_design 6.1); what the user types is trimmed and lowercased first.
Username = Annotated[str, StringConstraints(max_length=64), AfterValidator(_username)]


class Role(StrEnum):
    PARTICIPANT = "participant"
    ORGANISER = "organiser"
    RESEARCHER = "researcher"
    ADMIN = "admin"


class ConsentType(StrEnum):
    TERMS = "terms"
    RESEARCH = "research"


class Locale(StrEnum):
    EN = "en"
    ZH_CN = "zh-CN"
    MS = "ms"


class Theme(StrEnum):
    SYSTEM = "system"
    LIGHT = "light"
    DARK = "dark"


class ProfileVisibility(StrEnum):
    """Who may open the profile page (T-W6.01); `members` means people who shared an activity."""

    EVERYONE = "everyone"
    MEMBERS = "members"
    PRIVATE = "private"


class ProfileMediaKind(StrEnum):
    AVATAR = "avatar"
    BANNER = "banner"


class Settings(BaseModel):
    # None until the user saves a setting: the client keeps the browser language.
    locale: Locale | None
    theme: Theme
    # Covers non-critical email only: offers, cancellations, changes and reminders still come.
    email_notifications: bool = True
    extra_reminder_offsets: list[ReminderOffset] = Field(default_factory=list)
    profile_visibility: ProfileVisibility = ProfileVisibility.EVERYONE


class SettingsPatch(BaseModel):
    """Only the fields sent change. A first write stores `en` unless it sends a locale."""

    model_config = ConfigDict(extra="forbid")
    locale: Locale | None = None
    theme: Theme | None = None
    email_notifications: bool | None = None
    extra_reminder_offsets: ReminderOffsets | None = None
    profile_visibility: ProfileVisibility | None = None

    @model_validator(mode="after")
    def validate_patch(self) -> Self:
        for field in (
            "locale",
            "theme",
            "email_notifications",
            "extra_reminder_offsets",
            "profile_visibility",
        ):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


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
    # Set once at onboarding; changing it is T-W6.05.
    username: Username | None = None
    # An empty bio clears it.
    bio: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] | None = None
    # A regions row with level = area (GET /regions).
    home_area_id: UUID | None = None

    @model_validator(mode="after")
    def validate_patch(self) -> Self:
        for field in ("display_name", "username"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class Interest(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)
    category_id: UUID
    self_skill: int = Field(ge=1, le=5, strict=True)


class CategoryPrefs(BaseModel):
    """Pinned categories in display order (T-W2.02, D-19)."""

    model_config = ConfigDict(extra="forbid")
    category_ids: list[UUID] = Field(min_length=1, max_length=3)


class CategorySelection(BaseModel):
    """The user's interests with levels and the ordered pin subset."""

    model_config = ConfigDict(extra="forbid")
    interests: list[Interest] = Field(min_length=1)
    pins: list[UUID] = Field(min_length=1, max_length=3)


class RankingProfile(BaseModel):
    """The user's inputs to For You, read in the caller's transaction (T-W2.02)."""

    home_area_id: UUID | None
    interests: list[Interest]
    pins: list[UUID]  # explicit pins in order; empty when the user never saved any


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
    # None until the user onboards on the web.
    username: str | None
    display_name: str
    bio: str | None
    home_area_id: UUID | None
    roles: list[Role]
    interests: list[Interest]
    home_point: HomePoint | None
    consents: list[Consent]
