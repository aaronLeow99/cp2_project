from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("email = lower(email)", name="ck_users_email_lowercase"),)

    id: Mapped[UUID] = mapped_column(primary_key=True)
    # These three are NULL for a deleted account and only for one, as is every other personal
    # column (ADR 0028; the CHECKs are in 0042).
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    display_name: Mapped[str | None] = mapped_column(String(100))
    # active | disabled | deleted
    account_status: Mapped[str] = mapped_column(String(32), server_default="active")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set once nothing is left to delete. Venue addresses others still need do not count.
    cleanup_finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    legacy_access_revoked: Mapped[bool] = mapped_column(server_default=text("false"))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # NULL until the user onboards (T-W1.06); lowercase, ^[a-z0-9_]{3,20}$ (CHECK in 0013).
    username: Mapped[str | None] = mapped_column(String(20), unique=True)
    username_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    bio: Mapped[str | None] = mapped_column(String(160))
    avatar_media_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "media_files.id", ondelete="SET NULL", name="fk_users_avatar_media_id", use_alter=True
        )
    )
    banner_media_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "media_files.id", ondelete="SET NULL", name="fk_users_banner_media_id", use_alter=True
        )
    )
    home_area_id: Mapped[UUID | None] = mapped_column(ForeignKey("regions.id"))
    # Optional, shown on the profile (ADR 0027): a region id, never coordinates (INV-16).
    profile_location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("regions.id", name="fk_users_profile_location", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserInterest(Base):
    __tablename__ = "user_interests"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    category_id: Mapped[UUID] = mapped_column(primary_key=True)


class UserCategoryPref(Base):
    """An explicit pin; users without rows get default pins from their interests (D-19)."""

    __tablename__ = "user_category_prefs"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    category_id: Mapped[UUID] = mapped_column(primary_key=True)
    position: Mapped[int] = mapped_column(SmallInteger)


class ConsentRecord(Base):
    __tablename__ = "consent_records"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    consent_type: Mapped[str] = mapped_column(String(16))
    consent_version: Mapped[str] = mapped_column(String(64))
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DeviceToken(Base):
    __tablename__ = "device_tokens"
    __table_args__ = (
        CheckConstraint("generation >= 1", name="ck_device_tokens_generation"),
        Index("ix_device_tokens_user", "user_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    expo_token: Mapped[str] = mapped_column(String(255), unique=True)
    push_capable: Mapped[bool]
    generation: Mapped[int] = mapped_column(server_default="1")
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UserSettings(Base):
    """One row from the user's first settings change (T-W1.07); no row means the defaults.

    Only the columns the API serves are mapped; the others (0013) keep their server defaults until
    their tasks use them.
    """

    __tablename__ = "user_settings"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    locale: Mapped[str] = mapped_column(String(5), server_default="en")
    theme: Mapped[str] = mapped_column(String(6), server_default="system")
    # Switches off the non-critical notification emails only (INV-24, ADR 0022).
    email_notifications: Mapped[bool] = mapped_column(server_default=text("true"))
    # Switches off the push of the reminders the person set, and no other push (INV-24).
    push_notifications: Mapped[bool] = mapped_column(server_default=text("true"))
    extra_reminder_offsets: Mapped[list[int]] = mapped_column(ARRAY(Integer), server_default="{}")
    # everyone | members | private (CHECK in 0013); who may open the profile (T-W6.01).
    profile_visibility: Mapped[str] = mapped_column(String(8), server_default="everyone")
    browse_region_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("regions.id", name="fk_user_settings_browse_region", ondelete="SET NULL")
    )


class UsernameHistory(Base):
    """Names given up by a change: reserved for good, and redirected for 90 days (D-39)."""

    __tablename__ = "username_history"

    old_username: Mapped[str] = mapped_column(String(20), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
