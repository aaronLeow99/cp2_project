from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, Double, ForeignKey, Index, SmallInteger, String
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class TeamFormation(Base):
    """The confirmed teams of an activity, at most one set, and their result.

    A suggestion is not stored."""

    __tablename__ = "team_formations"
    __table_args__ = (
        CheckConstraint("team_count >= 2", name="ck_team_formations_team_count"),
        CheckConstraint("version >= 1", name="ck_team_formations_version"),
        CheckConstraint("cardinality(places) = team_count", name="ck_team_formations_places"),
        CheckConstraint(
            "rated_at IS NULL OR places IS NOT NULL", name="ck_team_formations_rated_at"
        ),
    )

    activity_id: Mapped[UUID] = mapped_column(
        ForeignKey("activities.id", name="fk_team_formations_activity", ondelete="CASCADE"),
        primary_key=True,
    )
    team_count: Mapped[int] = mapped_column(SmallInteger)
    version: Mapped[int]
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # The place of each team, team 1 first; null without a result.
    places: Mapped[list[int] | None] = mapped_column(ARRAY(SmallInteger))
    # When the result was applied to the ratings. It happens once (INV-09).
    rated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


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


class SkillRating(Base):
    """What results say about a person, for one category and level; only for forming teams.

    There is a row only after a first result. It never leaves the server (INV-31): nothing outside
    this module reads it, and no answer, event, notification or log line may have it."""

    __tablename__ = "skill_ratings"
    __table_args__ = (
        CheckConstraint(
            "level IN ('beginner', 'intermediate', 'advanced')", name="ck_skill_ratings_level"
        ),
        CheckConstraint("sigma > 0", name="ck_skill_ratings_sigma"),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", name="fk_skill_ratings_user"), primary_key=True
    )
    category_id: Mapped[UUID] = mapped_column(
        ForeignKey("categories.id", name="fk_skill_ratings_category"), primary_key=True
    )
    level: Mapped[str] = mapped_column(String(16), primary_key=True)
    mu: Mapped[float] = mapped_column(Double)
    sigma: Mapped[float] = mapped_column(Double)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
