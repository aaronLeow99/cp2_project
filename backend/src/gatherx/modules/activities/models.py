import secrets
import string
from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, TSTZRANGE, Range
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base, GeographyPoint

_SLUG_ALPHABET = string.digits + string.ascii_uppercase + string.ascii_lowercase


def new_public_slug() -> str:
    """10 random base62 characters (about 59 bits): a public URL id, never sequential."""
    return "".join(secrets.choice(_SLUG_ALPHABET) for _ in range(10))


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    is_outdoor: Mapped[bool] = mapped_column(Boolean)
    is_pilot: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # Whether a participant gives their own level when joining (ADR 0026, ui-spec 7.3).
    asks_level: Mapped[bool] = mapped_column(Boolean, server_default="false")
    icon: Mapped[str] = mapped_column(String(32), server_default="circle")
    sort_order: Mapped[int] = mapped_column(server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, server_default="true")


class Venue(Base):
    __tablename__ = "venues"
    __table_args__ = (
        Index("ix_venues_location", "location", postgresql_using="gist"),
        Index(
            "uq_venues_creator_area_name",
            "created_by",
            "area_id",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("superseded_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    # NULL once a deleted account's address is cleared; only a superseded venue may lack one
    # (ck_venues_address, ADR 0028).
    address: Mapped[str | None] = mapped_column(Text)
    area_id: Mapped[UUID] = mapped_column(ForeignKey("regions.id", name="fk_venues_area"))
    created_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", name="fk_venues_creator")
    )
    # Optional since 0010; until T-W3.01 every API-created venue still has a point.
    location: Mapped[str | None] = mapped_column(GeographyPoint())
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Activity(Base):
    __tablename__ = "activities"
    __table_args__ = (
        CheckConstraint("min_players > 0", name="ck_activities_min_players"),
        CheckConstraint("max_players >= min_players", name="ck_activities_max_players"),
        CheckConstraint("waitlist_capacity >= 0", name="ck_activities_waitlist_capacity"),
        CheckConstraint("fee_minor_units >= 0", name="ck_activities_fee"),
        CheckConstraint(
            "level IN ('all_levels', 'beginner', 'intermediate', 'advanced')",
            name="ck_activities_level",
        ),
        CheckConstraint(
            "NOT isempty(time_range) AND NOT lower_inf(time_range) AND NOT upper_inf(time_range) "
            "AND isfinite(lower(time_range)) AND isfinite(upper(time_range)) "
            "AND lower_inc(time_range) AND NOT upper_inc(time_range)",
            name="ck_activities_time_range",
        ),
        CheckConstraint(
            "status IN ('draft', 'published', 'cancelled', 'completed')",
            name="ck_activities_status",
        ),
        UniqueConstraint("organiser_id", "create_key", name="uq_activities_create_key"),
        CheckConstraint(
            "(create_key IS NULL) = (create_fingerprint IS NULL)",
            name="ck_activities_create_fingerprint",
        ),
        CheckConstraint("version >= 1", name="ck_activities_version"),
        CheckConstraint("schedule_version >= 1", name="ck_activities_schedule_version"),
        Index(
            "ix_activities_opened_to_public",
            "category_id",
            postgresql_where=text("opened_to_public"),
        ),
        Index("ix_activities_time_range", "time_range", postgresql_using="gist"),
        Index("ix_activities_status_organiser_id", "status", "organiser_id"),
        Index(
            "ix_activities_title_trgm",
            "title",
            postgresql_using="gin",
            postgresql_ops={"title": "gin_trgm_ops"},
        ),
        CheckConstraint("public_slug ~ '^[0-9A-Za-z]{10}$'", name="ck_activities_public_slug"),
        Index(
            "uq_activities_cover_media_id",
            "cover_media_id",
            unique=True,
            postgresql_where=text("cover_media_id IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    organiser_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", name="fk_activities_organiser")
    )
    category_id: Mapped[UUID] = mapped_column(
        ForeignKey("categories.id", name="fk_activities_category")
    )
    venue_id: Mapped[UUID] = mapped_column(ForeignKey("venues.id", name="fk_activities_venue"))
    # Public URL id (INV-21): 10 random base62 characters, set by the service (0014).
    public_slug: Mapped[str] = mapped_column(CHAR(10), unique=True, default=new_public_slug)
    visibility: Mapped[str] = mapped_column(String(16), server_default="public")
    opened_to_public: Mapped[bool] = mapped_column(server_default="false")
    payment_note: Mapped[str | None] = mapped_column(Text)
    meeting_point: Mapped[str | None] = mapped_column(Text)
    tags: Mapped[list[str]] = mapped_column(ARRAY(String(32)), server_default="{}")
    title: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    time_range: Mapped[Range[datetime]] = mapped_column(TSTZRANGE)
    min_players: Mapped[int]
    max_players: Mapped[int]
    waitlist_capacity: Mapped[int]
    fee_minor_units: Mapped[int]
    currency: Mapped[str] = mapped_column(CHAR(3), server_default="MYR")
    # The host's level for the activity (ADR 0026 decision 4); never null.
    level: Mapped[str] = mapped_column(String(16), server_default="all_levels")
    # The host's switch for teams (ADR 0030); the teams themselves belong to grouping.
    teams_enabled: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # Optional 16:9 WebP cover photo (ADR 0031); NULL renders the generated placeholder.
    cover_media_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "media_files.id",
            ondelete="SET NULL",
            name="fk_activities_cover_media_id",
            use_alter=True,
        )
    )
    status: Mapped[str] = mapped_column(String(16), server_default="draft")
    version: Mapped[int] = mapped_column(server_default="1")
    # Bumped only when time_range or venue changes; keys reminder and finalisation tasks.
    schedule_version: Mapped[int] = mapped_column(server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    create_key: Mapped[str | None] = mapped_column(String(128))
    create_fingerprint: Mapped[str | None] = mapped_column(CHAR(64))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancellation_reason: Mapped[str | None] = mapped_column(Text)
    cancelled_after_start: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # Set by the owner's server command (T-W8.05). Before the end it cancels the activity too, at
    # the same instant; after the end the status stays and only members can open the activity.
    taken_down_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def starts_at(self) -> datetime:
        start = self.time_range.lower
        assert start is not None
        return start

    @property
    def ends_at(self) -> datetime:
        end = self.time_range.upper
        assert end is not None
        return end

    @property
    def cancelled_by_takedown(self) -> bool:
        return self.taken_down_at is not None and self.taken_down_at == self.cancelled_at

    @property
    def members_only(self) -> bool:
        """Taken down after it ended: it stays for its host and its members alone."""
        return self.taken_down_at is not None and not self.cancelled_by_takedown


class ActivityInvite(Base):
    __tablename__ = "activity_invites"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    activity_id: Mapped[UUID] = mapped_column(ForeignKey("activities.id", ondelete="CASCADE"))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    max_uses: Mapped[int | None]
    use_count: Mapped[int] = mapped_column(server_default="0")


class ActivityInviteRedemption(Base):
    __tablename__ = "activity_invite_redemptions"

    invite_id: Mapped[UUID] = mapped_column(
        ForeignKey("activity_invites.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
