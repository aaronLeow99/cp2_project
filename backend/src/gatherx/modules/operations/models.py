from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class AuditLog(Base):
    """One run of a server command. Ids and counts only: no name, email or title (INV-16)."""

    __tablename__ = "audit_logs"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    # None: the owner on the server, who acts without an account.
    actor_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", name="fk_audit_logs_actor")
    )
    action: Mapped[str] = mapped_column(String(48))
    entity_type: Mapped[str] = mapped_column(String(16))
    entity_id: Mapped[UUID]
    request_id: Mapped[str] = mapped_column(String(64))
    details: Mapped[dict[str, int | bool]] = mapped_column("metadata", JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
