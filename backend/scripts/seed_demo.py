"""Demo activities for local development only (T-W2.01): `make seed-demo` or `pnpm seed:demo`.

Not a migration and not in the image (the Dockerfile copies only `backend/src`). It refuses any
database that is not on this machine or the compose network, and writes in one transaction:
40 demo users (`@demo.gatherx.localhost`, verified, onboarded, no usable password), 16 venues
in seeded areas and about 60 published activities over the next three weeks, with RSVPs. No
outbox events or scheduled tasks, so no email, push or reminder is sent.

Every run first removes the previous demo rows, so dates stay fresh and a re-run gives the
same shape. `--reset` only removes them. `--join-as <username>` books that existing account
into two upcoming demo activities (removed again with the demo rows).
"""

import argparse
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, timezone
from random import Random
from secrets import token_urlsafe
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from pwdlib import PasswordHash
from sqlalchemy import Float, create_engine, func, make_url, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.modules.activities.models import Activity, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User

DEMO_DOMAIN = "demo.gatherx.localhost"
LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1", "postgres"})
MYT = timezone(timedelta(hours=8))
SEATED = ("confirmed", "offered")
_NAMESPACE = uuid5(NAMESPACE_URL, "https://gatherx.localhost/demo-seed")

# Common Malaysian names (Malay, Chinese, Indian); no public figures.
HOSTS = [
    ("hafiz_rahman", "Hafiz Rahman", "my-sgr-petaling-jaya"),
    ("weijie_tan", "Tan Wei Jie", "my-kl-cheras"),
    ("kavitha_raj", "Kavitha Raj", "my-sgr-subang-jaya"),
    ("shufen_lim", "Lim Shu Fen", "my-kl-bangsar"),
    ("darren_ong", "Darren Ong", "my-sgr-puchong"),
    ("aisyah_kamal", "Siti Aisyah Kamal", "my-sgr-shah-alam"),
    ("arjun_menon", "Arjun Menon", "my-kl-mont-kiara"),
    ("chloe_yap", "Chloe Yap", "my-kl-kepong"),
    ("amirul_hakim", "Amirul Hakim", "my-kl-setapak"),
    ("jasmine_lee", "Jasmine Lee", "my-kl-bukit-jalil"),
]
PLAYERS = [
    "Nur Aina",
    "Kelvin Chong",
    "Priya Subramaniam",
    "Faiz Iskandar",
    "Wong Mei Ling",
    "Daniel Chua",
    "Aisyah Zulkifli",
    "Vinod Kumar",
    "Joanne Teh",
    "Irfan Zakaria",
    "Samantha Lau",
    "Muthu Krishnan",
    "Nadia Ismail",
    "Brandon Goh",
    "Chan Hui Min",
    "Syafiq Rosli",
    "Deepa Nair",
    "Marcus Chia",
    "Farah Hanim",
    "Lee Jun Hao",
    "Shalini Devi",
    "Azri Hamdan",
    "Rachel Khoo",
    "Haziq Azman",
    "Evelyn Ng",
    "Ganesh Pillai",
    "Izzati Rahim",
    "Low Wei Xiang",
    "Melissa Anthony",
    "Zul Fikri",
]
AREAS = [
    "my-sgr-petaling-jaya",
    "my-sgr-subang-jaya",
    "my-kl-cheras",
    "my-kl-bangsar",
    "my-sgr-puchong",
    "my-sgr-shah-alam",
    "my-kl-mont-kiara",
    "my-kl-kepong",
    "my-kl-setapak",
    "my-kl-bukit-jalil",
]

