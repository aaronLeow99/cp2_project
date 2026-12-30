import asyncio
import os
import socket
import subprocess
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager, redirect_stderr, redirect_stdout
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, tzinfo
from hashlib import sha256
from http.cookies import SimpleCookie
from multiprocessing import get_context
from pathlib import Path
from secrets import token_urlsafe
from threading import Event, local
from time import monotonic, sleep
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient
from psycopg.errors import DeadlockDetected
from redis import Redis
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from structlog.testing import capture_logs
from websockets.exceptions import ConnectionClosedError, InvalidStatus
from websockets.sync.client import ClientConnection
from websockets.sync.client import connect as ws_connect
from websockets.sync.connection import Connection as WebSocketConnection
from websockets.typing import Origin

from gatherx.core.database import get_engine
from gatherx.core.errors import ApiError
from gatherx.core.redis_client import get_redis
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.core.web_session import CSRF_COOKIE, CSRF_HEADER, set_session
from gatherx.integrations import task_queue
from gatherx.integrations.realtime import signal_membership
from gatherx.main import app
from gatherx.modules.activities import repository as activities_repository
from gatherx.modules.activities import service as activities_service
from gatherx.modules.activities.models import (
    Activity,
    ActivityInvite,
    ActivityInviteRedemption,
    Category,
    Venue,
)
from gatherx.modules.activities.schemas import (
    ActivityPatch,
    ActivityStatus,
    ActivityView,
    CancelRequest,
)
from gatherx.modules.auth.models import RefreshToken
from gatherx.modules.chat import limits as chat_limits
from gatherx.modules.chat import repository as chat_repository
from gatherx.modules.chat import service as chat_service
from gatherx.modules.chat.models import ChatMessage, ChatUserState
from gatherx.modules.checkin import service as checkin_service
from gatherx.modules.checkin.models import AttendanceLabel
from gatherx.modules.checkin.schemas import MarkRemainingPresent
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import repository, service
from gatherx.modules.rsvp.models import Rsvp, RsvpRequestReceipt, RsvpStatusHistory
from gatherx.modules.users.models import User
from gatherx.outbox import service as outbox_service
from gatherx.outbox.repository import Queue, enqueue_activity_update, enqueue_chat_notice
from gatherx.outbox.service import enqueue as real_enqueue
from gatherx.realtime import tickets
from gatherx.worker import dispatch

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

    def join(
        self, actor: int, key: str, activity: int = 0, level: str | None = None
    ) -> httpx.Request:
        body: dict[str, object] = {"version": 1}
        if level is not None:
            body["level"] = level
        return httpx.Request(
            "POST",
            f"http://test/api/v1/activities/{self.ids[activity]}/rsvps",
            headers=self.headers(actor, key),
            json=body,
        )


def _seed(
    monkeypatch: pytest.MonkeyPatch,
    max_players: int,
    waitlist_capacity: int = 0,
    category_code: str = "social-meetups",
) -> Iterator[Activities]:
    ids = (uuid4(), uuid4())
    venue = uuid4()
    users = tuple(uuid4() for _ in range(100))
    secret = token_urlsafe(48)
    starts = datetime.now(UTC) + timedelta(days=1)
    with Session(get_engine()) as session, session.begin():
        # Seats, not levels, by default: a category that asks for no level (ADR 0026).
        category = session.scalar(select(Category.id).where(Category.code == category_code))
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
                    waitlist_capacity=waitlist_capacity,
                    fee_minor_units=0,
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
            # A cancellation labels withdrawn bookings (not_applicable, INV-11).
            for table in ("attendance_events", "attendance_labels"):
                session.execute(
                    text(f"DELETE FROM {table} WHERE rsvp_id = ANY(:ids)"),
                    {"ids": list(session.scalars(booking_ids))},
                )
            # Notification rows and the outbox events that deliver them (keyed by row, T-W5.02).
            notices = select(Notification.id).where(Notification.activity_id.in_(ids))
            session.execute(
                text(
                    "DELETE FROM outbox_events WHERE aggregate_type = 'notification'"
                    " AND aggregate_id = ANY(:ids)"
                ),
                {"ids": list(session.scalars(notices))},
            )
            session.execute(delete(Notification).where(Notification.activity_id.in_(ids)))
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


@pytest.fixture
def queued_activities(monkeypatch: pytest.MonkeyPatch) -> Iterator[Activities]:
    """Two seats and three waitlist places, for promotion order (T-W3.02)."""
    yield from _seed(monkeypatch, max_players=2, waitlist_capacity=3)


@pytest.fixture
def level_activities(monkeypatch: pytest.MonkeyPatch) -> Iterator[Activities]:
    """Two seats and three waitlist places in Sports, which asks for a level (ADR 0026)."""
    yield from _seed(monkeypatch, max_players=2, waitlist_capacity=3, category_code="sports")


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


def _set_waitlist_capacity(activities: Activities) -> None:
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, activities.ids[0]).waitlist_capacity = 2


def test_inv03_promotion_queues_behind_overlapping_join(
    activities: Activities, monkeypatch: pytest.MonkeyPatch
) -> None:
    _set_waitlist_capacity(activities)
    first, second = activities.ids
    _, waiting, occupant, *_ = activities.users
    with Session(get_engine()) as session:
        occupied = service.join(session, first, occupant, 1, "occupy", "occupy")
        queued = service.join(session, first, waiting, 1, "queue", "queue")
        assert queued.status == "waitlisted"

    join_locked, promotion_waiting, release = Event(), Event(), Event()
    thread = local()
    lock_user = repository.lock_user_joins

    def lock(session: Session, user_id: UUID) -> None:
        if user_id == waiting and not getattr(thread, "joining", False):
            promotion_waiting.set()
        lock_user(session, user_id)
        if user_id == waiting and getattr(thread, "joining", False):
            join_locked.set()
            assert release.wait(timeout=10)

    def join() -> str:
        thread.joining = True
        with Session(get_engine()) as session:
            return service.join(session, second, waiting, 1, "elsewhere", "elsewhere").status

    def leave() -> str:
        with Session(get_engine()) as session:
            return service.cancel(session, occupied.id, occupant, occupied.version, "leave").status

    monkeypatch.setattr(repository, "lock_user_joins", lock)
    with ThreadPoolExecutor(max_workers=2) as pool:
        joining = pool.submit(join)
        try:
            assert join_locked.wait(timeout=10)
            leaving = pool.submit(leave)
            assert promotion_waiting.wait(timeout=10)
            assert not leaving.done()
        finally:
            release.set()
        assert joining.result(timeout=10) == "confirmed"
        assert leaving.result(timeout=10) == "cancelled"
    with Session(get_engine()) as session:
        assert session.get_one(Rsvp, queued.id).status == "waitlisted"


def test_inv03_l1_acquires_the_activity_then_ascending_user_keys(
    activities: Activities, monkeypatch: pytest.MonkeyPatch
) -> None:
    _set_waitlist_capacity(activities)
    first = activities.ids[0]
    host, holder, *users = activities.users
    # Reverse the queue order so the test distinguishes it from advisory-key order.
    waiting = sorted(users[:2], key=repository.join_lock_key, reverse=True)
    locks: list[tuple[str, int]] = []
    activity_lock = activities_repository.lock_activity
    owned_lock = activities_repository.lock_owned_activity
    user_lock = repository.lock_user_joins

    def lock_activity(session: Session, activity_id: UUID) -> Activity | None:
        locks.append(("activity", activity_id.int))
        return activity_lock(session, activity_id)

    def lock_owned(session: Session, activity_id: UUID, owner_id: UUID) -> Activity | None:
        locks.append(("activity", activity_id.int))
        return owned_lock(session, activity_id, owner_id)

    def lock_user(session: Session, user_id: UUID) -> None:
        locks.append(("user", repository.join_lock_key(user_id)))
        user_lock(session, user_id)

    def assert_order(*expected: UUID) -> None:
        assert locks == [
            ("activity", first.int),
            *(("user", key) for key in sorted(map(repository.join_lock_key, expected))),
        ]
        locks.clear()

    monkeypatch.setattr(activities_repository, "lock_activity", lock_activity)
    monkeypatch.setattr(activities_repository, "lock_owned_activity", lock_owned)
    monkeypatch.setattr(repository, "lock_user_joins", lock_user)
    with Session(get_engine()) as session:
        seat = service.join(session, first, holder, 1, "holder", "lock-order")
        assert_order(holder)
        queued = []
        for i, waiter in enumerate(waiting):
            queued.append(service.join(session, first, waiter, 1, f"wait-{i}", "lock-order"))
            assert_order(waiter)
        service.cancel(session, seat.id, holder, seat.version, "lock-order")
        assert_order(*waiting)
        with session.begin():
            offered = session.get_one(Rsvp, queued[0].id)
            offered.offer_expires_at = datetime.now(UTC) - timedelta(seconds=1)
        service.expire(session, first, queued[0].id, queued[0].version + 1, "lock-order")
        assert_order(waiting[1])
        service.accept(
            session, queued[1].id, waiting[1], queued[1].version + 1, "accept", "lock-order"
        )
        assert_order(waiting[1])
        replacement = service.join(session, first, users[2], 1, "another", "lock-order")
        assert replacement.status == "waitlisted"
        assert_order(users[2])

        increased = activities_service.update_activity(
            session,
            host,
            first,
            ActivityPatch(version=1, max_players=2),
            app.state.activity_rsvp_hooks,
            "lock-order",
        )
        assert_order(users[2])
        moved = increased.starts_at + timedelta(days=1)
        activities_service.update_activity(
            session,
            host,
            first,
            ActivityPatch(
                version=increased.version, starts_at=moved, ends_at=moved + timedelta(hours=1)
            ),
            app.state.activity_rsvp_hooks,
            "lock-order",
        )
        assert_order(waiting[1], users[2])


