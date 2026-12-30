from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class AttendanceEvent(Base):
    __tablename__ = "attendance_events"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    rsvp_id: Mapped[UUID] = mapped_column(ForeignKey("rsvps.id"))
    event_type: Mapped[str] = mapped_column(String(20))
    distance_m: Mapped[float | None]
    accuracy_m: Mapped[float | None]
    actor_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    correction_reason: Mapped[str | None] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AttendanceLabel(Base):
    __tablename__ = "attendance_labels"
    __table_args__ = (
        ForeignKeyConstraint(
            ["rsvp_id", "supersedes_id"], ["attendance_labels.rsvp_id", "attendance_labels.id"]
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    rsvp_id: Mapped[UUID] = mapped_column(ForeignKey("rsvps.id"))
    label: Mapped[str] = mapped_column(String(16))
    label_version: Mapped[int]
    source: Mapped[str] = mapped_column(String(16))
    verified_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    supersedes_id: Mapped[UUID | None]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
