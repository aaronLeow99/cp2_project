import asyncio
import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import repository, service
from gatherx.modules.rsvp.models import Rsvp, RsvpRequestReceipt, RsvpStatusHistory
from gatherx.modules.users.models import User, UserRole

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


@dataclass(frozen=True)
class Activities:
    ids: tuple[UUID, UUID]
    users: tuple[UUID, ...]
    secret: str

    def headers(self, actor: int, key: str) -> dict[str, str]:
        token = issue_access_token(self.users[actor], self.secret, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}", "Idempotency-Key": key}

    def join(self, actor: int, key: str, activity: int = 0) -> httpx.Request:
        return httpx.Request(
            "POST",
            f"http://test/api/v1/activities/{self.ids[activity]}/rsvps",
            headers=self.headers(actor, key),
            json={"version": 1},
        )


def _seed(monkeypatch: pytest.MonkeyPatch, max_players: int) -> Iterator[Activities]:
    ids = (uuid4(), uuid4())
    venue = uuid4()
    users = tuple(uuid4() for _ in range(100))
    secret = token_urlsafe(48)
    starts = datetime.now(UTC) + timedelta(days=1)
    with Session(get_engine()) as session, session.begin():
        category = session.scalar(select(Category.id).where(Category.code == "futsal"))
        assert category is not None
        session.add(
            Venue(
                id=venue,
                name="Race venue",
                address="Test",
                area_id=session.scalars(
                    select(Region.id).where(Region.code == "my-kl-city-centre")
                ).one(),
                location="SRID=4326;POINT(0 0)",
            )
        )
        session.add_all(
            [
                User(
                    id=id_,
                    email=f"{id_.hex}@example.com",
                    password_hash="fixture",
                    display_name="Race participant",
                    email_verified_at=datetime.now(UTC),  # as backfilled by migration 0012
                )
                for id_ in users
            ]
        )
        session.flush()
        session.add_all([UserRole(user_id=id_, role="participant") for id_ in users])
        session.add_all(
            [
                Activity(
                    id=id_,
                    organiser_id=users[0],
                    category_id=category,
                    venue_id=venue,
                    title="Race activity",
                    description="",
                    status="published",
                    time_range=Range(starts, starts + timedelta(hours=1)),
                    min_players=1,
                    max_players=max_players,
                    waitlist_capacity=0,
                    fee_minor_units=0,
                    skill_min=1,
                    skill_max=5,
                )
                for id_ in ids
            ]
        )
    monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
    try:
        yield Activities(ids, users, secret)
    finally:
        with Session(get_engine()) as session, session.begin():
            booking_ids = select(Rsvp.id).where(Rsvp.activity_id.in_(ids))
            for id_ in ids:
                session.execute(
                    text("DELETE FROM scheduled_tasks WHERE activity_id = :id"),
                    {"id": id_},
                )
                session.execute(
                    text("DELETE FROM outbox_events WHERE payload->>'activity_id' = :id"),
                    {"id": str(id_)},
                )
            session.execute(
                delete(RsvpStatusHistory).where(RsvpStatusHistory.rsvp_id.in_(booking_ids))
            )
            session.execute(delete(RsvpRequestReceipt).where(RsvpRequestReceipt.user_id.in_(users)))
            session.execute(delete(Rsvp).where(Rsvp.activity_id.in_(ids)))
            session.execute(delete(Activity).where(Activity.id.in_(ids)))
            session.execute(delete(Venue).where(Venue.id == venue))
            session.execute(delete(User).where(User.id.in_(users)))


@pytest.fixture
def activities(monkeypatch: pytest.MonkeyPatch) -> Iterator[Activities]:
    """Two overlapping activities with one seat each, and 100 verified participants."""
    yield from _seed(monkeypatch, max_players=1)


@pytest.fixture
def roomy_activities(monkeypatch: pytest.MonkeyPatch) -> Iterator[Activities]:
    """The same with a seat for everyone, so only the time overlap can refuse a join."""
    yield from _seed(monkeypatch, max_players=100)


async def _race(*requests: httpx.Request) -> list[httpx.Response]:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app)) as client:
        return await asyncio.wait_for(asyncio.gather(*(client.send(req) for req in requests)), 45)


def test_inv01_no_overbooking_with_100_last_seat_requests(
    activities: Activities,
) -> None:
    results = asyncio.run(_race(*(activities.join(i, f"join-{i}") for i in range(100))))
    assert sum(row.status_code == 201 for row in results) == 1
    assert [row.json()["error"]["code"] for row in results if row.status_code == 409] == [
        "ACTIVITY_FULL"
    ] * 99
    with Session(get_engine()) as session:
        rows = session.scalars(
            select(Rsvp.status).where(Rsvp.activity_id == activities.ids[0])
        ).all()
        assert rows == ["confirmed"]


