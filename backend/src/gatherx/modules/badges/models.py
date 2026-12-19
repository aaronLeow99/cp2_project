from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class BadgeAttendance(Base):
    """The ledger: one row per host-verified attended RSVP (the host's own seat never appears)."""

    __tablename__ = "badge_attendance"
    __table_args__ = (
        Index("ix_badge_attendance_user", "user_id", "category_id"),
        Index("ix_badge_attendance_activity", "activity_id"),
    )

    rsvp_id: Mapped[UUID] = mapped_column(
        ForeignKey("rsvps.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    activity_id: Mapped[UUID] = mapped_column(ForeignKey("activities.id", ondelete="CASCADE"))
    category_id: Mapped[UUID] = mapped_column(ForeignKey("categories.id"))
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revision: Mapped[int]


class UserBadge(Base):
    """An earned badge. Unique per user, code and category; never deleted by a correction."""

    __tablename__ = "user_badges"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    badge_code: Mapped[str] = mapped_column(String(16))
    category_id: Mapped[UUID | None] = mapped_column(ForeignKey("categories.id"))
    catalog_version: Mapped[str] = mapped_column(String(16))
    source_activity_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("activities.id", ondelete="SET NULL")
    )
    awarded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
