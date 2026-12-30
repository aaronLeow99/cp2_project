"""For You (system_design §11, T-W2.02). Never observes RSVP writes (ADR 0014)."""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from gatherx.core.errors import ApiError
from gatherx.ml.recommend.chronological import CANDIDATE_CAP, K
from gatherx.ml.recommend.ranker import (
    Candidate,
    UserContext,
    browse_features,
    config_hash,
    features,
)
from gatherx.ml.recommend.weighted import Signals
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.schemas import ActivityView, CandidateActivity
from gatherx.modules.activities.service import ActivityRsvpHooks
from gatherx.modules.recommend import repository, scoring
from gatherx.modules.recommend.schemas import (
    RecommendationEvents,
    RecommendationEventType,
    RecommendationItem,
    RecommendationList,
)
from gatherx.modules.regions import service as regions
from gatherx.modules.rsvp import service as rsvp
from gatherx.modules.users import service as users
from gatherx.modules.users.schemas import RankingProfile

# Client clocks drift: accept this much before served_at or after now, then clamp.
CLOCK_SKEW = timedelta(minutes=5)
REUSE_WINDOW = timedelta(minutes=10)
_COLUMNS = {RecommendationEventType.VIEW: "viewed_at", RecommendationEventType.CLICK: "clicked_at"}


class InvalidRecommendationEvents(ApiError):
    """Unknown, foreign or impossible events: one answer, so other users' ids are not exposed."""

    status = 422
    code = "VALIDATION_FAILED"
    message = "Send events only for impressions served to you, timed after they were served"


def _pins(session: Session, profile: RankingProfile) -> tuple[list[UUID], str]:
    """The pins in effect (D-19) and where they came from: explicit, interests or none."""
    prefs = activities.effective_pins(
        session, profile.pins, [interest.category_id for interest in profile.interests]
    )
    if not prefs.is_default:
        return prefs.category_ids, "explicit"
    return prefs.category_ids, "interests" if prefs.category_ids else "none"


def _response(
    recommendation_id: UUID, views: Sequence[ActivityView], impressions: Sequence[UUID | None]
) -> RecommendationList:
    return RecommendationList(
        recommendation_id=recommendation_id,
        items=[
            RecommendationItem(impression_id=impression, position=position, activity=view)
            for position, (impression, view) in enumerate(zip(impressions, views, strict=True), 1)
        ],
    )


def _reuse(
    session: Session,
    user_id: UUID,
    params_hash: str,
    now: datetime,
    scope: activities.RecommendationScope,
    rsvp_hooks: ActivityRsvpHooks,
) -> RecommendationList | None:
    previous = repository.recent_request(session, user_id, params_hash, now - REUSE_WINDOW)
    if previous is None:
        return None
    recommendation_id, candidate_count = previous
    rows = repository.read_impressions(session, recommendation_id)
    if len(rows) != min(K, candidate_count):
        # Deleting an activity cascades to its impressions.
        return None
    ids = [activity_id for _, activity_id in rows]
    if activities.eligible_recommendation_ids(session, scope, now, ids) != set(ids):
        return None
    views = activities.activity_views(session, user_id, ids, rsvp_hooks)
    return _response(recommendation_id, views, [impression_id for impression_id, _ in rows])


def _ranking_signals(
    session: Session,
    user_id: UUID,
    context: UserContext,
    candidates: Sequence[Candidate],
    found: Sequence[CandidateActivity],
    *,
    browse: bool,
) -> dict[UUID, Signals]:
    if not candidates:
        return {}
    past = rsvp.recommendation_history(session, user_id, scoring.HISTORY_LIMIT)
    past_ids = [activity_id for activity_id, _ in past]
    categories = activities.activity_categories(session, past_ids)
    history = [(categories[activity_id], start) for activity_id, start in past]
    peers = rsvp.recommendation_peer_counts(
        session, past_ids, [candidate.activity_id for candidate in candidates]
    )
    distances = {row.id: row.distance_km for row in found if row.distance_km is not None}
    return scoring.candidate_signals(context, candidates, history, distances, peers, browse=browse)


def _home_origin(session: Session, home_area_id: UUID | None) -> str | None:
    if home_area_id is None:
        return None
    centroid = regions.area_centroids(session, {home_area_id}).get(home_area_id)
    if centroid is None:
        return None
    latitude, longitude = centroid
    return f"SRID=4326;POINT({longitude} {latitude})"