def test_inv02_parallel_duplicate_join_replays_one_rsvp(activities: Activities) -> None:
    first, replay = asyncio.run(_race(activities.join(1, "same"), activities.join(1, "same")))
    assert first.status_code == replay.status_code == 201
    assert first.json() == replay.json()
    with Session(get_engine()) as session:
        rsvp = session.scalars(select(Rsvp).where(Rsvp.activity_id == activities.ids[0])).one()
        history = session.scalars(
            select(RsvpStatusHistory).where(
                RsvpStatusHistory.rsvp_id == rsvp.id,
            )
        ).one()
        assert (history.from_status, history.to_status) == (None, "confirmed")


def test_inv03_parallel_overlapping_activity_has_one_winner(
    activities: Activities,
) -> None:
    results = asyncio.run(_race(activities.join(1, "one"), activities.join(1, "other", activity=1)))
    assert sorted(row.status_code for row in results) == [201, 409]
    conflict = next(row for row in results if row.status_code == 409)
    assert conflict.json()["error"]["code"] == "RSVP_TIME_CONFLICT"


def test_inv03_many_users_racing_overlapping_joins_each_get_one_winner(
    roomy_activities: Activities,
) -> None:
    """The deadlock window is microseconds wide, so one pair rarely hits it: race 40 pairs."""
    users = range(1, 41)
    results = asyncio.run(
        _race(
            *(
                roomy_activities.join(user, f"{side}-{user}", activity=side)
                for user in users
                for side in (0, 1)
            )
        )
    )
    for user, pair in zip(users, zip(results[::2], results[1::2], strict=True), strict=True):
        assert sorted(row.status_code for row in pair) == [201, 409], f"user {user}"
        conflict = next(row for row in pair if row.status_code == 409)
        assert conflict.json()["error"]["code"] == "RSVP_TIME_CONFLICT"
    with Session(get_engine()) as session:
        seated = session.scalars(
            select(Rsvp.user_id).where(
                Rsvp.activity_id.in_(roomy_activities.ids), Rsvp.status == "confirmed"
            )
        ).all()
        assert sorted(seated) == sorted(roomy_activities.users[user] for user in users)


async def _held_back(
    request: httpx.Request, release: Callable[[], None]
) -> tuple[bool, httpx.Response]:
    """Sends `request`; says whether it was still waiting after a second; then releases it."""
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app)) as client:
        task = asyncio.create_task(client.send(request))
        done, _ = await asyncio.wait({task}, timeout=1)
        release()
        return not done, await asyncio.wait_for(task, 10)


def test_inv03_a_users_join_queues_behind_that_users_join_lock(activities: Activities) -> None:
    """The mechanism itself, with no timing luck: the lock is per user, and joins wait for it."""
    holder = Session(get_engine())
    holder.begin()
    repository.lock_user_joins(holder, activities.users[1])
    try:
        # Another user is not held back, so the key is not shared between users.
        (other,) = asyncio.run(_race(activities.join(2, "other-user", activity=1)))
        waiting, joined = asyncio.run(
            _held_back(activities.join(1, "held", activity=0), holder.commit)
        )
    finally:
        holder.close()
    assert other.status_code == 201
    assert waiting, "the join did not wait for the user's join lock"
    assert joined.status_code == 201


def test_inv04_racing_cancel_requests_write_history_once(
    activities: Activities,
) -> None:
    (joined,) = asyncio.run(_race(activities.join(1, "join")))
    id_ = UUID(joined.json()["id"])
    path = f"http://test/api/v1/rsvps/{id_}/cancel"
    results = asyncio.run(
        _race(
            *(
                httpx.Request(
                    "POST",
                    path,
                    headers=activities.headers(1, "cancel"),
                    json={"version": 1},
                )
                for _ in range(2)
            )
        )
    )
    assert [result.status_code for result in results] == [200, 200]
    with Session(get_engine()) as session:
        statuses = session.scalars(
            select(RsvpStatusHistory.to_status).where(
                RsvpStatusHistory.rsvp_id == id_,
            )
        ).all()
        assert sorted(statuses) == ["cancelled", "confirmed"]


def test_inv05_accept_racing_expiry_cannot_accept_an_expired_offer(
    activities: Activities,
) -> None:
    (joined,) = asyncio.run(_race(activities.join(1, "join")))
    id_ = UUID(joined.json()["id"])
    with Session(get_engine()) as session, session.begin():
        row = session.get_one(Rsvp, id_)
        row.status = "offered"
        row.offer_expires_at = datetime.now(UTC) - timedelta(seconds=1)

    def expire() -> None:
        with Session(get_engine()) as session:
            service.expire(session, activities.ids[0], id_, 1, "race-expiry")

    async def run() -> httpx.Response:
        request = httpx.Request(
            "POST",
            f"http://test/api/v1/rsvps/{id_}/accept",
            json={"version": 1},
            headers=activities.headers(1, "late"),
        )
        results, _ = await asyncio.gather(_race(request), asyncio.to_thread(expire))
        return results[0]

    result = asyncio.run(run())
    assert result.status_code == 409 and result.json()["error"]["code"] == "OFFER_EXPIRED"
    with Session(get_engine()) as session:
        assert session.get_one(Rsvp, id_).status == "expired"
