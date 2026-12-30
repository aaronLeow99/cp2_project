"""Observed records of a simulated world. No latent preference appears in any field."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

type Value = str | int | UUID | tuple[UUID, ...] | None

# Event kinds. `confirmed` carries value "host" for the host's own seat.
CONFIRMED = "confirmed"
WAITLISTED = "waitlisted"
WITHDRAWN = "withdrawn"
ACTIVITY_CANCELLED = "activity_cancelled"
CAPACITY = "capacity"  # value: the new maximum number of players
PINS = "pins"  # value: the user's new ordered category pins
MOVED = "moved"  # value: the user's new home area
ATTENDANCE = "attendance"  # value: attended, no_show or unknown; at = verification time


@dataclass(frozen=True)
class Area:
    id: UUID
    x_km: float
    y_km: float


@dataclass(frozen=True)
class Venue:
    id: UUID
    area_id: UUID
    point: tuple[float, float] | None  # None: use the area centroid


@dataclass(frozen=True)
class User:
    id: UUID
    created_at: datetime
    radius_km: float
    home_area_id: UUID
    pins: tuple[UUID, ...]
    self_skill: tuple[tuple[UUID, int], ...]  # empty when the user skipped self-rating
    blocked_hosts: frozenset[UUID]


@dataclass(frozen=True)
class Activity:
    id: UUID
    category_id: UUID
    venue_id: UUID
    host_id: UUID
    published_at: datetime
    starts_at: datetime
    ends_at: datetime
    min_players: int
    max_players: int
    waitlist_capacity: int
    skill_min: int
    skill_max: int
    fee_minor_units: int
    public: bool


@dataclass(frozen=True)
class Event:
    at: datetime
    kind: str
    user_id: UUID | None = None
    activity_id: UUID | None = None
    value: Value = None


@dataclass(frozen=True)
class Request:
    id: UUID
    user_id: UUID
    at: datetime


@dataclass(frozen=True)
class Observed:
    seed: int
    categories: tuple[UUID, ...]
    areas: tuple[Area, ...]
    venues: tuple[Venue, ...]
    users: tuple[User, ...]
    activities: tuple[Activity, ...]
    events: tuple[Event, ...]  # sorted by time, then by generation order
    requests: tuple[Request, ...]  # sorted by time