# Place + facility type, never a business name; road-level addresses with no house number.
# (name, address, area, kinds of activity)
VENUES = [
    (
        "SS3 community hall courts",
        "Jalan SS 3/37, Petaling Jaya",
        "my-sgr-petaling-jaya",
        ("badminton", "table-tennis"),
    ),
    ("Seksyen 17 futsal courts", "Jalan 17/45, Petaling Jaya", "my-sgr-petaling-jaya", ("futsal",)),
    (
        "SS15 board game cafe",
        "Jalan SS 15/4, Subang Jaya",
        "my-sgr-subang-jaya",
        ("board-games", "mahjong"),
    ),
    (
        "USJ 4 sports hall",
        "Jalan USJ 4/1, Subang Jaya",
        "my-sgr-subang-jaya",
        ("badminton", "volleyball", "pickleball"),
    ),
    ("Taman Connaught badminton hall", "Jalan Cerdas, Cheras", "my-kl-cheras", ("badminton",)),
    (
        "Taman Midah community centre",
        "Jalan Midah 8, Cheras",
        "my-kl-cheras",
        ("mahjong", "board-games"),
    ),
    (
        "Bangsar community centre",
        "Jalan Terasek, Bangsar",
        "my-kl-bangsar",
        ("board-games", "karaoke"),
    ),
    ("Bukit Gasing trailhead", "Jalan Gasing, Bangsar", "my-kl-bangsar", ("hiking", "running")),
    ("Puchong Jaya futsal courts", "Jalan Kenari, Puchong", "my-sgr-puchong", ("futsal",)),
    (
        "Bandar Puteri sports hall",
        "Jalan Puteri 2, Puchong",
        "my-sgr-puchong",
        ("pickleball", "badminton"),
    ),
    (
        "Seksyen 7 sports complex",
        "Jalan Plumbum 7/102, Shah Alam",
        "my-sgr-shah-alam",
        ("futsal", "basketball", "badminton"),
    ),
    ("Shah Alam lake gardens loop", "Persiaran Damai, Shah Alam", "my-sgr-shah-alam", ("running",)),
    (
        "Mont Kiara condo clubhouse courts",
        "Jalan Kiara 3, Mont Kiara",
        "my-kl-mont-kiara",
        ("basketball", "volleyball", "table-tennis"),
    ),
    (
        "Kepong metropolitan park track",
        "Jalan Metro Prima, Kepong",
        "my-kl-kepong",
        ("running", "football"),
    ),
    ("Setapak futsal courts", "Jalan Genting Kelang, Setapak", "my-kl-setapak", ("futsal",)),
    (
        "Bukit Jalil park track",
        "Jalan Jalil Perkasa, Bukit Jalil",
        "my-kl-bukit-jalil",
        ("running", "hiking", "table-tennis"),
    ),
]


@dataclass(frozen=True)
class Plan:
    """How one kind of activity is usually played: titles, start hours, length, size, price."""

    titles: tuple[str, ...]
    hours: tuple[float, ...]
    weekend_hours: tuple[float, ...]
    length: float
    sizes: tuple[int, ...]
    fees: tuple[int, ...]  # sen; 0 = free
    skill: tuple[int, int] = (1, 5)


PLANS: dict[str, Plan] = {
    "badminton": Plan(
        (
            "Weeknight doubles, intermediate",
            "Morning rally, beginners welcome",
            "Mixed doubles practice",
            "Casual doubles after work",
            "Competitive doubles, level 4+",
            "Sunday social badminton",
        ),
        (20, 20.5, 21),
        (8, 9, 16),
        2,
        (4, 6, 8, 8),
        (800, 1000, 1200, 1500),
        (1, 5),
    ),
    "futsal": Plan(
        (
            "5v5 futsal, need 2 more",
            "Midweek kickabout",
            "Friendly 5v5, all levels",
            "Futsal after work",
            "Ladies futsal session",
            "Weekend futsal league warm-up",
        ),
        (21, 21.5, 20),
        (9, 17, 20),
        1.5,
        (10, 10, 12),
        (800, 1000, 1200),
    ),
    "board-games": Plan(
        (
            "Catan and Splendor, beginners welcome",
            "Werewolf night, 10 players",
            "Board game night: Ticket to Ride",
            "Avalon and Coup evening",
            "Teach-and-play: Wingspan",
            "Cosy co-op games: Pandemic",
        ),
        (19.5, 20),
        (14, 15, 19.5),
        3,
        (4, 5, 6, 8, 10),
        (0, 0, 500, 500),
    ),
    "mahjong": Plan(
        (
            "Need 1 more for a four",
            "Weekend mahjong, no stakes",
            "Teach-and-play mahjong for newcomers",
            "Afternoon mahjong table",
        ),
        (20,),
        (14, 15),
        3,
        (4,),
        (0,),
    ),
    "basketball": Plan(
        ("3v3 half-court pickup", "Full-court run, intermediate", "Evening shootaround"),
        (20, 20.5),
        (9, 17),
        2,
        (6, 10),
        (0, 500, 800),
    ),
    "volleyball": Plan(
        ("Indoor volleyball, mixed", "Beginner volleyball drills"),
        (20,),
        (10, 16),
        2,
        (12,),
        (800, 1000),
    ),
    "pickleball": Plan(
        ("Pickleball open play", "Intro to pickleball", "Pickleball doubles ladder"),
        (19.5, 20),
        (8, 9),
        2,
        (4, 8),
        (1000, 1200),
    ),
    "table-tennis": Plan(
        ("Table tennis practice night", "Ping pong singles, casual"),
        (20,),
        (15,),
        2,
        (4, 6),
        (0, 500),
    ),
    "football": Plan(
        ("7-a-side on grass", "Sunday morning football"), (20,), (8,), 2, (14, 16), (1000,)
    ),
    "hiking": Plan(
        (
            "Bukit Gasing sunrise hike",
            "Easy trail walk, newcomers welcome",
            "Weekend hill hike, moderate pace",
        ),
        (),
        (6.5, 7),
        3,
        (8, 12, 15),
        (0,),
    ),
    "running": Plan(
        ("Easy 5 km social run", "Tempo run, 8 km", "Saturday long run, 12 km"),
        (6.5, 20),
        (6.5, 7),
        1.5,
        (8, 15, 20),
        (0,),
    ),
    "karaoke": Plan(
        ("Friday karaoke night", "Karaoke after work"), (20.5,), (15, 20), 3, (6, 8), (2000,)
    ),
}
# The broad category of each kind (ADR 0026; the same mapping as migration 0036).
CATEGORY_OF = {
    "badminton": "sports",
    "futsal": "sports",
    "basketball": "sports",
    "volleyball": "sports",
    "pickleball": "sports",
    "table-tennis": "sports",
    "football": "sports",
    "board-games": "tabletop-games",
    "mahjong": "tabletop-games",
    "hiking": "outdoor-adventure",
    "running": "fitness-wellness",
    "karaoke": "music-performance",
}
# Kinds in the pilot categories (Sports, Tabletop Games) are most of the demo.
WEIGHTS = {
    "badminton": 9,
    "futsal": 8,
    "board-games": 7,
    "mahjong": 3,
    "basketball": 2,
    "volleyball": 1,
    "pickleball": 2,
    "table-tennis": 1,
    "football": 1,
    "hiking": 2,
    "running": 2,
    "karaoke": 1,
}