@pytest.mark.parametrize("failures", [1, 2])
def test_inv03_deadlock_retry_rolls_back_receipt(
    activities: Activities, monkeypatch: pytest.MonkeyPatch, failures: int
) -> None:
    real_claim = repository.claim_receipt
    attempt_count = 0

    def claim(
        session: Session, actor: UUID, operation: str, key: str, target: UUID, version: int
    ) -> RsvpRequestReceipt:
        nonlocal attempt_count
        receipt = real_claim(session, actor, operation, key, target, version)
        attempt_count += 1
        if attempt_count <= failures:
            raise OperationalError(None, None, DeadlockDetected())
        return receipt

    monkeypatch.setattr(repository, "claim_receipt", claim)
    request = activities.join(1, "retry")
    request.headers["X-Request-ID"] = "rsvp-deadlock-test"
    with capture_logs() as logs, TestClient(app, raise_server_exceptions=False) as client:
        response = client.send(request)
    assert response.status_code == (201 if failures == 1 else 500)
    assert attempt_count == 2
    retries = [entry for entry in logs if entry["event"] == "deadlock_retry"]
    assert [entry["request_id"] for entry in retries] == ["rsvp-deadlock-test"]
    with Session(get_engine()) as session:
        receipts = list(
            session.scalars(
                select(RsvpRequestReceipt).where(RsvpRequestReceipt.user_id == activities.users[1])
            )
        )
    assert len(receipts) == (1 if failures == 1 else 0)


def test_inv11_attendance_listing_can_read_an_activity_with_a_held_lock(
    activities: Activities,
) -> None:
    _set_waitlist_capacity(activities)
    activity_id = activities.ids[0]

    def read() -> UUID:
        with Session(get_engine()) as session:
            checkin_service.read_attendance(session, activity_id, activities.users[0], None, 10)
            return activity_id

    with Session(get_engine()) as locked, ThreadPoolExecutor(max_workers=1) as pool:
        with locked.begin():
            assert activities_repository.lock_activity(locked, activity_id) is not None
            assert pool.submit(read).result(timeout=5) == activity_id


def _cancel(activities: Activities, actor: int, rsvp_id: str, version: int) -> httpx.Request:
    return httpx.Request(
        "POST",
        f"http://test/api/v1/rsvps/{rsvp_id}/cancel",
        headers=activities.headers(actor, f"cancel-{actor}"),
        json={"version": version},
    )


# Level changes (PR 6): the activity row lock orders them with accept, removal and the start.


def _set_level(activities: Activities, actor: int, rsvp_id: str, level: str) -> httpx.Request:
    return httpx.Request(
        "PUT",
        f"http://test/api/v1/rsvps/{rsvp_id}/level",
        headers=activities.headers(actor, f"level-{uuid4()}"),
        json={"level": level},
    )


def _book(activities: Activities, levels: dict[int, str]) -> dict[int, dict[str, Any]]:
    booked = {}
    for actor, level in levels.items():
        (response,) = asyncio.run(_race(activities.join(actor, f"join-{actor}", level=level)))
        assert response.status_code == 201, response.text
        booked[actor] = response.json()
    return booked


def _seats(activities: Activities) -> dict[UUID, tuple[str, str | None]]:
    with Session(get_engine()) as session:
        rows = session.scalars(select(Rsvp).where(Rsvp.activity_id == activities.ids[0])).all()
        return {row.user_id: (row.status, row.level) for row in rows}


def _occupied(seats: dict[UUID, tuple[str, str | None]]) -> int:
    return sum(status in ("confirmed", "offered") for status, _ in seats.values())


def test_level_change_racing_accept_keeps_the_offer_and_one_seat(
    level_activities: Activities,
) -> None:
    activities = level_activities
    booked = _book(activities, {1: "beginner", 2: "beginner", 3: "advanced"})
    assert [booked[actor]["status"] for actor in (1, 2, 3)] == ["confirmed"] * 2 + ["waitlisted"]
    (left,) = asyncio.run(_race(_cancel(activities, 1, str(booked[1]["id"]), 1)))
    assert left.status_code == 200, left.text
    offer = str(booked[3]["id"])
    with Session(get_engine()) as session:
        version = session.get_one(Rsvp, UUID(offer)).version
    accept = httpx.Request(
        "POST",
        f"http://test/api/v1/rsvps/{offer}/accept",
        headers=activities.headers(3, "accept-offer"),
        json={"version": version},
    )
    changes = [_set_level(activities, 3, offer, "intermediate") for _ in range(5)]
    accepted, *changed = asyncio.run(_race(accept, *changes))
    # A level change never bumps the RSVP version, so it cannot make the offer stale.
    assert accepted.status_code == 200, accepted.text
    assert [row.status_code for row in changed] == [200] * 5
    seats = _seats(activities)
    assert seats[activities.users[3]] == ("confirmed", "intermediate")
    assert _occupied(seats) == 2


def test_level_change_racing_host_removal_frees_exactly_one_seat(
    level_activities: Activities,
) -> None:
    activities = level_activities
    booked = _book(activities, {1: "beginner", 2: "beginner", 3: "advanced", 4: "advanced"})
    removed = str(booked[2]["id"])
    removal = httpx.Request(
        "POST",
        f"http://test/api/v1/activities/{activities.ids[0]}/rsvps/{removed}/remove",
        headers=activities.headers(0, "host-remove"),
        json={"version": booked[2]["version"]},
    )
    changes = [_set_level(activities, 2, removed, "advanced") for _ in range(5)]
    removal_result, *changed = asyncio.run(_race(removal, *changes))
    assert removal_result.status_code == 200, removal_result.text
    for row in changed:
        # Before the removal it applies; after it the RSVP is no longer active.
        assert row.status_code in (200, 409), row.text
        if row.status_code == 409:
            assert row.json()["error"]["code"] == "RSVP_INVALID_TRANSITION"
    seats = _seats(activities)
    users = activities.users
    assert seats[users[2]][0] == "withdrawn"  # removed by the host
    assert [seats[users[actor]][0] for actor in (1, 3, 4)] == ["confirmed", "offered", "waitlisted"]
    assert _occupied(seats) == 2


def test_level_change_racing_the_start_never_moves_a_seat(level_activities: Activities) -> None:
    activities = level_activities
    booked = _book(activities, {1: "beginner", 2: "beginner", 3: "advanced"})
    with Session(get_engine()) as session, session.begin():
        starts = session.scalar(
            text("""
            UPDATE activities SET time_range = tstzrange(now() + interval '1 second',
                now() + interval '1 hour') WHERE id = :id RETURNING lower(time_range)
            """),
            {"id": activities.ids[0]},
        )
    assert starts is not None
    codes: list[int] = []
    deadline = monotonic() + 3
    turn = 0
    while monotonic() < deadline:
        turn += 1
        level = ("beginner", "intermediate", "advanced")[turn % 3]
        results = asyncio.run(
            _race(*(_set_level(activities, a, str(booked[a]["id"]), level) for a in (1, 2, 3)))
        )
        for row in results:
            assert row.status_code in (200, 409), row.text
            codes.append(row.status_code)
    assert 200 in codes and 409 in codes  # the race spanned the start
    with Session(get_engine()) as session:
        rsvps = session.scalars(select(Rsvp).where(Rsvp.activity_id == activities.ids[0])).all()
    for rsvp in rsvps:
        assert rsvp.level_at is not None and rsvp.level_at < starts  # nothing changed after it
    statuses = sorted(rsvp.status for rsvp in rsvps)
    assert statuses == ["confirmed", "confirmed", "waitlisted"]


def test_parallel_duplicate_joins_with_different_keys_book_once(activities: Activities) -> None:
    """T-W3.02: two join attempts by one user (a double tap with fresh keys) book one seat."""
    results = asyncio.run(_race(activities.join(1, "tap-1"), activities.join(1, "tap-2")))
    assert sorted(result.status_code for result in results) == [201, 409]
    refused = next(result for result in results if result.status_code == 409)
    assert refused.json()["error"]["code"] == "RSVP_INVALID_TRANSITION"
    with Session(get_engine()) as session:
        rsvp = session.scalars(select(Rsvp).where(Rsvp.activity_id == activities.ids[0])).one()
        assert (rsvp.user_id, rsvp.status) == (activities.users[1], "confirmed")
        joins = session.scalars(
            select(RsvpStatusHistory.to_status).where(RsvpStatusHistory.rsvp_id == rsvp.id)
        ).all()
        assert joins == ["confirmed"]


def test_join_racing_host_cancellation_leaves_no_active_rsvp(activities: Activities) -> None:
    """T-W3.02: whichever wins, a cancelled activity ends with no seat held."""
    cancel = httpx.Request(
        "POST",
        f"http://test/api/v1/activities/{activities.ids[0]}/cancel",
        headers=activities.headers(0, "host-cancel"),
        json={"version": 1},
    )
    joined, cancelled = asyncio.run(_race(activities.join(1, "join"), cancel))
    assert cancelled.status_code == 200, cancelled.text
    assert joined.status_code in (201, 404)
    if joined.status_code == 404:
        # Cancellation won before this account had any RSVP, so the activity is hidden.
        assert joined.json()["error"]["code"] == "ACTIVITY_NOT_FOUND"
    with Session(get_engine()) as session:
        statuses = session.scalars(
            select(Rsvp.status).where(Rsvp.activity_id == activities.ids[0])
        ).all()
        # A join that won the race is withdrawn by the cancellation (§7.2).
        assert statuses == (["withdrawn"] if joined.status_code == 201 else [])


