from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    field_validator,
    model_validator,
)

from gatherx.core.gear import MAX_GEAR, GearItemInput, valid_checklist

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Latitude = Annotated[float, Field(ge=-90, le=90)]
Longitude = Annotated[float, Field(ge=-180, le=180)]
Count = Annotated[int, Field(ge=0, le=2_147_483_647, strict=True)]
Positive = Annotated[int, Field(ge=1, le=2_147_483_647, strict=True)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
MeetingPoint = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=200),
    AfterValidator(lambda value: value or None),
]
TagCode = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,31}$")]


def _unique_tags(tags: list[str]) -> list[str]:
    if len(tags) != len(set(tags)):
        raise ValueError("Activity tags must be unique")
    return tags


ActivityTags = Annotated[list[TagCode], Field(max_length=5), AfterValidator(_unique_tags)]


# The host's level for an activity, and a participant's own level (ADR 0026 decision 4).
ActivityLevel = Literal["all_levels", "beginner", "intermediate", "advanced"]
RsvpLevel = Literal["beginner", "intermediate", "advanced"]


class ActivityStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"
    CANCELLED = "cancelled"
    COMPLETED = "completed"


class CategoryView(BaseModel):
    """`name` is the English fallback; clients show the i18n name for `code`."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    code: str
    name: str
    is_outdoor: bool
    is_pilot: bool
    asks_level: bool = Field(
        description="Whether a participant gives their own level when joining or entering the "
        "waitlist (ADR 0026). It never changes the activity's own level."
    )
    icon: str
    sort_order: int


class CategoryList(BaseModel):
    items: list[CategoryView]


class VenueCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    area_id: UUID
    name: NonBlank
    address: NonBlank


class VenueSuggestion(VenueCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class VenueCreated(VenueSuggestion):
    address_conflict: bool = False
    existing_address: str | None = None


class VenueAddressPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    address: NonBlank
    confirm: dict[UUID, Positive] | None = Field(
        default=None, description="Map the affected activity IDs from the preview to their versions"
    )


class VenueAffectedActivity(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    title: str
    starts_at: AwareDatetime
    version: Positive


class VenueAddressResult(BaseModel):
    venue: VenueSuggestion
    requires_confirmation: bool
    affected_activities: list[VenueAffectedActivity]


class TagLabels(BaseModel):
    en: str
    zh_cn: str = Field(alias="zh-CN")
    ms: str


class TagView(BaseModel):
    code: str
    categories: list[str]
    labels: TagLabels


class VenueInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: NonBlank
    address: NonBlank
    latitude: Latitude
    longitude: Longitude


class VenueView(BaseModel):
    """Non-members receive the area centroid and a null address (INV-20).

    So does everyone once the person who entered the venue has deleted their account and no
    activity that has not ended uses it (ADR 0028)."""

    model_config = ConfigDict(extra="forbid")
    id: UUID
    name: NonBlank
    area_id: UUID
    address: NonBlank | None
    latitude: Latitude
    longitude: Longitude
    location_precision: Literal["exact", "area"]
    # A Google Maps search for name and address, only alongside the address (INV-20, T-W2.06).
    maps_url: str | None


class ActivityFields(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)
    category_id: UUID
    title: NonBlank
    description: str = ""
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    min_players: Positive
    max_players: Positive
    waitlist_capacity: Count = 0
    fee_minor_units: Count = 0
    currency: Currency = "MYR"
    level: ActivityLevel = "all_levels"
    # The factory keeps it optional in the generated types, so clients written before it compile.
    teams_enabled: bool = Field(
        default_factory=bool,
        description="Whether the host forms teams (ADR 0030). Only where the category asks for a "
        "level and the activity allows at least 4 players; fixed once the activity has started.",
    )

    @field_validator("starts_at", "ends_at")
    @classmethod
    def to_utc(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)

    @model_validator(mode="after")
    def validate_activity(self) -> Self:
        if self.starts_at >= self.ends_at:
            raise ValueError("Activity end time must be after its start time")
        if self.max_players < self.min_players:
            raise ValueError("Maximum players must be at least minimum players")
        return self


Visibility = Literal["public", "unlisted", "invite_only"]


class ActivityCreate(ActivityFields):
    gear_items: list[GearItemInput] = Field(default_factory=list, max_length=MAX_GEAR)
    visibility: Visibility = "public"
    payment_note: str | None = None
    meeting_point: MeetingPoint | None = None
    tags: ActivityTags = Field(default_factory=list)
    venue_id: UUID | None = None
    venue: VenueInput | None = None

    @model_validator(mode="after")
    def validate_venue(self) -> Self:
        if not valid_checklist(self.gear_items):
            raise ValueError("Duplicate gear name or too many shared items")
        if (self.venue_id is None) == (self.venue is None):
            raise ValueError("Supply a venue_id or a new venue")
        return self


class VersionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Positive


class CancelRequest(VersionRequest):
    reason: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
        | None
    ) = None
    no_activity_held: bool = False


class PublishRequest(VersionRequest):
    host_plays: bool = False


class ActivityPatch(VersionRequest):
    visibility: Visibility | None = None
    category_id: UUID | None = None
    venue_id: UUID | None = None
    title: NonBlank | None = None
    description: str | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    min_players: Positive | None = None
    max_players: Positive | None = None
    waitlist_capacity: Count | None = None
    fee_minor_units: Count | None = None
    payment_note: str | None = None
    meeting_point: MeetingPoint | None = None
    tags: ActivityTags | None = None
    currency: Currency | None = None
    level: ActivityLevel | None = None
    teams_enabled: bool | None = Field(
        default=None,
        description="Left out, teams turn off by themselves when the edit makes them impossible.",
    )

    @model_validator(mode="after")
    def validate_patch(self) -> Self:
        fields = self.model_fields_set - {"version"}
        non_nullable = fields - {"meeting_point", "payment_note"}
        if not fields or any(getattr(self, field) is None for field in non_nullable):
            raise ValueError("Supply at least one valid update")
        return self


class InviteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expires_at: AwareDatetime | None = None
    max_uses: Positive | None = None


class InviteToken(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: SecretStr | None = None


class InviteView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    expires_at: datetime
    max_uses: int | None
    use_count: int
    revoked_at: datetime | None


class InviteCreated(InviteView):
    token: str


class InvitePage(BaseModel):
    items: list[InviteView]
    next_cursor: UUID | None


class ViewerRole(StrEnum):
    HOST = "host"
    MEMBER = "member"
    OFFERED = "offered"
    WAITLISTED = "waitlisted"
    VISITOR = "visitor"


class ViewerAction(StrEnum):
    """What the viewer may do now (T-W3.02). Open-ended: new actions are additive."""

    JOIN = "join"
    JOIN_WAITLIST = "join_waitlist"
    ACCEPT_OFFER = "accept_offer"
    DECLINE_OFFER = "decline_offer"
    LEAVE = "leave"
    MANAGE = "manage"


class JoinBlocked(StrEnum):
    """Why a visitor cannot join. A time clash is not predicted; the join answer reports it."""

    EMAIL_NOT_VERIFIED = "email_not_verified"
    FULL = "full"
    STARTED = "started"
    CANCELLED = "cancelled"
    INVITE_REQUIRED = "invite_required"
    REMOVED = "removed"


class ViewerRsvp(BaseModel):
    """The viewer's active RSVP: the version is what accept and leave send."""

    id: UUID
    status: Literal["confirmed", "offered", "waitlisted"]
    version: int
    queued_at: datetime
    offer_expires_at: datetime | None
    # Place in the waitlist, 1 first, while waitlisted; null otherwise (additive, T-W3.02).
    position: int | None = None
    # The level the viewer gave for this RSVP; null when not asked or given before levels.
    level: RsvpLevel | None = None


