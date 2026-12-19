from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued','submitted','provider_accepted','failed','cancelled','delivered')",
            name="ck_notifications_status",
        ),
        CheckConstraint("channel IN ('push','email','in_app')", name="ck_notifications_channel"),
        CheckConstraint(
            "channel <> 'push' OR (device_id IS NOT NULL AND device_generation IS NOT NULL)",
            name="ck_notifications_push_device",
        ),
        CheckConstraint(
            "status <> 'queued' OR kind NOT IN ('t24_standard', 't2_standard') OR "
            "(rsvp_id IS NOT NULL AND rsvp_version IS NOT NULL AND rsvp_version > 0)",
            name="ck_notifications_reminder_version",
        ),
        CheckConstraint(
            "(kind <> 'user_reminder' AND reminder_offset_minutes IS NULL) OR "
            "(kind = 'user_reminder' AND reminder_offset_minutes IS NOT NULL "
            "AND reminder_offset_minutes IN (30, 60, 180) AND rsvp_id IS NOT NULL "
            "AND rsvp_version IS NOT NULL AND rsvp_version >= 1 "
            "AND schedule_version IS NOT NULL AND schedule_version >= 1)",
            name="ck_notifications_user_reminder",
        ),
        # The in-app inbox, newest first, without research snapshots (T-W5.02).
        Index(
            "ix_notifications_inbox",
            "user_id",
            text("created_at DESC"),
            text("id DESC"),
            postgresql_where=text("channel = 'in_app' AND research_snapshot_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    activity_id: Mapped[UUID] = mapped_column(ForeignKey("activities.id"))
    rsvp_id: Mapped[UUID | None] = mapped_column(ForeignKey("rsvps.id"))
    rsvp_version: Mapped[int | None]
    # The activity schedule the message was made for; a changed schedule makes it stale.
    schedule_version: Mapped[int | None]
    reminder_offset_minutes: Mapped[int | None]
    device_id: Mapped[UUID | None] = mapped_column(ForeignKey("device_tokens.id"))
    device_generation: Mapped[int | None]
    # The earned badge a `badge_awarded` notice is about (T-W6.06); null for every other kind.
    badge_id: Mapped[UUID | None] = mapped_column(ForeignKey("user_badges.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(48))
    channel: Mapped[str] = mapped_column(String(16), server_default="push")
    idempotency_key: Mapped[str] = mapped_column(Text, unique=True)
    status: Mapped[str] = mapped_column(String(24), server_default="queued")
    attempts: Mapped[int] = mapped_column(server_default="0")
    provider_ticket_id: Mapped[str | None] = mapped_column(String(128))
    receipt_status: Mapped[str | None] = mapped_column(String(32))
    last_error: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    receipt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set when a row past retention is kept for a user with research consent (O1, ADR 0022).
    research_snapshot_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
