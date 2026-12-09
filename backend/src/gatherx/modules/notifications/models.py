from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued','submitted','provider_accepted','failed','cancelled')",
            name="ck_notifications_status",
        ),
        CheckConstraint("channel IN ('push','email')", name="ck_notifications_channel"),
        CheckConstraint(
            "status <> 'queued' OR kind NOT IN ('t24_standard', 't2_standard') OR "
            "(rsvp_id IS NOT NULL AND rsvp_version IS NOT NULL AND rsvp_version > 0)",
            name="ck_notifications_reminder_version",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    activity_id: Mapped[UUID] = mapped_column(ForeignKey("activities.id"))
    rsvp_id: Mapped[UUID | None] = mapped_column(ForeignKey("rsvps.id"))
    rsvp_version: Mapped[int | None]
    device_id: Mapped[UUID] = mapped_column(ForeignKey("device_tokens.id"))
    device_generation: Mapped[int]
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