class ActivityViewer(BaseModel):
    """The signed-in viewer's role and allowed actions, decided by the server (T-W3.02)."""

    role: ViewerRole
    rsvp: ViewerRsvp | None
    actions: list[ViewerAction]
    join_blocked: JoinBlocked | None
    # The viewer's last level in this activity's category, to pre-fill the join (ADR 0026).
    last_level: RsvpLevel | None = None


class ActivityView(ActivityFields):
    meeting_point: str | None = None
    tags: list[str] = Field(default_factory=list)
    visibility: Visibility
    payment_note: str | None
    id: UUID
    # Public URL id (INV-21); web links use /a/{public_slug}.
    public_slug: str
    # Seats taken (confirmed and offered RSVPs) and people on the waitlist.
    confirmed_count: int
    waitlist_count: int
    organiser_id: UUID
    # The host's display name (T-W2.06). The placeholder `Host` for a person outside the activity
    # when the host's `profile_visibility` hides the name (T-W6.01); `organiser_hidden` says so.
    organiser_name: str
    organiser_hidden: bool = False
    # The host deleted their account: `organiser_name` is `Deleted user` and clients show their
    # own translation (ADR 0028). Always sent; like `tags`, the factory keeps it optional in the
    # generated types, so clients written before it still compile.
    organiser_deleted: bool = Field(default_factory=bool)
    # Optional 16:9 WebP cover photo URL (ADR 0031); null renders the generated placeholder.
    cover_url: str | None = None
    venue: VenueView
    status: ActivityStatus
    version: int
    cancelled_at: datetime | None
    cancellation_reason: str | None = None
    # Null only without a signed-in viewer (T-W3.05's public preview).
    viewer: ActivityViewer | None
    asks_level: bool = Field(
        description="The category's asks_level, so the page knows without the categories list "
        "whether joining, the waitlist and a level change ask the participant's level (ADR 0026)."
    )


