from collections.abc import Sequence
from datetime import datetime
from hashlib import sha256
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Integer, delete, func, literal, select, update
from sqlalchemy.orm import Session

from gatherx.ml.recommend.ranker import Ranked
from gatherx.modules.recommend.models import (
    RecommendationCandidate,
    RecommendationImpression,
    RecommendationRequest,
)


def lock_requests(session: Session, user_id: UUID) -> None:
    """Serialize reuse per user in PostgreSQL's two-integer advisory key space."""
    digest = sha256(b"gatherx:recommend:" + user_id.bytes).digest()
    left = int.from_bytes(digest[:4], "big", signed=True)
    right = int.from_bytes(digest[4:8], "big", signed=True)
    session.execute(
        select(func.pg_advisory_xact_lock(literal(left, Integer), literal(right, Integer)))
    )


def recent_request(
    session: Session, user_id: UUID, params_hash: str, cutoff: datetime
) -> tuple[UUID, int] | None:
    return (
        session.execute(
            select(RecommendationRequest.id, RecommendationRequest.candidate_count)
            .where(
                RecommendationRequest.user_id == user_id,
                RecommendationRequest.params_hash == params_hash,
                RecommendationRequest.generated_at > cutoff,
            )
            .order_by(RecommendationRequest.generated_at.desc(), RecommendationRequest.id)
            .limit(1)
        )
        .tuples()
        .one_or_none()
    )


def read_impressions(session: Session, request_id: UUID) -> list[tuple[UUID, UUID]]:
    rows = session.execute(
        select(RecommendationImpression.id, RecommendationImpression.activity_id)
        .where(RecommendationImpression.recommendation_request_id == request_id)
        .order_by(RecommendationImpression.position)
    ).tuples()
    return list(rows)


def add_request(
    session: Session,
    *,
    request_id: str,
    user_id: UUID,
    ranker_version: str,
    config_hash: str,
    params_hash: str,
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
        params_hash=params_hash,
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


def impression_served(
    session: Session, impression_id: UUID, user_id: UUID, activity_id: UUID
) -> bool:
    """Whether this impression showed this activity to this user."""
    found = session.scalar(
        select(RecommendationImpression.id)
        .join(
            RecommendationRequest,
            RecommendationRequest.id == RecommendationImpression.recommendation_request_id,
        )
        .where(
            RecommendationImpression.id == impression_id,
            RecommendationImpression.activity_id == activity_id,
            RecommendationRequest.user_id == user_id,
        )
    )
    return found is not None
