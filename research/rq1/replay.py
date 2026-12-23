"""Point-in-time candidate snapshots (system_design §11.1, INV-10).

`Replay` applies the event log in time order and builds each request's context and candidate set
from events at or before the request time only. A later event, correction or revised outcome
cannot change an earlier snapshot. Labels are not read here.
"""

import math
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from gatherx.ml.recommend.ranker import Candidate, UserContext
from research.pipelines.temporal_split import fingerprint
from research.rq1 import model as m
from research.rq1.config import CANDIDATE_CAP, MALAYSIA


@dataclass(frozen=True)
class CandidateV1(Candidate):
    """replay-v1 as published: the activity's 1-5 skill range (frozen with freeze-v1).

    The app replaced the range with one activity level (ADR 0026). replay-v1 keeps its own inputs,
    so its snapshots, digests and results do not change; replay-v2 (T-W8.01) uses levels.
    """

    skill_min: int
    skill_max: int


@dataclass(frozen=True)
class UserContextV1(UserContext):
    """replay-v1 as published: the onboarding self-rating per category, 1 to 5."""

    self_skill: Mapping[UUID, int]


TIME_BUCKETS = 8  # four dayparts by weekday or weekend
MIN_TIME_HISTORY = 3


@dataclass(frozen=True)
class Evidence:
    """Raw as-of facts about one candidate. Normalisation rules turn them into signals."""

    pin_position: int | None
    history_share: float | None  # share of the user's current bookings in the category
    self_skill: int | None
    distance_km: float
    time_share: float | None  # None below three bookings
    peers: int | None  # confirmed members known from past activities; None without history
    lead_hours: float
    members: int  # distinct non-host confirmed members


@dataclass(frozen=True)
class Snapshot:
    request: m.Request
    context: UserContextV1
    candidates: tuple[CandidateV1, ...]  # soonest first, at most CANDIDATE_CAP
    evidence: Mapping[UUID, Evidence]
    eligible: int  # before the cap
    digest: str


def daypart_bucket(moment: datetime) -> int:
    local = moment.astimezone(MALAYSIA)
    part = 0 if local.hour < 12 else 1 if local.hour < 17 else 2 if local.hour < 21 else 3
    return part + 4 * (local.weekday() >= 5)