class ActivityCoverUpload(BaseModel):
    """Returned after uploading or replacing an activity cover photo (ADR 0031)."""

    cover_url: str
    version: int


class HistoryActivity(BaseModel):
    """The few fields a profile history lists for an activity (T-W6.01)."""

    model_config = ConfigDict(frozen=True)
    id: UUID
    public_slug: str
    title: str
    category_id: UUID
    area_id: UUID
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    status: ActivityStatus


class ActivityPage(BaseModel):
    items: list[ActivityView]
    next_cursor: str | None
    total_count: int | None = None


class HomeCategorySection(BaseModel):
    category_id: UUID
    items: list[ActivityView]


class HomeCategorySections(BaseModel):
    sections: list[HomeCategorySection]


class ActivitySort(StrEnum):
    SOONEST = "soonest"
    FEE_ASC = "fee_asc"
    FEE_DESC = "fee_desc"
    SEATS_DESC = "seats_desc"


class TimeOfDay(StrEnum):
    MORNING = "morning"
    AFTERNOON = "afternoon"
    EVENING = "evening"


class PriceFilter(StrEnum):
    FREE = "free"
    PAID = "paid"


class EffectiveCategoryPrefs(BaseModel):
    """The pins in effect, in display order (D-19).

    `is_default`: derived from the onboarding interests because the user saved no pins. Empty
    when the user has neither pins nor interests.
    """

    category_ids: list[UUID] = Field(max_length=3)
    is_default: bool


class CandidateActivity(BaseModel):
    """An activity as a recommendation candidate: the fields a ranker may read (T-W2.02)."""

    model_config = ConfigDict(frozen=True)
    id: UUID
    organiser_id: UUID
    category_id: UUID
    venue_id: UUID
    area_id: UUID
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    min_players: int
    max_players: int
    waitlist_capacity: int
    fee_minor_units: int
    currency: str
    level: str
    distance_km: float | None = None


class ActivitySearch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category_id: UUID | None = None
    # Any region level: a state or the country includes its areas (GET /regions).
    area_id: UUID | None = None
    price: PriceFilter | None = None
    browse: bool = Field(default=False, description="Use the viewer's saved browse region.")
    level: ActivityLevel | None = None
    weekend: bool = False
    time_of_day: TimeOfDay | None = None
    min_fee_minor_units: int | None = Field(default=None, ge=0, le=2_147_483_647)
    max_fee_minor_units: int | None = Field(default=None, ge=0, le=2_147_483_647)
    min_seats_left: Annotated[int | None, Field(ge=1, le=100)] = None
    sort: ActivitySort = ActivitySort.SOONEST
    # Case-insensitive substring of the title or match against localized tags.
    q: Annotated[
        str | None, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)
    ] = None
    from_at: AwareDatetime | None = None
    until_at: AwareDatetime | None = None
    latitude: Latitude | None = None
    longitude: Longitude | None = None
    radius_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    mine: bool = False
    limit: int = Field(default=20, ge=1, le=100)
    cursor: str | None = Field(default=None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def validate_filters(self) -> Self:
        location = (self.latitude, self.longitude, self.radius_m)
        if self.browse and (
            self.mine or self.area_id is not None or any(v is not None for v in location)
        ):
            raise ValueError("Browse mode uses the saved region and the public activity list")
        if (
            self.min_fee_minor_units is not None
            and self.max_fee_minor_units is not None
            and self.min_fee_minor_units > self.max_fee_minor_units
        ):
            raise ValueError("Maximum fee must be at least the minimum fee")
        if any(value is None for value in location) and any(
            value is not None for value in location
        ):
            raise ValueError("Provide latitude, longitude and radius_m together")
        if self.from_at is not None and self.until_at is not None and self.from_at >= self.until_at:
            raise ValueError("Search end time must be after its start time")
        return self
