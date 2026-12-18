from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class GearItem(Base):
    __tablename__ = "gear_items"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    activity_id: Mapped[UUID] = mapped_column(ForeignKey("activities.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8))
    label: Mapped[str] = mapped_column(String(60))
    label_key: Mapped[str] = mapped_column(String)
    label_version: Mapped[int] = mapped_column()
    position: Mapped[int] = mapped_column()
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class GearCheck(Base):
    __tablename__ = "gear_checks"

    item_id: Mapped[UUID] = mapped_column(
        ForeignKey("gear_items.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class GearClaim(Base):
    __tablename__ = "gear_claims"

    item_id: Mapped[UUID] = mapped_column(
        ForeignKey("gear_items.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    claimed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    seen_label_version: Mapped[int] = mapped_column()
