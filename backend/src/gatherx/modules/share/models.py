from datetime import date
from uuid import UUID

from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class ShareClick(Base):
    __tablename__ = "share_clicks"
    __table_args__ = (
        CheckConstraint("link_type IN ('activity', 'profile')", name="ck_share_clicks_link_type"),
        CheckConstraint("count > 0", name="ck_share_clicks_count"),
    )

    link_type: Mapped[str] = mapped_column(String(16), primary_key=True)
    target_id: Mapped[UUID] = mapped_column(primary_key=True)
    ref_user_id: Mapped[UUID] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(primary_key=True)
    count: Mapped[int]