class Replay:
    def __init__(self, observed: m.Observed) -> None:
        self.observed = observed
        self.users = {u.id: u for u in observed.users}
        self.activities = {a.id: a for a in observed.activities}
        self.venues = {v.id: v for v in observed.venues}
        self.areas = {a.id: a for a in observed.areas}
        self._pending = sorted(observed.activities, key=lambda a: (a.published_at, a.id))
        self._open: list[m.Activity] = []
        self._next_event = 0
        self.confirmed: dict[UUID, set[UUID]] = {}  # activity -> members including the host
        self.waitlisted: dict[UUID, set[UUID]] = {}
        self.cancelled: set[UUID] = set()
        self.capacity = {a.id: a.max_players for a in observed.activities}
        self.pins = {u.id: u.pins for u in observed.users}
        self.area = {u.id: u.home_area_id for u in observed.users}
        self.joined: dict[UUID, set[UUID]] = {u.id: set() for u in observed.users}  # confirmed now
        self.ever: dict[UUID, set[UUID]] = {u.id: set() for u in observed.users}
        self.bookings: dict[UUID, set[UUID]] = {u.id: set() for u in observed.users}  # non-host
        self.last = datetime.min.replace(tzinfo=UTC)

    def advance(self, at: datetime) -> None:
        """Apply every event at or before `at`."""
        if at < self.last:
            raise ValueError("A replay moves forward in time only")
        self.last = at
        events = self.observed.events
        while self._next_event < len(events) and events[self._next_event].at <= at:
            self._apply(events[self._next_event])
            self._next_event += 1
        while self._pending and self._pending[0].published_at <= at:
            self._open.append(self._pending.pop(0))
        self._open = [a for a in self._open if a.starts_at > at]

    def _apply(self, event: m.Event) -> None:
        user, act = event.user_id, event.activity_id
        if event.kind == m.CONFIRMED and user and act:
            self.confirmed.setdefault(act, set()).add(user)
            self.joined[user].add(act)
            self.ever[user].add(act)
            if event.value != "host":
                self.bookings[user].add(act)
        elif event.kind == m.WAITLISTED and user and act:
            self.waitlisted.setdefault(act, set()).add(user)
            self.ever[user].add(act)
        elif event.kind == m.WITHDRAWN and user and act:
            self.confirmed.get(act, set()).discard(user)
            self.joined[user].discard(act)
            self.bookings[user].discard(act)
        elif event.kind == m.ACTIVITY_CANCELLED and act:
            self.cancelled.add(act)
        elif event.kind == m.CAPACITY and act and isinstance(event.value, int):
            self.capacity[act] = event.value
        elif event.kind == m.PINS and user and isinstance(event.value, tuple):
            self.pins[user] = event.value
        elif event.kind == m.MOVED and user and isinstance(event.value, UUID):
            self.area[user] = event.value

    def _venue_point(self, venue_id: UUID) -> tuple[float, float]:
        venue = self.venues[venue_id]
        if venue.point is not None:
            return venue.point
        area = self.areas[venue.area_id]
        return (area.x_km, area.y_km)

    def _distance(self, user: UUID, venue_id: UUID) -> float:
        home = self.areas[self.area[user]]
        x, y = self._venue_point(venue_id)
        return math.hypot(home.x_km - x, home.y_km - y)

    def _eligible(self, user: m.User, act: m.Activity, at: datetime) -> bool:
        members = self.confirmed.get(act.id, set())
        waitlist = self.waitlisted.get(act.id, set())
        skills = dict(user.self_skill)
        skill = skills.get(act.category_id)
        return (
            act.public
            and act.id not in self.cancelled
            and act.host_id != user.id
            and act.id not in self.ever[user.id]
            and act.host_id not in user.blocked_hosts
            and (skill is None or act.skill_min <= skill <= act.skill_max)
            and self._distance(user.id, act.venue_id) <= user.radius_km
            and (len(members) < self.capacity[act.id] or len(waitlist) < act.waitlist_capacity)
            and not any(
                self.activities[o].starts_at < act.ends_at
                and act.starts_at < self.activities[o].ends_at
                for o in self.joined[user.id]
            )
        )

    def snapshot(self, request: m.Request) -> Snapshot:
        self.advance(request.at)
        user = self.users[request.user_id]
        context = UserContextV1(
            generated_at=request.at,
            home_area_id=self.area[user.id],
            pins=self.pins[user.id],
            last_levels={},
            self_skill=dict((c, s) for c, s in user.self_skill),
        )
        eligible = sorted(
            (a for a in self._open if self._eligible(user, a, request.at)),
            key=lambda a: (a.starts_at, a.id),
        )
        bookings = [self.activities[a] for a in self.bookings[user.id]]
        counts: dict[UUID, int] = {}
        buckets = [0] * TIME_BUCKETS
        for booking in bookings:
            counts[booking.category_id] = counts.get(booking.category_id, 0) + 1
            buckets[daypart_bucket(booking.starts_at)] += 1
        peers: set[UUID] = set()
        for booking in bookings:
            peers |= self.confirmed.get(booking.id, set())
        peers.discard(user.id)
        candidates, evidence = [], {}
        for act in eligible[:CANDIDATE_CAP]:
            members = self.confirmed.get(act.id, set())
            non_host = members - {act.host_id}
            candidates.append(
                CandidateV1(
                    activity_id=act.id,
                    category_id=act.category_id,
                    venue_id=act.venue_id,
                    area_id=self.venues[act.venue_id].area_id,
                    starts_at=act.starts_at,
                    ends_at=act.ends_at,
                    min_players=act.min_players,
                    max_players=self.capacity[act.id],
                    waitlist_capacity=act.waitlist_capacity,
                    fee_minor_units=act.fee_minor_units,
                    level="all_levels",
                    occupied=len(members),
                    waitlisted=len(self.waitlisted.get(act.id, set())),
                    skill_min=act.skill_min,
                    skill_max=act.skill_max,
                )
            )
            position = (
                context.pins.index(act.category_id) + 1 if act.category_id in context.pins else None
            )
            evidence[act.id] = Evidence(
                pin_position=position,
                history_share=counts.get(act.category_id, 0) / len(bookings) if bookings else None,
                self_skill=context.self_skill.get(act.category_id),
                distance_km=self._distance(user.id, act.venue_id),
                time_share=(
                    (buckets[daypart_bucket(act.starts_at)] + 1) / (max(buckets) + 1)
                    if len(bookings) >= MIN_TIME_HISTORY
                    else None
                ),
                peers=len(non_host & peers) if bookings else None,
                lead_hours=(act.starts_at - request.at).total_seconds() / 3600,
                members=len(non_host),
            )
        digest = fingerprint(
            [
                str(request.id),
                request.at.isoformat(),
                str(context.home_area_id),
                [str(p) for p in context.pins],
                sorted((str(c), s) for c, s in context.self_skill.items()),
                [
                    [
                        str(c.activity_id),
                        c.occupied,
                        c.waitlisted,
                        c.max_players,
                        repr(evidence[c.activity_id]),
                    ]
                    for c in candidates
                ],
                len(eligible),
            ]
        )
        return Snapshot(request, context, tuple(candidates), evidence, len(eligible), digest)


def snapshots(observed: m.Observed) -> Iterator[Snapshot]:
    replay = Replay(observed)
    for request in observed.requests:
        yield replay.snapshot(request)
