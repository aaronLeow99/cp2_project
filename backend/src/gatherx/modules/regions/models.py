from uuid import UUID

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base, GeographyPoint


class Region(Base):
    __tablename__ = "regions"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    parent_id: Mapped[UUID | None] = mapped_column(ForeignKey("regions.id"))
    level: Mapped[str] = mapped_column(String(16))
    code: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(Text)
    centroid: Mapped[str | None] = mapped_column(GeographyPoint())
    sort_order: Mapped[int] = mapped_column(server_default="0")
