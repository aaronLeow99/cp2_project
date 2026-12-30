from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class MediaFile(Base):
    __tablename__ = "media_files"
    __table_args__ = (
        CheckConstraint(
            "(kind = 'avatar' AND width = 400 AND height = 400) OR "
            "(kind = 'banner' AND width = 1500 AND height = 500) OR "
            "(kind = 'cover' AND width = 1600 AND height = 900)",
            name="ck_media_files_kind_dimensions",
        ),
        CheckConstraint("bytes BETWEEN 1 AND 2097152", name="ck_media_files_bytes"),
        Index("ix_media_files_owner_id", "owner_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    path: Mapped[str] = mapped_column(String(64), unique=True)
    width: Mapped[int]
    height: Mapped[int]
    bytes: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
