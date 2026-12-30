"""Recommendation requests, candidate snapshots and impressions (system_design §6.5, ADR 0014)."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    CHAR,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    SmallInteger,
    String,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from gatherx.core.database import Base


class RecommendationRequest(Base):
    __tablename__ = "recommendation_requests"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    request_id: Mapped[str] = mapped_column(String(64))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    ranker_version: Mapped[str] = mapped_column(String(64))
    config_hash: Mapped[str] = mapped_column(CHAR(64))
    params_hash: Mapped[str | None] = mapped_column(CHAR(64))
    feature_schema: Mapped[str] = mapped_column(String(32))
    experiment_assignment_id: Mapped[UUID | None]
    candidate_count: Mapped[int] = mapped_column(Integer)
    context: Mapped[dict[str, Any]] = mapped_column(JSONB)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RecommendationCandidate(Base):
    __tablename__ = "recommendation_candidates"

    recommendation_request_id: Mapped[UUID] = mapped_column(
        ForeignKey("recommendation_requests.id", ondelete="CASCADE"), primary_key=True
    )
    activity_id: Mapped[UUID] = mapped_column(
        ForeignKey("activities.id", ondelete="CASCADE"), primary_key=True
    )
    rank: Mapped[int] = mapped_column(Integer)
    score: Mapped[float] = mapped_column(Float)
    features: Mapped[dict[str, Any]] = mapped_column(JSONB)


class RecommendationImpression(Base):
    __tablename__ = "recommendation_impressions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["recommendation_request_id", "activity_id"],
            [
                "recommendation_candidates.recommendation_request_id",
                "recommendation_candidates.activity_id",
            ],
            ondelete="CASCADE",
            name="fk_recommendation_impressions_candidate",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    recommendation_request_id: Mapped[UUID]
    activity_id: Mapped[UUID]
    position: Mapped[int] = mapped_column(SmallInteger)
    relevance_score: Mapped[float] = mapped_column(Float)
    final_score: Mapped[float] = mapped_column(Float)
    interleave_team: Mapped[str | None] = mapped_column(String(8))
    served_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    clicked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