_WEEKDAY_WORDS = ("weeknight", "midweek", "after work", "after-work")
_DAY_WORDS = {"saturday": 5, "sunday": 6}


def _fits(title: str, day: date, hour: float) -> bool:
    """Keep "after work" titles on weekday evenings, "morning" ones before noon, and so on."""
    lower = title.lower()
    weekday = day.weekday()
    if any(word in lower for word in _WEEKDAY_WORDS) and (weekday >= 5 or hour < 17):
        return False
    if "weekend" in lower and weekday < 5:
        return False
    if any(word in lower for word in ("morning", "sunrise")) and hour >= 12:
        return False
    if any(word in lower for word in ("evening", "night")) and hour < 17:
        return False
    if "afternoon" in lower and not 12 <= hour < 18:
        return False
    return all(weekday == number for word, number in _DAY_WORDS.items() if word in lower)


def check_target(database_url: str, confirmed: bool) -> None:
    """Refuse anything that is not a local or compose database, or an unconfirmed run."""
    host = make_url(database_url).host or ""
    if host not in LOCAL_HOSTS:
        raise SystemExit(f"Refusing to seed demo data into a database on {host!r}.")
    if not confirmed:
        raise SystemExit("Pass --i-am-on-dev to write demo data into the local database.")


def demo_user_id(username: str) -> UUID:
    return uuid5(_NAMESPACE, f"user:{username}")


def demo_venue_id(name: str) -> UUID:
    return uuid5(_NAMESPACE, f"venue:{name}")


def _username(name: str) -> str:
    return name.lower().replace(" ", "_")[:20]


def reset(session: Session) -> int:
    """Delete demo activities, their RSVPs and side rows, demo venues and demo users."""
    users = list(session.scalars(select(User.id).where(User.email.like(f"%@{DEMO_DOMAIN}"))))
    activities = list(session.scalars(select(Activity.id).where(Activity.organiser_id.in_(users))))
    rsvps = list(session.scalars(select(Rsvp.id).where(Rsvp.activity_id.in_(activities))))
    for statement, ids in (
        ("DELETE FROM attendance_events WHERE rsvp_id = ANY(:ids)", rsvps),
        ("DELETE FROM attendance_labels WHERE rsvp_id = ANY(:ids)", rsvps),
        ("DELETE FROM rsvp_status_history WHERE rsvp_id = ANY(:ids)", rsvps),
        ("DELETE FROM notifications WHERE activity_id = ANY(:ids)", activities),
        ("DELETE FROM scheduled_tasks WHERE activity_id = ANY(:ids)", activities),
        ("DELETE FROM outbox_events WHERE aggregate_id = ANY(:ids)", activities),
        ("DELETE FROM rsvps WHERE activity_id = ANY(:ids)", activities),
        ("DELETE FROM activities WHERE id = ANY(:ids)", activities),
        (
            "DELETE FROM venues v WHERE v.id = ANY(:ids) "
            "AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.venue_id = v.id)",
            [demo_venue_id(name) for name, *_ in VENUES],
        ),
        # A demo venue kept because another activity still uses it must not block the users.
        ("UPDATE venues SET created_by = NULL WHERE created_by = ANY(:ids)", users),
        ("DELETE FROM user_interests WHERE user_id = ANY(:ids)", users),
        ("DELETE FROM users WHERE id = ANY(:ids)", users),
    ):
        session.execute(text(statement), {"ids": ids})
    return len(activities)