def test_simultaneous_leaves_promote_the_waitlist_in_queue_order(
    queued_activities: Activities,
) -> None:
    """T-W3.02: two seats freed at once go to the two oldest waitlisted users, in order."""
    activities = queued_activities
    booked: dict[int, dict[str, object]] = {}
    for actor in range(1, 6):  # 1 and 2 take the seats; 3, 4, 5 queue in that order.
        (response,) = asyncio.run(_race(activities.join(actor, f"join-{actor}")))
        assert response.status_code == 201, response.text
        booked[actor] = response.json()
    assert [booked[actor]["status"] for actor in range(1, 6)] == [
        "confirmed",
        "confirmed",
        "waitlisted",
        "waitlisted",
        "waitlisted",
    ]
    results = asyncio.run(
        _race(*(_cancel(activities, actor, str(booked[actor]["id"]), 1) for actor in (1, 2)))
    )
    assert [result.status_code for result in results] == [200, 200]
    with Session(get_engine()) as session:
        rows = session.scalars(select(Rsvp).where(Rsvp.activity_id == activities.ids[0])).all()
        status = {row.user_id: row.status for row in rows}
    users = activities.users
    assert [status[users[actor]] for actor in range(1, 6)] == [
        "cancelled",
        "cancelled",
        "offered",
        "offered",
        "waitlisted",
    ]


@pytest.mark.parametrize("grant", [True, False])
def test_inv20_venue_and_address_permission_share_a_snapshot(
    activities: Activities, monkeypatch: pytest.MonkeyPatch, grant: bool
) -> None:
    activity_id = activities.ids[0]
    user_id = activities.users[1]
    next_venue = uuid4()
    with Session(get_engine()) as session, session.begin():
        current = session.get_one(Activity, activity_id)
        original = current.venue_id
        area = session.get_one(Venue, original).area_id
        session.add(
            Venue(
                id=next_venue,
                name="Changed venue",
                address="New private address",
                area_id=area,
                location="SRID=4326;POINT(102 4)",
                created_by=activities.users[0],
            )
        )

    if not grant:
        with Session(get_engine()) as session:
            service.join(session, activity_id, user_id, 1, "before-revoke", "snapshot")

    selected, committed = Event(), Event()
    read_activity = activities_repository.read_activity

    def pause(
        session: Session, id_: UUID, access: activities_repository.ActivityAccess
    ) -> activities_repository.ActivityRecord | None:
        record = read_activity(session, id_, access)
        if access.viewer_id == user_id:
            selected.set()
            assert committed.wait(10)
        return record

    def detail() -> ActivityView:
        with Session(get_engine()) as session:
            return activities_service.get_activity(
                session, user_id, str(activity_id), app.state.activity_rsvp_hooks
            )

    monkeypatch.setattr(activities_repository, "read_activity", pause)
    try:
        with ThreadPoolExecutor(1) as pool:
            before = pool.submit(detail)
            try:
                assert selected.wait(10)
                with Session(get_engine()) as session, session.begin():
                    current = session.get_one(Activity, activity_id)
                    current.venue_id = next_venue
                    seat = repository.get_by_activity_user(session, activity_id, user_id)
                    if grant:
                        now = datetime.now(UTC)
                        session.add(
                            Rsvp(
                                id=uuid4(),
                                activity_id=activity_id,
                                user_id=user_id,
                                status="confirmed",
                                version=1,
                                time_range=current.time_range,
                                confirmed_at=now,
                                queued_at=now,
                            )
                        )
                    else:
                        assert seat is not None
                        seat.status = "withdrawn"
            finally:
                committed.set()
            old = before.result(10).venue
        new = detail().venue
        assert (old.id, old.address, old.location_precision) == (
            original,
            None if grant else "Test",
            "area" if grant else "exact",
        )
        assert (new.id, new.address, new.location_precision) == (
            next_venue,
            "New private address" if grant else None,
            "exact" if grant else "area",
        )
        assert bool(old.maps_url) is not grant
        assert bool(new.maps_url) is grant
        assert ((new.latitude, new.longitude) == (4.0, 102.0)) is grant
    finally:
        with Session(get_engine()) as session, session.begin():
            session.get_one(Activity, activity_id).venue_id = original
            session.flush()
            session.execute(delete(Venue).where(Venue.id == next_venue))


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("verify", "cancel"),
        ("cancel", "verify"),
        ("verify", "finalise"),
        ("finalise", "verify"),
        ("cancel", "finalise"),
        ("finalise", "cancel"),
    ],
)
def test_attendance_operations_serialize_on_activity(
    activities: Activities, monkeypatch: pytest.MonkeyPatch, first: str, second: str
) -> None:
    activity_id = activities.ids[0]
    host, participant = activities.users[:2]
    with Session(get_engine()) as session:
        booking = service.join(session, activity_id, participant, 1, "label-race", "test")
    ended = datetime.now(UTC) - timedelta(hours=1)
    deadline = ended + timedelta(hours=24)
    with Session(get_engine()) as session, session.begin():
        activity = session.get_one(Activity, activity_id)
        activity.time_range = Range(ended - timedelta(hours=1), ended)
        session.get_one(Rsvp, booking.id).confirmed_at = ended - timedelta(hours=2)

    context = local()
    locked, waiting, release = Event(), Event(), Event()
    lock = activities_repository.lock_activity
    lock_owned = activities_repository.lock_owned_activity

    class Clock:
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> datetime:
            value = deadline if context.operation == "finalise" else ended + timedelta(minutes=5)
            return value.astimezone(tz) if tz else value.replace(tzinfo=None)

    def pause_lock(read: Callable[[], Activity | None]) -> Activity | None:
        if getattr(context, "opening", False):
            context.opening = False
            if context.operation == second:
                waiting.set()
            row = read()
            if context.operation == first:
                locked.set()
                assert release.wait(10)
            return row
        return read()

    def acquire(session: Session, id_: UUID) -> Activity | None:
        return pause_lock(lambda: lock(session, id_))

    def acquire_owned(session: Session, id_: UUID, owner: UUID) -> Activity | None:
        return pause_lock(lambda: lock_owned(session, id_, owner))

    def run(operation: str) -> str:
        context.operation, context.opening = operation, True
        with Session(get_engine()) as session:
            try:
                if operation == "verify":
                    checkin_service.verify_attendance(
                        session,
                        activity_id,
                        host,
                        MarkRemainingPresent(action="mark_remaining_present", activity_version=1),
                    )
                elif operation == "cancel":
                    activities_service.transition_activity(
                        session,
                        host,
                        activity_id,
                        1,
                        ActivityStatus.CANCELLED,
                        app.state.activity_rsvp_hooks,
                        "cancel-race",
                        cancellation=CancelRequest(
                            version=1, reason="Not held", no_activity_held=True
                        ),
                    )
                else:
                    checkin_service.finalise(
                        session, activity_id, deadline, "task", schedule_version=1
                    )
                return "ok"
            except ApiError as exc:
                assert exc.status == 409
                return exc.code

    monkeypatch.setattr(checkin_service, "datetime", Clock)
    monkeypatch.setattr(activities_service, "datetime", Clock)
    monkeypatch.setattr(activities_repository, "lock_activity", acquire)
    monkeypatch.setattr(activities_repository, "lock_owned_activity", acquire_owned)
    with ThreadPoolExecutor(2) as pool:
        winner = pool.submit(run, first)
        try:
            assert locked.wait(10)
            follower = pool.submit(run, second)
            assert waiting.wait(10)
        finally:
            release.set()
        assert winner.result(10) == "ok"
        outcome = follower.result(10)
    with Session(get_engine()) as session:
        labels = list(
            session.scalars(
                select(AttendanceLabel.label).where(AttendanceLabel.rsvp_id == booking.id)
            )
        )
        status = session.get_one(Activity, activity_id).status
        expected = {"verify": "attended", "cancel": "not_applicable", "finalise": "unknown"}[first]
        assert labels == [expected]
        if "finalise" in (first, second) and first != "cancel":
            assert status == "completed"
        elif first == "cancel":
            assert status == "cancelled"
        else:
            assert status == "published"
        assert (outcome == "ok") == (second == "finalise")


def _invite(activities: Activities, client: TestClient) -> tuple[UUID, str]:
    activity_id = activities.ids[0]
    with Session(get_engine()) as session, session.begin():
        activity = session.get(Activity, activity_id)
        assert activity is not None
        activity.visibility = "invite_only"
    created = client.post(
        f"/api/v1/activities/{activity_id}/invites",
        headers=activities.headers(0, "invite"),
        json={"max_uses": 1},
    )
    assert created.status_code == 201, created.text
    return UUID(created.json()["id"]), str(created.json()["token"])


def _invited_join(activities: Activities, actor: int, token: str) -> httpx.Request:
    return httpx.Request(
        "POST",
        f"http://test/api/v1/activities/{activities.ids[0]}/rsvps",
        headers=activities.headers(actor, "join-by-invite"),
        json={"version": 1, "invite_token": token},
    )


def _invite_uses(invite_id: UUID) -> list[UUID]:
    with Session(get_engine()) as session:
        invite = session.get(ActivityInvite, invite_id)
        assert invite is not None
        uses = list(
            session.scalars(
                select(ActivityInviteRedemption.user_id).where(
                    ActivityInviteRedemption.invite_id == invite_id
                )
            )
        )
        assert invite.use_count == len(uses)
        return uses


