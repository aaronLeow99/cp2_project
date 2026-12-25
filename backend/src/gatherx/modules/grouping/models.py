from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, SmallInteger
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class TeamFormation(Base):
    """The confirmed teams of an activity, at most one set. A suggestion is not stored."""

    __tablename__ = "team_formations"
    __table_args__ = (
        CheckConstraint("team_count >= 2", name="ck_team_formations_team_count"),
        CheckConstraint("version >= 1", name="ck_team_formations_version"),
    )

    activity_id: Mapped[UUID] = mapped_column(
        ForeignKey("activities.id", name="fk_team_formations_activity", ondelete="CASCADE"),
        primary_key=True,
    )
    team_count: Mapped[int] = mapped_column(SmallInteger)
    version: Mapped[int]
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TeamMember(Base):
    """Who the host put in which team. The row stays when the person leaves (repository.placed)."""

    __tablename__ = "team_members"
    __table_args__ = (
        CheckConstraint("team_no >= 1", name="ck_team_members_team_no"),
        Index("ix_team_members_user", "user_id"),
    )

    activity_id: Mapped[UUID] = mapped_column(
        ForeignKey(
            "team_formations.activity_id", name="fk_team_members_formation", ondelete="CASCADE"
        ),
        primary_key=True,
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", name="fk_team_members_user"), primary_key=True
    )
    team_no: Mapped[int] = mapped_column(SmallInteger)