@dataclass
class Summary:
    users: int = 0
    venues: int = 0
    activities: int = 0
    rsvps: int = 0
    joined: int = 0


class _Calendar:
    """Confirmed and offered RSVPs may not overlap for one user (ex_rsvps_user_time_range)."""

    def __init__(self) -> None:
        self.busy: dict[UUID, list[tuple[datetime, datetime]]] = {}

    def free(self, user_id: UUID, start: datetime, end: datetime) -> bool:
        return all(end <= s or start >= e for s, e in self.busy.get(user_id, []))

    def book(self, user_id: UUID, start: datetime, end: datetime) -> None:
        self.busy.setdefault(user_id, []).append((start, end))


def seed(session: Session, *, today: date, rng: Random, join_as: str | None = None) -> Summary:
    """Insert the demo rows (call `reset` first). Dates start tomorrow, Malaysia time."""
    summary = Summary()
    point = func.geometry(Region.centroid)
    areas = {
        code: (area_id, lat, lng)
        for code, area_id, lat, lng in session.execute(
            select(
                Region.code,
                Region.id,
                func.ST_Y(point, type_=Float),
                func.ST_X(point, type_=Float),
            ).where(Region.code.in_(AREAS))
        ).tuples()
    }
    categories: dict[str, UUID] = {
        code: category_id
        for code, category_id in session.execute(
            text("SELECT code, id FROM categories WHERE is_active")
        ).tuples()
    }
    password = PasswordHash.recommended().hash(token_urlsafe(32))
    verified = datetime.now(UTC)

    def add_user(username: str, name: str, area: str) -> UUID:
        user_id = demo_user_id(username)
        session.add(
            User(
                id=user_id,
                email=f"{username}@{DEMO_DOMAIN}",
                password_hash=password,
                display_name=name,
                email_verified_at=verified,
                username=username,
                home_area_id=areas[area][0],
            )
        )
        session.flush()
        summary.users += 1
        return user_id

    # One user type (ADR 0026): a host is only the creator of an activity.
    hosts = {area: add_user(u, n, area) for u, n, area in HOSTS}
    players = [
        add_user(_username(name), name, AREAS[i % len(AREAS)]) for i, name in enumerate(PLAYERS)
    ]

    venues: list[tuple[UUID, str, tuple[str, ...]]] = []
    for name, address, area, kinds in VENUES:
        _, lat, lng = areas[area]
        venue_id = demo_venue_id(name)
        jitter = rng.uniform(-0.004, 0.004), rng.uniform(-0.004, 0.004)
        session.add(
            Venue(
                id=venue_id,
                name=name,
                address=address,
                area_id=areas[area][0],
                location=f"SRID=4326;POINT({lng + jitter[1]:.5f} {lat + jitter[0]:.5f})",
            )
        )
        venues.append((venue_id, area, kinds))
        summary.venues += 1
    session.flush()

    calendar = _Calendar()
    codes = list(WEIGHTS)
    weights = [WEIGHTS[code] for code in codes]
    created: list[Activity] = []
    for day in range(1, 22):
        when = today + timedelta(days=day)
        weekend = when.weekday() >= 5
        for _ in range(rng.choice((3, 4) if weekend else (2, 3))):
            code = rng.choices(codes, weights)[0]
            plan = PLANS[code]
            hours = plan.weekend_hours if weekend else plan.hours
            places = [v for v in venues if code in v[2]]
            if not hours or not places or CATEGORY_OF[code] not in categories:
                continue
            hour = rng.choice(hours)
            titles = [title for title in plan.titles if _fits(title, when, hour)]
            if not titles:
                continue
            venue_id, area, _ = rng.choice(places)
            start = datetime.combine(
                when,
                time(int(hour), int(round((hour % 1) * 60))),
                MYT,
            ).astimezone(UTC)
            end = start + timedelta(hours=plan.length)
            size = rng.choice(plan.sizes)
            activity = Activity(
                id=uuid4(),
                organiser_id=hosts[area],
                category_id=categories[CATEGORY_OF[code]],
                venue_id=venue_id,
                title=rng.choice(titles),
                description="",
                time_range=Range(start, end),
                min_players=max(2, math.ceil(size * 0.6)),
                max_players=size,
                waitlist_capacity=4,
                fee_minor_units=rng.choice(plan.fees),
                skill_min=plan.skill[0],
                skill_max=plan.skill[1],
                status="published",
            )
            session.add(activity)
            created.append(activity)
    session.flush()
    summary.activities = len(created)
    # Venue creator, by the 0018 rule: the host of the earliest-created activity that uses it.
    # Every demo activity at a venue has the same host (its area's), and unused venues keep none.
    for activity in created:
        venue = session.get(Venue, activity.venue_id)
        if venue is not None:
            venue.created_by = activity.organiser_id
    session.flush()

    for activity in created:
        start, end = activity.starts_at, activity.ends_at
        full = rng.random() < 0.15
        seats = (
            activity.max_players
            if full
            else rng.randint(max(1, activity.max_players // 5), activity.max_players)
        )
        waiting = rng.randint(1, 3) if full else 0
        pool = players[:]
        rng.shuffle(pool)
        for user_id in pool:
            if seats == 0 and waiting == 0:
                break
            if seats > 0 and calendar.free(user_id, start, end):
                status, seats = "confirmed", seats - 1
                calendar.book(user_id, start, end)
            elif seats == 0 and waiting > 0:
                status, waiting = "waitlisted", waiting - 1
            else:
                continue
            session.add(
                Rsvp(
                    id=uuid4(),
                    activity_id=activity.id,
                    user_id=user_id,
                    status=status,
                    time_range=activity.time_range,
                    confirmed_at=verified if status == "confirmed" else None,
                )
            )
            summary.rsvps += 1
    session.flush()

    if join_as is not None:
        summary.joined = _join(session, join_as, created)
    return summary


def _join(session: Session, username: str, activities: Sequence[Activity]) -> int:
    """Book an existing account into the two soonest demo activities with a free seat."""
    user_id = session.scalar(select(User.id).where(User.username == username.lower()))
    if user_id is None:
        raise SystemExit(f"No account has the username {username!r}.")
    joined = 0
    for activity in sorted(activities, key=lambda a: a.starts_at):
        taken = session.scalar(
            select(func.count())
            .select_from(Rsvp)
            .where(Rsvp.activity_id == activity.id, Rsvp.status.in_(SEATED))
        )
        clash = session.scalar(
            select(func.count())
            .select_from(Rsvp)
            .where(
                Rsvp.user_id == user_id,
                Rsvp.status.in_(SEATED),
                Rsvp.time_range.overlaps(activity.time_range),
            )
        )
        if (taken or 0) >= activity.max_players or clash:
            continue
        session.add(
            Rsvp(
                id=uuid4(),
                activity_id=activity.id,
                user_id=user_id,
                status="confirmed",
                time_range=activity.time_range,
                confirmed_at=datetime.now(UTC),
            )
        )
        session.flush()
        joined += 1
        if joined == 2:
            break
    return joined


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--i-am-on-dev", action="store_true", help="confirm a local database")
    parser.add_argument("--reset", action="store_true", help="only remove the demo rows")
    parser.add_argument("--seed", type=int, default=2026, help="random seed (default 2026)")
    parser.add_argument("--join-as", metavar="USERNAME", help="book this account into 2 activities")
    args = parser.parse_args(argv)

    url = get_settings().database_url
    check_target(url, args.i_am_on_dev)
    engine = create_engine(url)
    with Session(engine) as session, session.begin():
        removed = reset(session)
        if args.reset:
            print(f"Removed {removed} demo activities and the demo users and venues.")
            return
        summary = seed(
            session,
            today=datetime.now(MYT).date(),
            rng=Random(args.seed),
            join_as=args.join_as,
        )
    print(
        f"Demo data on {make_url(url).host}: {summary.users} users, {summary.venues} venues, "
        f"{summary.activities} activities, {summary.rsvps} RSVPs"
        + (f", {summary.joined} bookings for {args.join_as}" if args.join_as else "")
        + f" (replaced {removed} activities)."
    )


if __name__ == "__main__":
    main(sys.argv[1:])
