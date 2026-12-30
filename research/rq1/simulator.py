"""Independent world simulator for the RQ1 replay (T-6.08).

Users choose what to join from latent preferences drawn in this module. The rankers never see
them, and this module imports nothing from the rankers, the signals or the replay. The observed
output has only what a platform records: profiles, activities and time-stamped events.

Latent terms with no ranker counterpart: an activity vibe, fee sensitivity, a persistent pair
effect, seat scarcity and an outside option. Terms that model the same real-world factor as a
ranker signal (taste, skill, distance, time of day, friends, lead time) use other inputs and other
functional forms: continuous latent values instead of pins and self-ratings, travel minutes with
congestion instead of area-centroid distance, a circular hour preference instead of a bucket share,
a friend graph instead of past co-participation, and a log-lead preference instead of a decay.
"""

import heapq
import math
from bisect import bisect_right
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from random import Random
from uuid import NAMESPACE_URL, UUID, uuid5

from research.rq1 import model as m
from research.rq1.config import (
    CATEGORIES,
    FOLLOW_UP_DAYS,
    MALAYSIA,
    REQUEST_DAYS,
    WARMUP_DAYS,
    SimConfig,
    day_start,
)

# Latent utility weights (logit scale).
W_TASTE, W_VIBE, W_SKILL, W_HOUR, W_LEAD, W_FRIEND, W_FILL, W_PAIR = (
    1.0,
    0.6,
    0.45,
    1.2,
    0.3,
    0.5,
    0.8,
    0.6,
)
NO_BOOKING_AFTER = timedelta(minutes=30)
MAX_LEAD_DAYS = 21
HORIZON_DAYS = 140  # latest activity start day
_MASK = (1 << 64) - 1


def _id(seed: int, kind: str, index: int) -> UUID:
    return uuid5(NAMESPACE_URL, f"gatherx-rq1/{seed}/{kind}/{index}")


def _pair_noise(seed: int, user: int, activity: int) -> float:
    """A persistent logistic effect for one user and activity, without storing a matrix."""
    x = (
        seed * 0x9E3779B97F4A7C15 + user * 0xBF58476D1CE4E5B9 + activity * 0x94D049BB133111EB
    ) & _MASK
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & _MASK
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & _MASK
    x ^= x >> 31
    p = ((x >> 11) + 0.5) / (1 << 53)
    return W_PAIR * math.log(p / (1 - p))


def _poisson(rng: Random, mean: float) -> int:
    limit, count, product = math.exp(-mean), 0, rng.random()
    while product > limit:
        count += 1
        product *= rng.random()
    return count


@dataclass
class _User:
    idx: int
    id: UUID
    created: datetime
    home: int
    point: tuple[float, float]
    radius: float
    taste: list[float]
    vibe: list[float]
    skill: list[float]
    hour: float
    weekday: list[float]
    travel: float
    fee: float
    lead: float
    reliability: float
    outside: float
    friends: set[int] = field(default_factory=set)
    blocked: set[int] = field(default_factory=set)
    confirmed: set[int] = field(default_factory=set)
    ever: set[int] = field(default_factory=set)


@dataclass
class _Activity:
    idx: int
    id: UUID
    category: int
    venue: int
    host: int
    published: datetime
    start: datetime
    end: datetime
    min_players: int
    max_players: int
    waitlist: int
    skill_min: int
    skill_max: int
    fee: int
    public: bool
    level: float
    vibe: list[float]
    cancelled: bool = False
    members: set[int] = field(default_factory=set)
    queue: set[int] = field(default_factory=set)


def _utc(day: float, hour: float) -> datetime:
    return day_start(0) + timedelta(days=day, hours=hour)


def _visit_hour(rng: Random) -> float:
    pick = rng.random()
    mean, spread = (8.5, 1.0) if pick < 0.18 else (12.5, 0.8) if pick < 0.40 else (20.5, 1.8)
    return min(23.9, max(6.0, rng.gauss(mean, spread)))


def _clip_skill(value: float) -> int:
    return min(5, max(1, round(value)))