def test_last_invite_use_and_retry_race(roomy_activities: Activities) -> None:
    with TestClient(app) as client:
        invite_id, token = _invite(roomy_activities, client)
        first, retry, other = asyncio.run(
            _race(
                _invited_join(roomy_activities, 1, token),
                _invited_join(roomy_activities, 1, token),
                _invited_join(roomy_activities, 2, token),
            )
        )
    assert first.status_code == retry.status_code
    assert sorted((first.status_code, other.status_code)) == [201, 404]
    if first.status_code == 201:
        assert first.json() == retry.json()
    winner = 1 if first.status_code == 201 else 2
    assert _invite_uses(invite_id) == [roomy_activities.users[winner]]


def test_revoke_and_join_race(roomy_activities: Activities) -> None:
    with TestClient(app) as client:
        invite_id, token = _invite(roomy_activities, client)
        revoke = httpx.Request(
            "DELETE",
            f"http://test/api/v1/activities/{roomy_activities.ids[0]}/invites/{invite_id}",
            headers=roomy_activities.headers(0, "revoke"),
        )
        joined, revoked = asyncio.run(_race(_invited_join(roomy_activities, 1, token), revoke))
        assert revoked.status_code == 204
        (after,) = asyncio.run(_race(_invited_join(roomy_activities, 2, token)))
    assert after.status_code == 404
    assert joined.status_code in (201, 404)
    assert _invite_uses(invite_id) == (
        [roomy_activities.users[1]] if joined.status_code == 201 else []
    )


def test_failed_join_does_not_consume_invite(activities: Activities) -> None:
    (first,) = asyncio.run(_race(activities.join(1, "fill-seat")))
    assert first.status_code == 201
    with TestClient(app) as client:
        invite_id, token = _invite(activities, client)
        (failed,) = asyncio.run(_race(_invited_join(activities, 2, token)))
    assert failed.status_code == 409
    assert _invite_uses(invite_id) == []


def test_inv28_two_members_can_claim_only_one_item(roomy_activities: Activities) -> None:
    world = roomy_activities
    root = f"http://test/api/v1/activities/{world.ids[0]}/gear"
    assert [
        result.status_code
        for result in asyncio.run(
            _race(world.join(1, "first-gear-member"), world.join(2, "second-gear-member"))
        )
    ] == [201, 201]
    (added,) = asyncio.run(
        _race(
            httpx.Request(
                "POST",
                root,
                headers=world.headers(0, "add-gear"),
                json={"kind": "shared", "label": "Net"},
            )
        )
    )
    assert added.status_code == 201
    url = f"{root}/{added.json()}/claim"
    results = asyncio.run(
        _race(
            *(
                httpx.Request("PUT", url, headers=world.headers(actor, f"claim-{actor}"))
                for actor in (1, 2)
            )
        )
    )
    assert sorted(row.status_code for row in results) == [204, 409]
    assert next(row for row in results if row.status_code == 409).json()["error"]["code"] == (
        "GEAR_ALREADY_CLAIMED"
    )
    listings = asyncio.run(
        _race(
            *(
                httpx.Request("GET", root, headers=world.headers(actor, f"read-{actor}"))
                for actor in (1, 2)
            )
        )
    )
    assert sum(row.json()["items"][0]["claimed_by_me"] for row in listings) == 1


def test_shared_gear_limit_holds_for_concurrent_host_additions(
    roomy_activities: Activities,
) -> None:
    world = roomy_activities
    root = f"http://test/api/v1/activities/{world.ids[0]}/gear"
    first = asyncio.run(
        _race(
            *(
                httpx.Request(
                    "POST",
                    root,
                    headers=world.headers(0, f"gear-{i}"),
                    json={"kind": "shared", "label": f"Shared {i}"},
                )
                for i in range(19)
            )
        )
    )
    assert all(row.status_code == 201 for row in first)
    last = asyncio.run(
        _race(
            *(
                httpx.Request(
                    "POST",
                    root,
                    headers=world.headers(0, f"gear-{i}"),
                    json={"kind": "shared", "label": f"Shared {i}"},
                )
                for i in (19, 20)
            )
        )
    )
    assert sorted(row.status_code for row in last) == [201, 422]


def _create_poll_request(world: Activities, actor: int, key: str) -> httpx.Request:
    return httpx.Request(
        "POST",
        f"http://test/api/v1/activities/{world.ids[0]}/polls",
        headers=world.headers(actor, key),
        json={
            "client_message_id": str(uuid4()),
            "question": f"Poll {key}?",
            "options": ["Court A", "Court B"],
        },
    )


def test_inv27_concurrent_votes_by_one_member_leave_one_vote(roomy_activities: Activities) -> None:
    world = roomy_activities
    assert asyncio.run(_race(world.join(1, "poll-member")))[0].status_code == 201
    (created,) = asyncio.run(_race(_create_poll_request(world, 0, "vote-race")))
    assert created.status_code == 201, created.text
    poll = created.json()
    options = [option["id"] for option in poll["poll"]["options"]]
    url = f"http://test/api/v1/activities/{world.ids[0]}/polls/{poll['id']}/vote"
    results = asyncio.run(
        _race(
            *(
                httpx.Request(
                    "PUT",
                    url,
                    headers=world.headers(1, f"vote-{index}"),
                    json={"option_id": options[index % 2]},
                )
                for index in range(8)
            )
        )
    )
    assert {row.status_code for row in results} == {200}
    with Session(get_engine()) as session:
        votes = session.execute(
            text("SELECT user_id, option_id FROM chat_poll_votes WHERE message_id = :id"),
            {"id": UUID(poll["id"])},
        ).all()
        revision = session.scalar(
            text("SELECT revision FROM chat_polls WHERE message_id = :id"), {"id": UUID(poll["id"])}
        )
    assert len(votes) == 1 and votes[0].user_id == world.users[1]
    # Each change was counted once, in the order the activity lock allowed.
    assert 1 <= revision <= 8
    final = [row.json() for row in results if row.json()["revision"] == revision]
    assert final and {tuple(o["votes"] for o in row["options"]) for row in final} <= {
        (1, 0),
        (0, 1),
    }


def test_poll_limit_holds_for_concurrent_creations(roomy_activities: Activities) -> None:
    world = roomy_activities
    for index in range(4):
        (created,) = asyncio.run(_race(_create_poll_request(world, 0, f"open-{index}")))
        assert created.status_code == 201, created.text
    joined = asyncio.run(_race(world.join(1, "limit-first"), world.join(2, "limit-second")))
    assert [row.status_code for row in joined] == [201, 201]
    # Three members compete for the fifth place: one wins, the others see the limit.
    results = asyncio.run(
        _race(*(_create_poll_request(world, actor, f"last-{actor}") for actor in (0, 1, 2)))
    )
    assert sorted(row.status_code for row in results) == [201, 409, 409]
    assert {row.json()["error"]["code"] for row in results if row.status_code == 409} == {
        "POLL_LIMIT_REACHED"
    }
    results = asyncio.run(
        _race(*(_create_poll_request(world, 0, f"over-{index}") for index in range(3)))
    )
    assert {row.status_code for row in results} == {409}
    assert {row.json()["error"]["code"] for row in results} == {"POLL_LIMIT_REACHED"}
    with Session(get_engine()) as session:
        assert (
            session.scalar(
                text("SELECT count(*) FROM chat_polls WHERE activity_id = :id"),
                {"id": world.ids[0]},
            )
            == 5
        )


def test_chat_concurrent_duplicate_send_returns_one_message(activities: Activities) -> None:
    activity_id = activities.ids[0]
    path = f"http://test/api/v1/activities/{activity_id}/messages"
    body = {"client_message_id": str(uuid4()), "body": "A message from two tabs"}
    first, second = asyncio.run(
        _race(
            *(
                httpx.Request("POST", path, headers=activities.headers(0, str(i)), json=body)
                for i in range(2)
            )
        )
    )
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()
    with Session(get_engine()) as session:
        rows = session.scalars(select(ChatMessage).where(ChatMessage.activity_id == activity_id))
        assert [str(row.id) for row in rows] == [first.json()["id"]]


