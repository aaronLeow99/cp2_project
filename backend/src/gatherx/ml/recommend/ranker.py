"""The ranking interface for For You (system_design §11, T-W2.02, ADR 0014).

Pure and deterministic: no database, clock or randomness. The caller reads every input at
`generated_at` (INV-10) and stores what a ranker saw, so a request can be replayed later.
"""

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from uuid import UUID

type Json = None | bool | int | float | str | list[Json] | dict[str, Json]

FEATURE_SCHEMA = "rq1-candidate-v1"


@dataclass(frozen=True)
class UserContext:
    """What the ranker knows about the user at `generated_at`."""

    generated_at: datetime
    home_area_id: UUID | None
    pins: tuple[UUID, ...]  # ordered, at most 3
    self_skill: Mapping[UUID, int]  # category -> onboarding self-rated skill, 1 to 5


@dataclass(frozen=True)
class Candidate:
    """An eligible activity, with values read at `generated_at`."""

    activity_id: UUID
    category_id: UUID
    venue_id: UUID
    area_id: UUID
    starts_at: datetime
    ends_at: datetime
    min_players: int
    max_players: int
    waitlist_capacity: int
    fee_minor_units: int
    skill_min: int
    skill_max: int
    occupied: int  # confirmed and offered seats
    waitlisted: int


@dataclass(frozen=True)
class Ranked:
    activity_id: UUID
    rank: int  # 1-based
    relevance_score: float
    final_score: float


class Ranker(Protocol):
    version: str
    config: Mapping[str, Json]

    def rank(self, context: UserContext, candidates: Sequence[Candidate]) -> list[Ranked]:
        """Every candidate, best first. The caller takes the top K."""
        ...


def config_hash(config: Mapping[str, Json]) -> str:
    """SHA-256 of the canonical JSON config: any change to the config changes the hash."""
    canonical = json.dumps(config, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(canonical.encode()).hexdigest()


def features(context: UserContext, candidate: Candidate) -> dict[str, Json]:
    """The stored feature values of one candidate (schema `FEATURE_SCHEMA`)."""
    pinned = (
        context.pins.index(candidate.category_id) + 1
        if candidate.category_id in context.pins
        else None
    )
    return {
        "category_id": str(candidate.category_id),
        "venue_id": str(candidate.venue_id),
        "area_id": str(candidate.area_id),
        "starts_at": candidate.starts_at.isoformat(),
        "ends_at": candidate.ends_at.isoformat(),
        "lead_seconds": int((candidate.starts_at - context.generated_at).total_seconds()),
        "duration_seconds": int((candidate.ends_at - candidate.starts_at).total_seconds()),
        "min_players": candidate.min_players,
        "max_players": candidate.max_players,
        "waitlist_capacity": candidate.waitlist_capacity,
        "occupied": candidate.occupied,
        "waitlisted": candidate.waitlisted,
        "fee_minor_units": candidate.fee_minor_units,
        "skill_min": candidate.skill_min,
        "skill_max": candidate.skill_max,
        "pinned_position": pinned,
        "self_skill": context.self_skill.get(candidate.category_id),
        "same_area": candidate.area_id == context.home_area_id,
    }