class _World:
    def __init__(self, seed: int, config: SimConfig) -> None:
        self.seed, self.config, self.rng = seed, config, Random(seed)
        self.categories = tuple(_id(seed, "category", i) for i in range(len(CATEGORIES)))
        self.events: list[m.Event] = []
        self.requests: list[m.Request] = []
        self.heap: list[tuple[float, int, str, tuple[int, ...]]] = []
        self.counter = 0
        self._places()
        self._users()
        self._activities()
        self._friends_and_blocks()
        self._schedule()

    def push(self, when: datetime, kind: str, *payload: int) -> None:
        self.counter += 1
        heapq.heappush(self.heap, (when.timestamp(), self.counter, kind, payload))

    def _places(self) -> None:
        rng, cfg = self.rng, self.config
        self.area_xy = [(rng.uniform(0, 40), rng.uniform(0, 40)) for _ in range(cfg.areas)]
        self.congestion = [
            [math.exp(rng.gauss(0, 0.25)) for _ in range(cfg.areas)] for _ in range(cfg.areas)
        ]
        self.venue_area = [rng.randrange(cfg.areas) for _ in range(cfg.venues)]
        self.venue_xy = []
        for area in self.venue_area:
            x, y = self.area_xy[area]
            self.venue_xy.append((x + rng.gauss(0, 1.5), y + rng.gauss(0, 1.5)))
        self.venue_has_point = [rng.random() < 0.7 for _ in range(cfg.venues)]
        self.popularity = [rng.uniform(0.5, 1.5) for _ in CATEGORIES]

    def _users(self) -> None:
        rng, cfg = self.rng, self.config
        self.users: list[_User] = []
        first = day_start(-WARMUP_DAYS)
        for idx in range(cfg.users):
            cold = rng.random() < cfg.cold_start_share
            created = (
                first if not cold else _utc(rng.uniform(-WARMUP_DAYS + 7, 90), rng.uniform(8, 22))
            )
            home = rng.randrange(cfg.areas)
            x, y = self.area_xy[home]
            self.users.append(
                _User(
                    idx=idx,
                    id=_id(self.seed, "user", idx),
                    created=created,
                    home=home,
                    point=(x + rng.gauss(0, 1.2), y + rng.gauss(0, 1.2)),
                    radius=rng.choice((15.0, 25.0, 40.0, 60.0)),
                    taste=[rng.gauss(0, 1.4) for _ in CATEGORIES],
                    vibe=[rng.gauss(0, 1) for _ in range(3)],
                    skill=[min(5.0, max(1.0, rng.gauss(3, 1.1))) for _ in CATEGORIES],
                    hour=rng.choice((8.0, 12.0, 17.0, 19.5, 20.5, 21.5)),
                    weekday=[rng.gauss(0, 0.6) for _ in range(7)],
                    travel=rng.uniform(0.25, 0.9),
                    fee=rng.uniform(0, 0.8),
                    lead=rng.choice((12.0, 48.0, 120.0)),
                    reliability=rng.uniform(0.55, 0.97),
                    outside=cfg.outside_utility + rng.gauss(0, 0.4),
                )
            )

    def _activities(self) -> None:
        rng, cfg = self.rng, self.config
        self.acts: list[_Activity] = []
        for idx in range(cfg.activities):
            day = rng.randrange(-WARMUP_DAYS + 3, HORIZON_DAYS)
            weekend = (day_start(day).astimezone(MALAYSIA).weekday()) >= 5
            hour = rng.choice((8, 10, 16, 19, 20) if weekend else (18, 19, 20, 20, 21, 12))
            start = _utc(day, hour + rng.choice((0, 0.5)))
            category = rng.choices(range(len(CATEGORIES)), weights=self.popularity)[0]
            board = CATEGORIES[category] == "board-games"
            maximum = rng.randint(4, 8) if board else rng.randint(6, 16)
            level = rng.uniform(1, 5)
            open_range = rng.random() < 0.3
            published = start - timedelta(days=rng.uniform(2, MAX_LEAD_DAYS))
            eligible = [u.idx for u in self.users if u.created <= published] or [0]
            self.acts.append(
                _Activity(
                    idx=idx,
                    id=_id(self.seed, "activity", idx),
                    category=category,
                    venue=rng.randrange(cfg.venues),
                    host=rng.choice(eligible),
                    published=published,
                    start=start,
                    end=start + timedelta(hours=rng.choice((1, 2, 2, 3))),
                    min_players=max(2, maximum // 2),
                    max_players=maximum,
                    waitlist=rng.choice((0, 2, 4)),
                    skill_min=1 if open_range else _clip_skill(level) - (_clip_skill(level) > 1),
                    skill_max=5 if open_range else _clip_skill(level) + (_clip_skill(level) < 5),
                    fee=rng.choice((0, 0, 500, 1000, 1500)),
                    public=rng.random() < 0.92,
                    level=level,
                    vibe=[rng.gauss(0, 1) for _ in range(3)],
                )
            )
        self.initial_max = {a.idx: a.max_players for a in self.acts}
        self.acts.sort(key=lambda a: (a.start, a.idx))
        self.starts = [a.start for a in self.acts]
        self.acts_by_idx = {a.idx: a for a in self.acts}

    def _friends_and_blocks(self) -> None:
        rng, cfg = self.rng, self.config
        by_area: dict[int, list[int]] = {}
        for user in self.users:
            by_area.setdefault(user.home, []).append(user.idx)
        for user in self.users:
            pool = (
                by_area[user.home]
                if len(by_area[user.home]) > cfg.friends_per_user
                else range(cfg.users)
            )
            for friend in rng.sample(list(pool), min(cfg.friends_per_user, len(pool))):
                if friend != user.idx:
                    user.friends.add(friend)
                    self.users[friend].friends.add(user.idx)
            for blocked in rng.sample(range(cfg.users), rng.choice((0, 0, 1, 2))):
                if blocked != user.idx:
                    user.blocked.add(blocked)

    def observed_pins(self, user: _User) -> tuple[UUID, ...]:
        scores = [(taste + self.rng.gauss(0, 1.0), c) for c, taste in enumerate(user.taste)]
        top = sorted(scores, reverse=True)[:3]
        return tuple(self.categories[c] for _, c in top)

    def _schedule(self) -> None:
        rng, cfg = self.rng, self.config
        self.profiles: list[m.User] = []
        for user in self.users:
            skills = (
                ()
                if rng.random() < cfg.skill_missing_rate
                else tuple(
                    (self.categories[c], _clip_skill(skill + rng.gauss(0, 0.9)))
                    for c, skill in enumerate(user.skill)
                )
            )
            self.profiles.append(
                m.User(
                    id=user.id,
                    created_at=user.created,
                    radius_km=user.radius,
                    home_area_id=_id(self.seed, "area", user.home),
                    pins=self.observed_pins(user),
                    self_skill=skills,
                    blocked_hosts=frozenset(self.users[b].id for b in user.blocked),
                )
            )
            if rng.random() < cfg.pin_change_rate:
                self.push(_utc(rng.uniform(0, REQUEST_DAYS), rng.uniform(0, 24)), "drift", user.idx)
            if rng.random() < cfg.move_rate:
                self.push(_utc(rng.uniform(0, REQUEST_DAYS), rng.uniform(0, 24)), "move", user.idx)
            self._visits(user)
        self.pins = {i: profile.pins for i, profile in enumerate(self.profiles)}
        for act in self.acts:
            self.push(act.published, "host", act.idx)
            if rng.random() < cfg.activity_cancel_rate:
                self.push(
                    act.published + (act.start - act.published - timedelta(hours=2)) * rng.random(),
                    "cancel",
                    act.idx,
                )
            if rng.random() < cfg.capacity_raise_rate:
                self.push(
                    act.published + (act.start - act.published) * rng.random(), "capacity", act.idx
                )

    def _visits(self, user: _User) -> None:
        rng = self.rng
        rate = self.config.visit_rate_per_day * math.exp(rng.gauss(-0.125, 0.5))
        for day in range(-WARMUP_DAYS, REQUEST_DAYS + FOLLOW_UP_DAYS):
            for _ in range(_poisson(rng, rate)):
                when = _utc(day, _visit_hour(rng))
                if when >= user.created:
                    self.push(when, "visit", user.idx, int(0 <= day < REQUEST_DAYS))

    # ---- choice ----
    def _utility(self, user: _User, act: _Activity, now: datetime) -> float:
        local = act.start.astimezone(MALAYSIA)
        hour = local.hour + local.minute / 60
        vx, vy = self.venue_xy[act.venue]
        km = math.hypot(user.point[0] - vx, user.point[1] - vy)
        minutes = 2.4 * km * self.congestion[user.home][self.venue_area[act.venue]]
        lead_hours = max((act.start - now).total_seconds() / 3600, 0.5)
        friends = sum(1 for f in user.friends if f in act.members)
        return (
            W_TASTE * user.taste[act.category]
            + W_VIBE * sum(p * q for p, q in zip(user.vibe, act.vibe, strict=True))
            - W_SKILL * abs(user.skill[act.category] - act.level)
            - user.travel * minutes / 10
            + W_HOUR * math.cos(2 * math.pi * (hour - user.hour) / 16)
            + user.weekday[local.weekday()]
            - W_LEAD * abs(math.log(lead_hours / user.lead))
            - user.fee * act.fee / 1000
            + W_FRIEND * min(friends, 3)
            + W_FILL * len(act.members) / act.max_players
            + _pair_noise(self.seed, user.idx, act.idx)
        )

    def _overlaps(self, user: _User, act: _Activity) -> bool:
        return any(
            self.acts_by_idx[o].start < act.end and act.start < self.acts_by_idx[o].end
            for o in user.confirmed
        )

    def _visit(self, now: datetime, user: _User, record: bool) -> None:
        rng = self.rng
        if record:
            request = m.Request(_id(self.seed, "request", len(self.requests)), user.id, now)
            self.requests.append(request)
        low = bisect_right(self.starts, now + NO_BOOKING_AFTER)
        high = bisect_right(self.starts, now + timedelta(days=MAX_LEAD_DAYS + 1))
        best, best_utility = None, user.outside - math.log(-math.log(rng.random()))
        for act in self.acts[low:high]:
            if (
                not act.public
                or act.cancelled
                or act.published > now
                or act.idx in user.ever
                or act.host == user.idx
                or act.host in user.blocked
                or (len(act.members) >= act.max_players and len(act.queue) >= act.waitlist)
                or self._overlaps(user, act)
            ):
                continue
            utility = self._utility(user, act, now) - math.log(-math.log(rng.random()))
            if utility > best_utility:
                best, best_utility = act, utility
        if best is None:
            return
        delay = rng.expovariate(1 / 2) if rng.random() < 0.8 else rng.uniform(6, 70)
        when = now + timedelta(hours=max(delay, 1 / 3600))
        if when < best.start - timedelta(minutes=5):
            self.push(when, "book", user.idx, best.idx)

    # ---- event handlers ----
    def _log(
        self,
        at: datetime,
        kind: str,
        user: _User | None,
        act: _Activity | None,
        value: m.Value = None,
    ) -> None:
        self.events.append(
            m.Event(at, kind, user.id if user else None, act.id if act else None, value)
        )

    def _book(self, now: datetime, user: _User, act: _Activity) -> None:
        if act.cancelled or act.start <= now or act.idx in user.ever or self._overlaps(user, act):
            return
        if len(act.members) < act.max_players:
            act.members.add(user.idx)
            user.confirmed.add(act.idx)
            user.ever.add(act.idx)
            self._log(now, m.CONFIRMED, user, act)
            rng = self.rng
            if rng.random() < self.config.withdrawal_rate:
                self.push(now + (act.start - now) * rng.random(), "withdraw", user.idx, act.idx)
            lead = act.start - now
            chance = user.reliability - (0.08 if lead >= timedelta(hours=24) else 0)
            if rng.random() < self.config.unknown_outcome_rate:
                label, when = "unknown", act.end + timedelta(hours=24)
            else:
                label = "attended" if rng.random() < chance else "no_show"
                when = act.end + timedelta(hours=rng.uniform(0, 24))
            self.push(when, f"attend:{label}", user.idx, act.idx)
        elif len(act.queue) < act.waitlist:
            act.queue.add(user.idx)
            user.ever.add(act.idx)
            self._log(now, m.WAITLISTED, user, act)

    def run(self) -> m.Observed:
        while self.heap:
            stamp, _, kind, payload = heapq.heappop(self.heap)
            now = datetime.fromtimestamp(stamp, UTC)
            if kind == "visit":
                self._visit(now, self.users[payload[0]], bool(payload[1]))
            elif kind == "book":
                self._book(now, self.users[payload[0]], self.acts_by_idx[payload[1]])
            elif kind == "host":
                act = self.acts_by_idx[payload[0]]
                host = self.users[act.host]
                act.members.add(host.idx)
                self._log(now, m.CONFIRMED, host, act, "host")
            elif kind == "withdraw":
                user, act = self.users[payload[0]], self.acts_by_idx[payload[1]]
                if payload[0] in act.members and not act.cancelled and act.start > now:
                    act.members.discard(payload[0])
                    user.confirmed.discard(act.idx)
                    self._log(now, m.WITHDRAWN, user, act)
            elif kind == "cancel":
                act = self.acts_by_idx[payload[0]]
                act.cancelled = True
                self._log(now, m.ACTIVITY_CANCELLED, None, act)
            elif kind == "capacity":
                act = self.acts_by_idx[payload[0]]
                act.max_players += 2
                self._log(now, m.CAPACITY, None, act, act.max_players)
            elif kind == "drift":
                user = self.users[payload[0]]
                pinned = {self.categories.index(c) for c in self.pins[user.idx]}
                new = max(
                    (c for c in range(len(CATEGORIES)) if c not in pinned),
                    key=lambda c: user.taste[c],
                )
                user.taste[new] += 1.5
                self.pins[user.idx] = (*self.pins[user.idx][:2], self.categories[new])
                self._log(now, m.PINS, user, None, self.pins[user.idx])
            elif kind == "move":
                user = self.users[payload[0]]
                user.home = self.rng.randrange(self.config.areas)
                x, y = self.area_xy[user.home]
                user.point = (x + self.rng.gauss(0, 1.2), y + self.rng.gauss(0, 1.2))
                self._log(now, m.MOVED, user, None, _id(self.seed, "area", user.home))
            elif kind.startswith("attend:"):
                user, act = self.users[payload[0]], self.acts_by_idx[payload[1]]
                if payload[0] in act.members and not act.cancelled:
                    self._log(now, m.ATTENDANCE, user, act, kind.split(":", 1)[1])
        return self.observed()

    def observed(self) -> m.Observed:
        areas = tuple(
            m.Area(_id(self.seed, "area", i), x, y) for i, (x, y) in enumerate(self.area_xy)
        )
        venues = tuple(
            m.Venue(
                _id(self.seed, "venue", i),
                _id(self.seed, "area", self.venue_area[i]),
                self.venue_xy[i] if self.venue_has_point[i] else None,
            )
            for i in range(self.config.venues)
        )
        activities = tuple(
            m.Activity(
                id=a.id,
                category_id=self.categories[a.category],
                venue_id=venues[a.venue].id,
                host_id=self.users[a.host].id,
                published_at=a.published,
                starts_at=a.start,
                ends_at=a.end,
                min_players=a.min_players,
                max_players=self.initial_max[a.idx],
                waitlist_capacity=a.waitlist,
                skill_min=a.skill_min,
                skill_max=a.skill_max,
                fee_minor_units=a.fee,
                public=a.public,
            )
            for a in sorted(self.acts, key=lambda a: a.idx)
        )
        return m.Observed(
            seed=self.seed,
            categories=self.categories,
            areas=areas,
            venues=venues,
            users=tuple(self.profiles),
            activities=activities,
            events=tuple(self.events),
            requests=tuple(self.requests),
        )


def simulate(seed: int, config: SimConfig | None = None) -> m.Observed:
    return _World(seed, config or SimConfig()).run()