def test_inv19_chat_send_rechecks_access_after_leave(
    activities: Activities,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    activity_id = activities.ids[0]
    ready, finished = Event(), Event()
    original = chat_limits.reserve

    def pause(redis: Redis, user_id: UUID, room_id: UUID, key: UUID) -> None:
        original(redis, user_id, room_id, key)
        ready.set()
        assert finished.wait(10), "the leave must commit while send is between transactions"

    monkeypatch.setattr(chat_limits, "reserve", pause)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as pool:
        joined = client.send(activities.join(1, "chat-race-join"))
        assert joined.status_code == 201
        rsvp = joined.json()
        sending = pool.submit(
            client.post,
            f"/api/v1/activities/{activity_id}/messages",
            headers=activities.headers(1, "chat-race-send"),
            json={"client_message_id": str(uuid4()), "body": "Message after leaving"},
        )
        try:
            assert ready.wait(10), "send must pass its first membership check"
            left = client.post(
                f"/api/v1/rsvps/{rsvp['id']}/cancel",
                headers=activities.headers(1, "chat-race-leave"),
                json={"version": rsvp["version"]},
            )
            assert left.status_code == 200
        finally:
            finished.set()
        assert sending.result(timeout=10).status_code == 403
    with Session(get_engine()) as session:
        assert (
            session.scalar(select(ChatMessage.id).where(ChatMessage.activity_id == activity_id))
            is None
        )


def test_read_markers_for_two_members_commit_concurrently(
    roomy_activities: Activities,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    room = roomy_activities.ids[0]
    path = f"/api/v1/activities/{room}"
    first_user = roomy_activities.users[1]
    first_locked, release = Event(), Event()
    blocker_pid: int | None = None
    state = chat_repository.state

    def hold_first(session: Session, activity_id: UUID, user_id: UUID) -> ChatUserState:
        nonlocal blocker_pid
        row = state(session, activity_id, user_id)
        if user_id == first_user:
            blocker_pid = session.scalar(text("SELECT pg_backend_pid()"))
            first_locked.set()
            assert release.wait(15), "the first member must hold both locks until the assertion"
        return row

    monkeypatch.setattr(chat_repository, "state", hold_first)
    monkeypatch.setattr(chat_service, "kick_activity_events", lambda _: None)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=2) as pool:
        for index in (1, 2):
            assert (
                client.send(roomy_activities.join(index, f"read-join-{index}")).status_code == 201
            )
        host = roomy_activities.headers(0, "read-host")
        message = client.post(
            path + "/messages",
            headers=host,
            json={"client_message_id": str(uuid4()), "body": "A retained message"},
        )
        assert message.status_code == 201
        body = {"message_id": message.json()["id"]}

        def read(index: int) -> int:
            response = client.post(
                path + "/chat/read",
                headers=roomy_activities.headers(index, f"read-{index}"),
                json=body,
            )
            return int(response.status_code)

        paused = pool.submit(read, 1)
        try:
            assert first_locked.wait(10)
            parallel = pool.submit(read, 2)
            assert parallel.result(timeout=5) == 204
            assert not paused.done()
            cancelling = Event()
            writer_pid: int | None = None
            lock_owned = activities_repository.lock_owned_activity

            def capture_writer(
                session: Session, activity_id: UUID, user_id: UUID
            ) -> Activity | None:
                nonlocal writer_pid
                writer_pid = session.scalar(text("SELECT pg_backend_pid()"))
                cancelling.set()
                return lock_owned(session, activity_id, user_id)

            monkeypatch.setattr(activities_repository, "lock_owned_activity", capture_writer)
            cancellation = pool.submit(
                client.post, path + "/cancel", headers=host, json={"version": 1}
            )
            assert cancelling.wait(5), "cancellation must reach its activity lock"
            assert blocker_pid is not None and writer_pid is not None
            blocked = text("SELECT :reader = ANY(pg_blocking_pids(CAST(:writer AS integer)))")
            with get_engine().connect().execution_options(isolation_level="AUTOCOMMIT") as observer:
                deadline = monotonic() + 5
                while not observer.scalar(blocked, {"reader": blocker_pid, "writer": writer_pid}):
                    assert monotonic() < deadline, "cancellation must wait for the activity lock"
                    sleep(0.02)
        finally:
            release.set()
        assert paused.result(timeout=10) == 204
        assert cancellation.result(timeout=10).status_code == 200
        assert client.get(
            path + "/messages", headers=roomy_activities.headers(1, "history")
        ).json()["read_only"]
        assert read(2) == 204
        readonly = client.post(
            path + "/messages",
            headers=host,
            json={"client_message_id": str(uuid4()), "body": "Too late"},
        )
        assert readonly.status_code == 409
        assert readonly.json()["error"]["code"] == "CHAT_READ_ONLY"


def test_chat_outbox_and_wakeup_require_commit(
    activities: Activities,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    room = activities.ids[0]
    key = str(uuid4())
    sent: list[str] = []

    def message_count() -> tuple[int, int]:
        with Session(get_engine()) as session:
            messages = len(
                list(session.scalars(select(ChatMessage.id).where(ChatMessage.activity_id == room)))
            )
            events = session.scalar(
                text("""
                SELECT count(*) FROM outbox_events
                WHERE event_type = 'chat.message_created' AND payload->>'activity_id' = :room
            """),
                {"room": str(room)},
            )
            assert isinstance(events, int)
            return messages, events

    def fail_after_enqueue(session: Session, **event: object) -> None:
        # Write inside the transaction, then trigger rollback before the route can wake the worker.
        real_enqueue(
            session,
            event_type="chat.message_created",
            aggregate_type="chat_message",
            aggregate_id=UUID(str(event["aggregate_id"])),
            payload={"activity_id": str(room)},
            request_id="rollback",
            key="rollback:" + str(room),
        )
        raise RuntimeError("simulated failure")

    def observe_commit(request_id: str) -> None:
        assert message_count() == (1, 1)
        sent.append(request_id)

    monkeypatch.setattr(chat_service, "kick_activity_events", observe_commit)
    monkeypatch.setattr(chat_service, "enqueue", fail_after_enqueue)
    with TestClient(app, raise_server_exceptions=False) as client:
        path = f"/api/v1/activities/{room}/messages"
        headers = activities.headers(0, "dispatch") | {"X-Request-ID": "chat-outbox-proof"}
        body = {"client_message_id": key, "body": "A message to commit"}
        assert client.post(path, headers=headers, json=body).status_code == 500
        assert message_count() == (0, 0)
        assert sent == []
        monkeypatch.setattr(chat_service, "enqueue", real_enqueue)
        expected = client.post(path, headers=headers, json=body)
        assert expected.status_code == 201, expected.text
        assert client.post(path, headers=headers, json=body).json() == expected.json()
        assert message_count() == (1, 1)
        assert sent == ["chat-outbox-proof"]


def test_chat_notice_wakeup_requires_commit(
    activities: Activities, monkeypatch: pytest.MonkeyPatch
) -> None:
    room = activities.ids[0]
    woken: list[tuple[str, int, bool]] = []
    real_notice = enqueue_chat_notice
    fail = True

    def committed() -> tuple[int, bool]:
        with Session(get_engine()) as session:
            events = session.scalar(
                text("""
                SELECT count(*) FROM outbox_events
                WHERE event_type = 'chat.system_message' AND aggregate_id = :room
            """),
                {"room": room},
            )
            moved = session.scalar(
                select(
                    func.upper(Activity.time_range) > datetime.now(UTC) + timedelta(days=1, hours=2)
                ).where(Activity.id == room)
            )
            assert isinstance(events, int)
            return events, bool(moved)

    def observe(request_id: str) -> None:
        # The wake-up is sent from a different connection's point of view: the change and its
        # notice request must both be committed by now.
        events, moved = committed()
        woken.append((request_id, events, moved))

    def fail_after_enqueue(*args: Any, **kwargs: Any) -> None:
        real_notice(*args, **kwargs)
        if fail:
            raise RuntimeError("simulated failure")

    monkeypatch.setattr(activities_service, "kick_activity_events", observe)
    monkeypatch.setattr(activities_service, "enqueue_chat_notice", fail_after_enqueue)
    starts = datetime.now(UTC) + timedelta(days=1, hours=3)
    body = {
        "version": 1,
        "starts_at": starts.isoformat(),
        "ends_at": (starts + timedelta(hours=1)).isoformat(),
    }
    headers = activities.headers(0, "notice") | {"X-Request-ID": "notice-wakeup"}
    path = f"/api/v1/activities/{room}"
    with TestClient(app, raise_server_exceptions=False) as client:
        assert client.patch(path, headers=headers, json=body).status_code == 500
        assert woken == []
        assert committed() == (0, False)
        fail = False
        assert client.patch(path, headers=headers, json=body).status_code == 200
        assert woken == [("notice-wakeup", 1, True)]


def _waiting_for_a_lock(at_least: int) -> None:
    """Until at least that many sessions of this database wait for a row lock (5 s at most)."""
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    with get_engine().connect().execution_options(isolation_level="AUTOCOMMIT") as observer:
        deadline = monotonic() + 5
        while (observer.scalar(waiting) or 0) < at_least:
            assert monotonic() < deadline, "the notice must be waiting for the chat lock"
            sleep(0.02)


def _post_notice(room: UUID, key: str, code: str) -> None:
    """Post one system notice from its own connection, as the worker does."""
    with Session(get_engine()) as session:
        chat_service.compose_notice(session, key, room, code, None, f"worker-{code}")


def _room(world: Activities, client: TestClient, actor: int) -> list[dict[str, Any]]:
    path = f"/api/v1/activities/{world.ids[0]}/messages"
    items = client.get(path, headers=world.headers(actor, "timeline")).json()["items"]
    assert isinstance(items, list)
    return items


def _unread(world: Activities, client: TestClient, actor: int) -> int:
    rooms = client.get("/api/v1/chats", headers=world.headers(actor, "chats")).json()["items"]
    return int(rooms[0]["unread_count"])


def test_a_notice_waiting_for_the_chat_lock_is_written_after_the_message_holding_it(
    roomy_activities: Activities, monkeypatch: pytest.MonkeyPatch
) -> None:
    """ADR 0020 amendment (2026-12-23): a member's message holds the chat lock and reads the
    clock; a notice the worker posts meanwhile waits for that lock and reads the clock only
    then, so it comes after the message and is unread for a member who read the message."""
    world = roomy_activities
    room = world.ids[0]
    monkeypatch.setattr(chat_service, "kick_activity_events", lambda _: None)
    locked, release = Event(), Event()
    real_anchor = activities_service.chat_anchor
    held = False

    def hold(session: Session, activity_id: UUID, *, write: bool) -> datetime | None:
        nonlocal held
        anchor = real_anchor(session, activity_id, write=write)
        if write and not held:
            # The member's send: it holds the chat lock and has not read the clock yet.
            held = True
            locked.set()
            assert release.wait(10), "the notice must start while the send holds the lock"
        return anchor

    monkeypatch.setattr(activities_service, "chat_anchor", hold)
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=2) as pool:
        assert client.send(world.join(1, "notice-order-join")).status_code == 201
        sending = pool.submit(
            client.post,
            f"/api/v1/activities/{room}/messages",
            headers=world.headers(0, "notice-order-send"),
            json={"client_message_id": str(uuid4()), "body": "See you all"},
        )
        try:
            assert locked.wait(10), "the send must reach the chat lock"
            notice = pool.submit(_post_notice, room, f"order-{uuid4()}", "venue_changed")
            _waiting_for_a_lock(1)
        finally:
            release.set()
        posted = sending.result(timeout=10)
        assert posted.status_code == 201, posted.text
        notice.result(timeout=10)

        items = _room(world, client, 1)
        assert [(m["kind"], m["system_code"]) for m in items] == [
            ("text", None),
            ("system", "venue_changed"),
        ]
        assert items[1]["created_at"] > items[0]["created_at"]
        read = client.post(
            f"/api/v1/activities/{room}/chat/read",
            headers=world.headers(1, "notice-order-read"),
            json={"message_id": posted.json()["id"]},
        )
        assert read.status_code == 204
        assert _unread(world, client, 1) == 1


def test_two_workers_posting_notices_to_one_chat_write_both_in_order(
    roomy_activities: Activities, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two notices for one chat from two workers at once: both wait for the chat lock, neither
    deadlocks, both are written once with distinct times in lock order, and both are unread."""
    world = roomy_activities
    room = world.ids[0]
    monkeypatch.setattr(chat_service, "kick_activity_events", lambda _: None)
    with TestClient(app) as client:
        assert client.send(world.join(1, "two-notices-join")).status_code == 201
        with ThreadPoolExecutor(max_workers=2) as pool:
            with get_engine().connect() as holder:
                # Hold the chat lock as a member's message would, so both notices queue on it.
                holder.execute(
                    select(Activity.id).where(Activity.id == room).with_for_update()
                ).one()
                posts = [
                    pool.submit(_post_notice, room, f"two-{code}-{uuid4()}", code)
                    for code in ("time_changed", "venue_changed")
                ]
                _waiting_for_a_lock(2)
                holder.rollback()
            for post in posts:
                post.result(timeout=10)

        items = _room(world, client, 1)
        assert sorted(m["system_code"] for m in items) == ["time_changed", "venue_changed"]
        assert len({m["id"] for m in items}) == 2
        assert items[0]["created_at"] < items[1]["created_at"]
        assert _unread(world, client, 1) == 2


def test_cancellation_notice_wakes_the_dispatcher_after_commit(
    activities: Activities, monkeypatch: pytest.MonkeyPatch
) -> None:
    room = activities.ids[0]
    woken: list[tuple[str, int, bool]] = []
    fail = True

    def committed() -> tuple[int, bool]:
        with Session(get_engine()) as session:
            announced = session.scalar(
                text("""
                SELECT count(*) FROM outbox_events e
                JOIN chat_messages m ON m.id = e.aggregate_id
                WHERE e.event_type = 'chat.message_created' AND m.activity_id = :room
                  AND m.system_code = 'cancelled'
            """),
                {"room": room},
            )
            cancelled = session.scalar(
                select(Activity.status == "cancelled").where(Activity.id == room)
            )
            assert isinstance(announced, int)
            return announced, bool(cancelled)

    def observe(request_id: str) -> None:
        announced, cancelled = committed()
        woken.append((request_id, announced, cancelled))

    real_update = enqueue_activity_update

    def fail_after_notice(*args: Any, **kwargs: Any) -> None:
        real_update(*args, **kwargs)
        if fail:
            raise RuntimeError("simulated failure")

    monkeypatch.setattr(activities_service, "kick_activity_events", observe)
    monkeypatch.setattr(activities_service, "enqueue_activity_update", fail_after_notice)
    headers = activities.headers(0, "cancel-wakeup") | {"X-Request-ID": "cancel-wakeup"}
    path = f"/api/v1/activities/{room}/cancel"
    with TestClient(app, raise_server_exceptions=False) as client:
        assert client.post(path, headers=headers, json={"version": 1}).status_code == 500
        assert woken == []
        assert committed() == (0, False)
        fail = False
        assert client.post(path, headers=headers, json={"version": 1}).status_code == 200
        assert woken == [("cancel-wakeup", 1, True)]


type Wakeups = list[tuple[str, list[str]]]


@pytest.fixture
def wakeups(monkeypatch: pytest.MonkeyPatch) -> Wakeups:
    """Every wake-up of the outbox dispatcher: the request, and the statuses in the RSVP events of
    that request which another connection can read at that moment, so only committed ones."""
    seen: Wakeups = []

    def observe(request_id: str) -> None:
        with Session(get_engine()) as session:
            events = session.scalars(
                text("""
                SELECT payload->>'status' FROM outbox_events
                WHERE event_type = 'rsvp.updated' AND correlation_id = :id
            """),
                {"id": request_id},
            )
            seen.append((request_id, sorted(events)))

    for module in (service, activities_service):
        monkeypatch.setattr(module, "kick_activity_events", observe)
    return seen


def _call(
    client: TestClient,
    world: Activities,
    actor: int,
    name: str,
    path: str,
    body: dict[str, object],
    method: str = "POST",
) -> httpx.Response:
    headers = world.headers(actor, name) | {"X-Request-ID": name}
    response: httpx.Response = client.request(method, f"/api/v1{path}", headers=headers, json=body)
    return response


def test_every_rsvp_change_wakes_the_dispatcher_after_its_commit(
    activities: Activities, wakeups: Wakeups
) -> None:
    _set_waitlist_capacity(activities)
    room = activities.ids[0]
    seats = f"/activities/{room}/rsvps"
    with TestClient(app) as client:

        def call(actor: int, name: str, path: str, version: int = 1) -> dict[str, Any]:
            answer = _call(client, activities, actor, name, path, {"version": version})
            assert answer.status_code in (200, 201), answer.text
            result: dict[str, Any] = answer.json()
            return result

        first, second, third = (call(n, f"join-{n}", seats)["id"] for n in (1, 2, 3))
        assert wakeups == [
            ("join-1", ["confirmed"]),
            ("join-2", ["waitlisted"]),
            ("join-3", ["waitlisted"]),
        ]
        wakeups.clear()
        call(1, "leave", f"/rsvps/{first}/cancel")
        call(2, "accept", f"/rsvps/{second}/accept", 2)
        call(0, "remove", f"{seats}/{second}/remove", 3)
        assert wakeups == [
            ("leave", ["cancelled", "offered"]),
            ("accept", ["confirmed"]),
            ("remove", ["offered", "withdrawn"]),
        ]

        # The worker ends an offer that nobody accepted; its second run finds nothing to do.
        wakeups.clear()
        with Session(get_engine()) as session, session.begin():
            offer = session.get_one(Rsvp, UUID(third))
            offer.offer_expires_at = datetime.now(UTC) - timedelta(seconds=1)
        with Session(get_engine()) as session:
            for _ in range(2):
                service.expire(session, room, UUID(third), 2, "expiry")
        assert wakeups == [("expiry", ["expired"])]

        # Nothing was written, so nothing is woken: the same requests again, and a refused one.
        call(1, "join-1", seats)
        call(2, "accept", f"/rsvps/{second}/accept", 2)
        call(1, "leave-again", f"/rsvps/{first}/cancel", 2)
        late = _call(client, activities, 3, "late", f"/rsvps/{third}/accept", {"version": 2})
        assert late.status_code == 409
        assert len(wakeups) == 1


def test_a_failed_rsvp_change_wakes_nobody_and_a_failed_wakeup_changes_nothing(
    activities: Activities, wakeups: Wakeups, monkeypatch: pytest.MonkeyPatch
) -> None:
    seats = f"/activities/{activities.ids[0]}/rsvps"
    real_update = repository.enqueue_update

    def write_then_fail(*args: Any, **kwargs: Any) -> None:
        real_update(*args, **kwargs)
        raise RuntimeError("simulated failure")

    def unavailable(name: str) -> None:
        raise OSError("broker offline")

    with TestClient(app, raise_server_exceptions=False) as client:
        with monkeypatch.context() as broken:
            broken.setattr(repository, "enqueue_update", write_then_fail)
            failed = _call(client, activities, 1, "rolled-back", seats, {"version": 1})
        assert failed.status_code == 500
        assert wakeups == []

        # Without the broker the join still stands; its event waits for the minute scan.
        monkeypatch.setattr(service, "kick_activity_events", task_queue.kick_activity_events)
        monkeypatch.setattr(task_queue, "import_module", unavailable)
        with capture_logs() as logs:
            joined = _call(client, activities, 1, "no-broker", seats, {"version": 1})
        assert joined.status_code == 201, joined.text
        assert [log["request_id"] for log in logs if log["event"] == "activity_event_kick_failed"]
    with Session(get_engine()) as session:
        waiting = session.scalar(
            text("SELECT status FROM outbox_events WHERE correlation_id = 'no-broker'")
        )
        assert waiting == "pending"


def test_the_hosts_changes_wake_the_dispatcher_when_they_write_an_rsvp(
    activities: Activities, wakeups: Wakeups
) -> None:
    _set_waitlist_capacity(activities)
    room, draft = activities.ids
    with Session(get_engine()) as session, session.begin():
        unpublished = session.get_one(Activity, draft)
        unpublished.status = "draft"
        unpublished.max_players = 2
    with TestClient(app) as client:
        for actor in (1, 2):
            joined = _call(
                client, activities, actor, f"j{actor}", f"/activities/{room}/rsvps", {"version": 1}
            )
            assert joined.status_code == 201, joined.text
        wakeups.clear()

        edits: list[tuple[str, dict[str, object]]] = [
            ("more-places", {"version": 1, "max_players": 2}),
            ("other-title", {"version": 2, "title": "Another title"}),
        ]
        for name, body in edits:
            edited = _call(client, activities, 0, name, f"/activities/{room}", body, "PATCH")
            assert edited.status_code == 200, edited.text
        assert wakeups == [("more-places", ["offered"])]

        wakeups.clear()
        body = {"version": 1, "host_plays": True}
        published = _call(client, activities, 0, "publish", f"/activities/{draft}/publish", body)
        assert published.status_code == 200, published.text
        assert wakeups == [("publish", ["confirmed"])]


_SOCKET_ORIGIN = "https://gatherx.test"
# The `drain_until_idle` fixture (tests/backend/conftest.py): dispatch calls until `kind` is idle.
type Drain = Callable[[Callable[[], object], str], None]


def _serve_api(listener: socket.socket, output: str) -> None:
    with Path(output).open("w", encoding="utf-8") as stream:
        with redirect_stdout(stream), redirect_stderr(stream):
            config = uvicorn.Config("gatherx.main:app", log_level="info")
            uvicorn.Server(config).run(sockets=[listener])


def _wait_for_url(url: str) -> None:
    deadline = monotonic() + 15
    while monotonic() < deadline:
        try:
            if httpx.get(url + "/health/ready", timeout=0.5).status_code == 200:
                return
        except httpx.TransportError:
            pass
        sleep(0.05)
    raise AssertionError(f"The local API did not listen on {url}")


@contextmanager
def _api_process(output: Path) -> Iterator[str]:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        port = listener.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        process = get_context("spawn").Process(target=_serve_api, args=(listener, str(output)))
        process.start()
        try:
            _wait_for_url(url)
            yield url
        finally:
            process.terminate()
            process.join(timeout=10)
            if process.is_alive():
                process.kill()
                process.join(timeout=5)
            process.close()


@contextmanager
def _local_proxy(executable: Path, directory: Path, upstream: str) -> Iterator[str]:
    directory.mkdir()
    (directory / "logs").mkdir()
    (directory / "temp").mkdir()
    with socket.socket() as reserved:
        reserved.bind(("127.0.0.1", 0))
        port = reserved.getsockname()[1]
    configuration = directory / "nginx.conf"
    configuration.write_text(
        f"""
worker_processes 1;
error_log error.log info;
pid nginx.pid;
events {{ worker_connections 64; }}
http {{
    log_format private_path '$request_method $uri $status';
    access_log access.log private_path;
    server {{
        listen 127.0.0.1:{port};
        location / {{
            proxy_pass {upstream};
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
        }}
    }}
}}
""",
        encoding="utf-8",
    )
    command = [str(executable), "-p", directory.as_posix() + "/", "-c", configuration.name]
    creation_flags = int(getattr(subprocess, "CREATE_NO_WINDOW", 0))
    with (directory / "stdout.log").open("w", encoding="utf-8") as log:
        process = subprocess.Popen(
            [*command, "-g", "daemon off;"],
            stdout=log,
            stderr=subprocess.STDOUT,
            creationflags=creation_flags,
        )
        try:
            base = f"http://127.0.0.1:{port}"
            _wait_for_url(base)
            yield base
        finally:
            stopped = subprocess.run(
                [*command, "-s", "stop"],
                stdout=log,
                stderr=subprocess.STDOUT,
                timeout=10,
                check=False,
                creationflags=creation_flags,
            )
            if stopped.returncode != 0 and process.poll() is None:
                process.terminate()
            process.wait(timeout=10)


def _socket_headers(actor: UUID, secret: str) -> dict[str, str]:
    from fastapi import Response

    now = datetime.now(UTC)
    refresh = token_urlsafe(32)
    with Session(get_engine()) as session, session.begin():
        session.add(
            RefreshToken(
                id=uuid4(),
                user_id=actor,
                family_id=uuid4(),
                token_hash=sha256(refresh.encode()).hexdigest(),
                expires_at=now + timedelta(days=1),
            )
        )
    response = Response()
    set_session(response, issue_access_token(actor, secret, now), refresh, 900, secret)
    cookies = SimpleCookie()
    for name, value in response.raw_headers:
        if name == b"set-cookie":
            cookies.load(value.decode())
    return {
        "Cookie": "; ".join(f"{name}={item.value}" for name, item in cookies.items()),
        "Origin": _SOCKET_ORIGIN,
        CSRF_HEADER: cookies[CSRF_COOKIE].value,
        "X-GatherX-Client": "web",
    }


def _ticket(base: str, headers: dict[str, str]) -> str:
    ticket = httpx.post(base + "/api/v1/ws-tickets", headers=headers, timeout=5)
    assert ticket.status_code == 201, ticket.text
    assert ticket.headers["cache-control"] == "no-store"
    assert ticket.json()["expires_in"] == 30
    return str(ticket.json()["ticket"])


def _connect(base: str, headers: dict[str, str], token: str) -> ClientConnection:
    return ws_connect(
        base.replace("http://", "ws://", 1) + "/ws/me?ticket=" + token,
        origin=Origin(headers["Origin"]),
        additional_headers={"Cookie": headers["Cookie"]},
        open_timeout=5,
        close_timeout=2,
    )


def _receive(peer: WebSocketConnection, kind: str, room: UUID) -> dict[str, object]:
    import json

    received = json.loads(peer.recv(timeout=10))
    assert received["event_type"] == kind
    assert received["activity_id"] == str(room)
    assert set(received) == {
        "event_type",
        "event_id",
        "event_version",
        "occurred_at",
        "activity_id",
        "payload",
    }
    assert isinstance(received["payload"], dict)
    return dict(received["payload"])


def test_websocket_real_processes_ticket_privacy_and_revocation(
    roomy_activities: Activities,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    drain_until_idle: Drain,
) -> None:
    monkeypatch.setenv("WEB_ORIGIN", _SOCKET_ORIGIN)
    monkeypatch.setenv("JWT_SECRET", roomy_activities.secret)
    room, other = roomy_activities.ids
    host, member, offered = [
        _socket_headers(roomy_activities.users[index], roomy_activities.secret)
        for index in range(3)
    ]
    alternate_family = _socket_headers(roomy_activities.users[1], roomy_activities.secret)
    proxy_exe = os.environ.get("GATHERX_TEST_NGINX")
    logs = [tmp_path / "first.log", tmp_path / "second.log"]
    checked_tickets: list[str] = []

    def publish(kind: str) -> None:
        drain_until_idle(
            lambda: outbox_service.dispatch(Queue.OUTBOX, dispatch._activity_event, kind=kind),
            kind,
        )

    with ExitStack() as stack:
        first = stack.enter_context(_api_process(logs[0]))
        second = stack.enter_context(_api_process(logs[1]))
        if proxy_exe:
            second = stack.enter_context(_local_proxy(Path(proxy_exe), tmp_path / "proxy", second))
        with httpx.Client(timeout=5) as client:
            root = first + f"/api/v1/activities/{room}"
            assert (
                client.post(
                    first + "/api/v1/ws-tickets", headers=host | {"Origin": "https://other.test"}
                ).status_code
                == 403
            )
            assert (
                client.post(
                    first + "/api/v1/ws-tickets", headers=host | {CSRF_HEADER: ""}
                ).status_code
                == 403
            )
            assert (
                client.post(
                    first + "/api/v1/ws-tickets", headers={"Origin": _SOCKET_ORIGIN}
                ).status_code
                == 403
            )
            expired = _ticket(first, host)
            get_redis().pexpire(tickets._key(expired), 0)
            mismatched = _ticket(first, host)
            for base, headers, bad in ((second, host, expired), (second, member, mismatched)):
                with pytest.raises(InvalidStatus):
                    _connect(base, headers, bad)
            checked_tickets.extend((expired, mismatched))
            # Two processes race the same valid ticket. Only one websocket can consume it.
            reused = _ticket(first, host)
            checked_tickets.append(reused)

            def attempt(base: str) -> ClientConnection | None:
                try:
                    return _connect(base, host, reused)
                except InvalidStatus:
                    return None

            with ThreadPoolExecutor(max_workers=2) as pool:
                sockets = list(pool.map(attempt, (first, second)))
            assert sum(value is not None for value in sockets) == 1
            host_socket = stack.enter_context(next(value for value in sockets if value is not None))

            # The member enters the activity after both of their sockets are already open.
            left_ticket, right_ticket, other_ticket = (
                _ticket(first, member),
                _ticket(first, member),
                _ticket(first, alternate_family),
            )
            checked_tickets.extend((left_ticket, right_ticket, other_ticket))
            member_tabs = [
                stack.enter_context(_connect(first, member, left_ticket)),
                stack.enter_context(_connect(second, member, right_ticket)),
            ]
            other_session = stack.enter_context(_connect(second, alternate_family, other_ticket))

            def join(actor: int, key: str) -> dict[str, object]:
                joined = client.post(
                    root + "/rsvps",
                    headers=roomy_activities.headers(actor, key),
                    json={"version": 1},
                )
                assert joined.status_code == 201, joined.text
                return dict(joined.json())

            def send(activity_id: UUID) -> str:
                message = client.post(
                    first + f"/api/v1/activities/{activity_id}/messages",
                    headers=host,
                    json={"client_message_id": str(uuid4()), "body": "Text remains in REST"},
                )
                assert message.status_code == 201, message.text
                publish("chat.message_created")
                return str(message.json()["id"])

            booking = join(1, "join-websocket")
            assert (
                client.put(
                    root + "/chat/mute",
                    headers=member,
                    json={"muted_until": (datetime.now(UTC) + timedelta(hours=1)).isoformat()},
                ).status_code
                == 204
            )
            message_id = send(room)
            for peer in [host_socket, *member_tabs, other_session]:
                payload = _receive(peer, "chat.message_created", room)
                assert payload == {"activity_id": str(room), "message_id": message_id}

            # A poll is announced like a message; a vote sends counts only, muted or not.
            poll = client.post(
                first + f"/api/v1/activities/{room}/polls",
                headers=host,
                json={
                    "client_message_id": str(uuid4()),
                    "question": "Which court?",
                    "options": ["Court A", "Court B"],
                },
            )
            assert poll.status_code == 201, poll.text
            poll_id = str(poll.json()["id"])
            court_a = poll.json()["poll"]["options"][0]["id"]
            court_b = poll.json()["poll"]["options"][1]["id"]
            ballot = client.put(
                first + f"/api/v1/activities/{room}/polls/{poll_id}/vote",
                headers=member,
                json={"option_id": court_a},
            )
            assert ballot.status_code == 200, ballot.text
            publish("chat.message_created")
            publish("chat.poll_updated")
            for peer in [host_socket, *member_tabs, other_session]:
                created = _receive(peer, "chat.message_created", room)
                assert created["message_id"] == poll_id
                assert _receive(peer, "chat.poll_updated", room) == {
                    "activity_id": str(room),
                    "message_id": poll_id,
                    "revision": 1,
                    "voters": 1,
                    "options": [{"id": court_a, "votes": 1}, {"id": court_b, "votes": 0}],
                }

            left = client.post(
                first + f"/api/v1/rsvps/{booking['id']}/cancel",
                headers=member,
                json={"version": booking["version"]},
            )
            assert left.status_code == 200
            for peer in [*member_tabs, other_session]:
                assert _receive(peer, "activity.access_changed", room) == {"activity_id": str(room)}
            booking = join(1, "rejoin-websocket")
            assert (
                client.post(
                    root + f"/rsvps/{booking['id']}/remove",
                    headers=host,
                    json={"version": booking["version"]},
                ).status_code
                == 200
            )
            for peer in [*member_tabs, other_session]:
                assert _receive(peer, "activity.access_changed", room) == {"activity_id": str(room)}

            next_message = send(room)
            assert _receive(host_socket, "chat.message_created", room)["message_id"] == next_message
            # The removed member's vote no longer counts, and the poll event no longer reaches them.
            hosted = client.put(
                first + f"/api/v1/activities/{room}/polls/{poll_id}/vote",
                headers=host,
                json={"option_id": court_b},
            )
            assert hosted.status_code == 200, hosted.text
            publish("chat.poll_updated")
            assert _receive(host_socket, "chat.poll_updated", room) == {
                "activity_id": str(room),
                "message_id": poll_id,
                "revision": 2,
                "voters": 1,
                "options": [{"id": court_a, "votes": 0}, {"id": court_b, "votes": 1}],
            }
            for peer in [*member_tabs, other_session]:
                peer.send("ping")
                assert peer.recv(timeout=5) == '{"type":"pong"}'

            # Leave the offered RSVP unchanged in PostgreSQL so the clock alone must drop access.
            offer = join(2, "live-offer-websocket")
            offer_id = UUID(str(offer["id"]))
            with Session(get_engine()) as session, session.begin():
                session.execute(
                    update(Rsvp)
                    .where(Rsvp.id == offer_id)
                    .values(
                        status="offered",
                        offer_expires_at=datetime.now(UTC) + timedelta(hours=1),
                    )
                )
            offer_ticket = _ticket(first, offered)
            checked_tickets.append(offer_ticket)
            offer_socket = stack.enter_context(_connect(second, offered, offer_ticket))
            with Session(get_engine()) as session, session.begin():
                session.execute(
                    update(Rsvp)
                    .where(Rsvp.id == offer_id)
                    .values(
                        offer_expires_at=datetime.now(UTC) + timedelta(seconds=2),
                    )
                )
            signal_membership(room, roomy_activities.users[2], "live-offer-websocket")
            assert _receive(offer_socket, "activity.access_changed", room) == {
                "activity_id": str(room)
            }
            with Session(get_engine()) as session:
                assert session.scalar(select(Rsvp.status).where(Rsvp.id == offer_id)) == "offered"

            assert (
                client.post(
                    root + "/cancel", headers=host, json={"version": 1, "reason": "Private reason"}
                ).status_code
                == 200
            )
            assert _receive(host_socket, "activity.cancelled", room) == {
                "activity_id": str(room),
                "status": "cancelled",
                "version": 2,
            }
            other_message = send(other)
            assert (
                _receive(host_socket, "chat.message_created", other)["message_id"] == other_message
            )
            assert client.post(first + "/api/v1/auth/logout", headers=member).status_code == 204
            for peer in member_tabs:
                with pytest.raises(ConnectionClosedError) as closing:
                    peer.recv(timeout=5)
                assert closing.value.rcvd and closing.value.rcvd.code == 1008
            other_session.send("ping")
            assert other_session.recv(timeout=5) == '{"type":"pong"}'

    if proxy_exe:
        logs.extend(
            tmp_path.joinpath("proxy", name) for name in ("access.log", "error.log", "stdout.log")
        )
    for log in logs:
        logged = log.read_text(encoding="utf-8")
        assert all(secret not in logged for secret in checked_tickets), log.name


def _frames_until(peer: WebSocketConnection, wanted: str) -> tuple[dict[str, Any], list[str]]:
    """Read frames until one of type `wanted` (or a pong for "pong"); returns it and what came
    before it, by type."""
    import json

    before: list[str] = []
    while True:
        received = json.loads(peer.recv(timeout=10))
        kind = str(received.get("event_type") or received.get("type"))
        if kind == wanted:
            return dict(received), before
        before.append(kind)


def _no_notification(peer: WebSocketConnection) -> None:
    peer.send("ping")
    _, before = _frames_until(peer, "pong")
    assert "notification.created" not in before


def test_websocket_notification_created_reaches_only_the_recipient_tabs(
    roomy_activities: Activities,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    drain_until_idle: Drain,
) -> None:
    """T-W5.02: after the commit and the dispatcher, every tab of the recipient gets the event
    (also once they lost the room), with no content; other members and the host get nothing."""
    monkeypatch.setenv("WEB_ORIGIN", _SOCKET_ORIGIN)
    monkeypatch.setenv("JWT_SECRET", roomy_activities.secret)
    room = roomy_activities.ids[0]
    host, member, bystander = [
        _socket_headers(roomy_activities.users[index], roomy_activities.secret)
        for index in range(3)
    ]

    def drain() -> None:
        # Until idle: rows other tests left due come first, 25 to a dispatch call.
        drain_until_idle(
            lambda: outbox_service.dispatch(
                Queue.OUTBOX, dispatch._activity_event, kind="rsvp.updated"
            ),
            "rsvp.updated",
        )
        drain_until_idle(
            lambda: outbox_service.dispatch(
                Queue.OUTBOX, dispatch._activity_event, kind="notification.created"
            ),
            "notification.created",
        )

    def in_app(user: UUID, kind: str) -> UUID:
        with Session(get_engine()) as session:
            found = session.scalar(
                select(Notification.id).where(
                    Notification.user_id == user,
                    Notification.activity_id == room,
                    Notification.channel == "in_app",
                    Notification.kind == kind,
                )
            )
        assert found is not None
        return found

    with ExitStack() as stack, httpx.Client(timeout=5) as client:
        first = stack.enter_context(_api_process(tmp_path / "first.log"))
        second = stack.enter_context(_api_process(tmp_path / "second.log"))
        root = first + f"/api/v1/activities/{room}"
        joined = client.post(
            root + "/rsvps", headers=roomy_activities.headers(2, "bystander"), json={"version": 1}
        )
        assert joined.status_code == 201, joined.text
        drain()
        host_socket = stack.enter_context(_connect(first, host, _ticket(first, host)))
        bystander_socket = stack.enter_context(
            _connect(second, bystander, _ticket(first, bystander))
        )
        tabs = [
            stack.enter_context(_connect(first, member, _ticket(first, member))),
            stack.enter_context(_connect(second, member, _ticket(first, member))),
        ]

        booking = client.post(
            root + "/rsvps", headers=roomy_activities.headers(1, "member"), json={"version": 1}
        )
        assert booking.status_code == 201, booking.text
        # Committed, but not yet dispatched: nothing has been published.
        for peer in [*tabs, bystander_socket]:
            _no_notification(peer)
        drain()
        confirmed = in_app(roomy_activities.users[1], "rsvp_confirmed")
        for peer in tabs:
            frame, _ = _frames_until(peer, "notification.created")
            assert frame["activity_id"] == str(room)
            assert frame["payload"] == {
                "activity_id": str(room),
                "notification_id": str(confirmed),
                "user_id": str(roomy_activities.users[1]),
            }
        for peer in (host_socket, bystander_socket):
            _no_notification(peer)

        # Removed by the host: the tabs lose the room and still hear about it.
        removed = client.post(
            root + f"/rsvps/{booking.json()['id']}/remove",
            headers=host,
            json={"version": booking.json()["version"]},
        )
        assert removed.status_code == 200, removed.text
        drain()
        notice = in_app(roomy_activities.users[1], "rsvp_removed")
        for peer in tabs:
            frame, before = _frames_until(peer, "notification.created")
            assert "activity.access_changed" in before
            assert frame["payload"]["notification_id"] == str(notice)
        for peer in (host_socket, bystander_socket):
            _no_notification(peer)