def recommend(
    session: Session,
    user_id: UUID,
    request_id: str,
    rsvp_hooks: ActivityRsvpHooks,
    *,
    browse: bool = False,
) -> RecommendationList:
    """Serve the top K and record research data only with active consent."""
    with session.begin():
        users.require_active_account(session, user_id)
        has_consent = users.lock_research_consent(session, user_id)
        if has_consent:
            repository.lock_requests(session, user_id)
        now = datetime.now(UTC)
        profile = users.ranking_profile(session, user_id)
        inputs: dict[UUID, Signals] = {}
        ranker = scoring.ranker(browse, inputs)
        feature_schema = scoring.BROWSE_FEATURE_SCHEMA if browse else scoring.FEATURE_SCHEMA
        if browse:
            region_id = users.browse_region_id(session, user_id)
            areas = regions.browse_area_ids(session, region_id)
            categories = activities.active_interest_categories(
                session, [interest.category_id for interest in profile.interests]
            )
            snapshot_context: dict[str, Any] = {
                "browse_region_id": str(region_id) if region_id is not None else None,
                "interests": [{"category_id": key} for key in sorted(map(str, categories))],
            }
        else:
            categories, pins_source = _pins(session, profile)
            areas = (
                regions.areas_within(session, profile.home_area_id)
                if profile.home_area_id is not None
                else []
            )
            snapshot_context = _context(profile, categories, pins_source)
        scope = activities.RecommendationScope(
            viewer_id=user_id,
            categories=categories,
            areas=areas,
            joined=rsvp.joined_activities(user_id),
            busy=rsvp.conflict_times(user_id, now),
            counts=rsvp.recommendation_counts(),
        )
        ranker_config_hash = config_hash(ranker.config)
        opened = (
            activities.opened_for_recommendations(session, user_id, categories, areas, now)
            if has_consent
            else []
        )
        # A restricted activity made public changes the discovery scope of stored snapshots.
        reuse_context = {
            **snapshot_context,
            "ranker_version": ranker.version,
            "config_hash": ranker_config_hash,
            "feature_schema": feature_schema,
        }
        if opened:
            reuse_context["opened_to_public"] = [str(activity_id) for activity_id in opened]
        params_hash = config_hash(reuse_context)
        if has_consent:
            reused = _reuse(session, user_id, params_hash, now, scope, rsvp_hooks)
            if reused is not None:
                return reused
        origin = None if browse else _home_origin(session, profile.home_area_id)
        found, eligible_count = activities.recommendation_candidates(
            session, scope, now, CANDIDATE_CAP, origin
        )
        seats = rsvp.seat_counts(session, [activity.id for activity in found])
        context = UserContext(
            generated_at=now,
            home_area_id=None if browse else profile.home_area_id,
            pins=() if browse else tuple(categories),
            last_levels=rsvp.last_levels(session, user_id),
            interests=tuple(categories) if browse else (),
        )
        candidates = [
            Candidate(
                activity_id=activity.id,
                category_id=activity.category_id,
                venue_id=activity.venue_id,
                area_id=activity.area_id,
                starts_at=activity.starts_at,
                ends_at=activity.ends_at,
                min_players=activity.min_players,
                max_players=activity.max_players,
                waitlist_capacity=activity.waitlist_capacity,
                fee_minor_units=activity.fee_minor_units,
                level=activity.level,
                occupied=seats[activity.id][0],
                waitlisted=seats[activity.id][1],
            )
            for activity in found
        ]
        inputs.update(_ranking_signals(session, user_id, context, candidates, found, browse=browse))
        ranked = ranker.rank(context, candidates)
        # An activity can be cancelled, filled or joined while the list is ranked.
        fresh = activities.eligible_recommendation_ids(
            session, scope, datetime.now(UTC), [row.activity_id for row in ranked]
        )
        served = [row for row in ranked if row.activity_id in fresh][:K]
        views = activities.activity_views(
            session, user_id, [row.activity_id for row in served], rsvp_hooks
        )
        if not has_consent:
            # Keep the response identifier in the existing shape without storing it.
            return _response(uuid4(), views, [None] * len(views))
        hosted, joined = activities.recommendation_excluded_counts(session, scope, now)
        recommendation_id = repository.add_request(
            session,
            request_id=request_id,
            user_id=user_id,
            ranker_version=ranker.version,
            config_hash=ranker_config_hash,
            params_hash=params_hash,
            feature_schema=feature_schema,
            candidate_count=eligible_count,
            context={
                **snapshot_context,
                "excluded": {"hosted": hosted, "joined": joined},
            },
            generated_at=now,
        )
        snapshot_features = browse_features if browse else features
        repository.add_candidates(
            session,
            recommendation_id,
            ranked,
            {
                item.activity_id: {
                    **snapshot_features(context, item),
                    "signals": inputs[item.activity_id].present(),
                }
                for item in candidates
            },
        )
        impressions = repository.add_impressions(session, recommendation_id, served, now)
        return _response(recommendation_id, views, impressions)


def _context(profile: RankingProfile, pins: list[UUID], pins_source: str) -> dict[str, Any]:
    return {
        "home_area_id": str(profile.home_area_id) if profile.home_area_id else None,
        "pins": [str(pin) for pin in pins],
        "pins_source": pins_source,
        "interests": sorted(
            ({"category_id": str(i.category_id)} for i in profile.interests),
            key=lambda interest: interest["category_id"],
        ),
    }


def record_events(session: Session, user_id: UUID, batch: RecommendationEvents) -> None:
    """Store views and clicks of the user's own impressions; all or nothing (§11.2).

    Each column keeps its earliest valid observation. A click never implies a view.
    """
    now = datetime.now(UTC)
    with session.begin():
        served = repository.served_times(
            session, user_id, {event.impression_id for event in batch.events}
        )
        for event in batch.events:
            served_at = served.get(event.impression_id)
            if served_at is None or not (
                served_at - CLOCK_SKEW <= event.occurred_at <= now + CLOCK_SKEW
            ):
                raise InvalidRecommendationEvents
        for event in batch.events:
            at = min(max(event.occurred_at, served[event.impression_id]), now)
            repository.record_event(session, event.impression_id, _COLUMNS[event.type], at)


def forget_user(session: Session, user_id: UUID) -> None:
    """Research consent withdrawn: delete the user's recommendation data (ADR 0014)."""
    repository.delete_for_user(session, user_id)


def impression_belongs(
    session: Session, user_id: UUID, activity_id: UUID, impression_id: UUID
) -> bool:
    """For `rsvp` (T-W3.02): keep a join's impression only when it was served to this user for
    this activity. A read, in the join transaction; `recommend` still writes nothing on a join."""
    return repository.impression_served(session, impression_id, user_id, activity_id)
