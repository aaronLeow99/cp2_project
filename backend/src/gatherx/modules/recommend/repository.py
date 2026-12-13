from collections.abc import Sequence
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from gatherx.ml.recommend.ranker import Ranked
from gatherx.modules.recommend.models import (
    RecommendationCandidate,
    RecommendationImpression,
    RecommendationRequest,
)


def add_request(
    session: Session,
    *,
    request_id: str,
    user_id: UUID,
    ranker_version: str,
    config_hash: str,
    feature_schema: str,
    candidate_count: int,
    context: dict[str, Any],
    generated_at: datetime,
) -> UUID:
    request = RecommendationRequest(
        id=uuid4(),
        request_id=request_id,
        user_id=user_id,
        ranker_version=ranker_version,
        config_hash=config_hash,
        feature_schema=feature_schema,
        candidate_count=candidate_count,
        context=context,
        generated_at=generated_at,
    )
    session.add(request)
    session.flush()
    return request.id


def add_candidates(
    session: Session,
    request_id: UUID,
    ranked: Sequence[Ranked],
    features: dict[UUID, dict[str, Any]],
) -> None:
    session.add_all(
        RecommendationCandidate(
            recommendation_request_id=request_id,
            activity_id=row.activity_id,
            rank=row.rank,
            score=row.final_score,
            features=features[row.activity_id],
        )
        for row in ranked
    )
    session.flush()


def add_impressions(
    session: Session, request_id: UUID, served: Sequence[Ranked], served_at: datetime
) -> list[UUID]:
    impressions = [
        RecommendationImpression(
            id=uuid4(),
            recommendation_request_id=request_id,
            activity_id=row.activity_id,
            position=position,
            relevance_score=row.relevance_score,
            final_score=row.final_score,
            served_at=served_at,
        )
        for position, row in enumerate(served, start=1)
    ]
    session.add_all(impressions)
    session.flush()
    return [impression.id for impression in impressions]


def served_times(session: Session, user_id: UUID, ids: set[UUID]) -> dict[UUID, datetime]:
    """`served_at` of those impressions, of the given ids, that were served to this user."""
    rows = session.execute(
        select(RecommendationImpression.id, RecommendationImpression.served_at)
        .join(
            RecommendationRequest,
            RecommendationRequest.id == RecommendationImpression.recommendation_request_id,
        )
        .where(RecommendationImpression.id.in_(ids), RecommendationRequest.user_id == user_id)
    ).tuples()
    return dict(rows.all())


def record_event(session: Session, impression_id: UUID, column: str, at: datetime) -> None:
    """Keep the earliest observation: retries and reordered batches cannot move it later."""
    target = getattr(RecommendationImpression, column)
    session.execute(
        update(RecommendationImpression)
        .where(RecommendationImpression.id == impression_id)
        .values({column: func.least(func.coalesce(target, at), at)})
    )


def delete_for_user(session: Session, user_id: UUID) -> None:
    """Requests cascade to their candidates and impressions."""
    session.execute(delete(RecommendationRequest).where(RecommendationRequest.user_id == user_id))
    session.flush()
