from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, TSTZRANGE, ExcludeConstraint, Range
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base
from gatherx.core.reminders import ReminderOffset

_RSVP_STATUSES = "('waitlisted', 'offered', 'confirmed', 'cancelled', 'expired', 'withdrawn')"
_JOIN_SOURCES = "('for_you', 'explore', 'search', 'share_link', 'other')"


class Rsvp(Base):
    __tablename__ = "rsvps"
    __table_args__ = (
        UniqueConstraint("activity_id", "user_id", name="uq_rsvps_activity_user"),
        ExcludeConstraint(
            ("user_id", "="),
            ("time_range", "&&"),
            where=text("status IN ('confirmed', 'offered')"),
            name="ex_rsvps_user_time_range",
        ),
        CheckConstraint(f"status IN {_RSVP_STATUSES}", name="ck_rsvps_status"),
        CheckConstraint(
            "attendance_status IN ('pending', 'attended', 'no_show', 'unknown', "
            "'excused', 'not_applicable')",
            name="ck_rsvps_attendance_status",
        ),
        CheckConstraint(
            "NOT isempty(time_range) AND NOT lower_inf(time_range) AND NOT upper_inf(time_range) "
            "AND isfinite(lower(time_range)) AND isfinite(upper(time_range)) "
            "AND lower_inc(time_range) AND NOT upper_inc(time_range)",
            name="ck_rsvps_time_range",
        ),
        CheckConstraint(
            "status <> 'offered' OR offer_expires_at IS NOT NULL", name="ck_rsvps_offer_expiry"
        ),
        CheckConstraint("version >= 1", name="ck_rsvps_version"),
        CheckConstraint(
            "level IS NULL OR level IN ('beginner', 'intermediate', 'advanced')",
            name="ck_rsvps_level",
        ),
        Index("ix_rsvps_activity_status_queued", "activity_id", "status", "queued_at"),
        Index("ix_rsvps_user_status", "user_id", "status"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    activity_id: Mapped[UUID] = mapped_column(ForeignKey("activities.id", name="fk_rsvps_activity"))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", name="fk_rsvps_user"))
    status: Mapped[str] = mapped_column(String(16))
    first_chat_access_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_with_seat: Mapped[bool] = mapped_column(Boolean, server_default="false")
    is_organiser: Mapped[bool] = mapped_column(Boolean, server_default="false")
    attendance_status: Mapped[str] = mapped_column(String(16), server_default="pending")
    time_range: Mapped[Range[datetime]] = mapped_column(TSTZRANGE)
    queued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    offer_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancellation_reason: Mapped[str | None] = mapped_column(Text)
    invite_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("activity_invites.id", name="fk_rsvps_invite", ondelete="SET NULL")
    )
    version: Mapped[int] = mapped_column(server_default="1")
    # The participant's own level in a category that asks for one (ADR 0026 decision 4). Null:
    # not asked, or an RSVP from before levels ("Not set"). Only its owner and the host see it.
    level: Mapped[str | None] = mapped_column(String(16))
    # When the level was last given or changed: the latest one pre-fills the next join.
    level_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RsvpReminder(Base):
    __tablename__ = "rsvp_reminders"
    __table_args__ = (
        CheckConstraint("offset_minutes IN (30, 60, 180)", name="ck_rsvp_reminders_offset"),
    )

    rsvp_id: Mapped[UUID] = mapped_column(
        ForeignKey("rsvps.id", ondelete="CASCADE"), primary_key=True
    )
    offset_minutes: Mapped[ReminderOffset] = mapped_column(Integer, primary_key=True)


class RsvpStatusHistory(Base):
    __tablename__ = "rsvp_status_history"
    __table_args__ = (
        CheckConstraint(f"from_status IN {_RSVP_STATUSES}", name="ck_rsvp_history_from_status"),
        CheckConstraint(f"to_status IN {_RSVP_STATUSES}", name="ck_rsvp_history_to_status"),
        CheckConstraint(f"source IN {_JOIN_SOURCES}", name="ck_rsvp_history_source"),
        Index(
            "ix_rsvp_history_impression",
            "impression_id",
            postgresql_where=text("impression_id IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    rsvp_id: Mapped[UUID] = mapped_column(ForeignKey("rsvps.id", name="fk_rsvp_history_rsvp"))
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str | None] = mapped_column(Text)
    actor_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", name="fk_rsvp_history_actor")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Join attribution (T-W3.02): only on join rows, only with active research consent (O1).
    source: Mapped[str | None] = mapped_column(String(16))
    # The database holds the foreign key to recommendation_impressions (ON DELETE SET NULL,
    # migration 0020). It is not declared here: rsvp does not load recommend's models.
    impression_id: Mapped[UUID | None]


class RsvpRequestReceipt(Base):
    __tablename__ = "rsvp_request_receipts"
    __table_args__ = (
        CheckConstraint("operation IN ('join', 'accept')", name="ck_rsvp_receipt_operation"),
    )

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    operation: Mapped[str] = mapped_column(String(8), primary_key=True)
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    target_id: Mapped[UUID]
    target_version: Mapped[int]
    response: Mapped[dict[str, object] | None] = mapped_column(JSONB(none_as_null=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
