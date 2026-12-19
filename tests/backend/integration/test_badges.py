"""Attendance badges (T-W6.06, INV-26, ADR 0011): event, consumer, notice and backfill."""

import importlib.util
import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from secrets import token_urlsafe
from types import ModuleType
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine, get_session
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.activities import service as activity_service
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.badges import service as badges_service
from gatherx.modules.badges.models import BadgeAttendance, UserBadge
from gatherx.modules.badges.schemas import AttendanceVerified, AttendedRsvp
from gatherx.modules.checkin import service as attendance_service
from gatherx.modules.checkin.models import AttendanceLabel
from gatherx.modules.notifications import service as notifications_service
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User, UserRole
from gatherx.outbox import service as outbox_service
from gatherx.outbox.repository import enqueue
from gatherx.worker import dispatch as worker

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
ORIGIN = "https://gatherx.test"
SCRIPT = Path(__file__).parents[3] / "backend" / "scripts" / "backfill_badges.py"
HOST = 0


@dataclass
class World:
    client: TestClient
    conn: Connection
    users: list[UUID]
    secret: str
    venue: UUID
    categories: dict[str, UUID]
    published: list[tuple[str, dict[str, Any]]]

    def headers(self, actor: int = HOST) -> dict[str, str]:
        token = issue_access_token(self.users[actor], self.secret, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def session(self) -> Session:
        return Session(bind=self.conn, join_transaction_mode="create_savepoint")

    def activity(
        self,
        players: list[int],
        *,
        ended: timedelta = timedelta(hours=1),
        category: str = "futsal",
        status: str = "published",
        removed: list[int] | None = None,
    ) -> tuple[UUID, dict[int, UUID]]:
        """An activity that ended `ended` ago, with the host's seat and one booking per player.

        `removed` players were confirmed, then removed by the host after the end, so only the
        `removed_by_host` rule keeps them off the roster.
        """
        ends = datetime.now(UTC) - ended
        starts = ends - timedelta(hours=1)
        span = Range(starts, ends)
        activity_id = uuid4()
        bookings: dict[int, UUID] = {}
        with self.session() as session, session.begin():
            session.add(
                Activity(
                    id=activity_id,
                    organiser_id=self.users[HOST],
                    category_id=self.categories[category],
                    venue_id=self.venue,
                    title="Badge session",
                    description="",
                    status=status,
                    min_players=1,
                    max_players=10,
                    waitlist_capacity=0,
                    fee_minor_units=0,
                    skill_min=1,
                    skill_max=5,
                    time_range=span,
                )
            )
            session.flush()
            seats: list[tuple[int, bool, str | None]] = [(HOST, True, None)]
            seats += [(p, False, None) for p in players]
            seats += [(p, False, "removed_by_host") for p in removed or []]
            for actor, is_host, reason in seats:
                rsvp_id = uuid4()
                session.add(
                    Rsvp(
                        id=rsvp_id,
                        activity_id=activity_id,
                        user_id=self.users[actor],
                        status="cancelled" if reason else "confirmed",
                        is_organiser=is_host,
                        time_range=span,
                        confirmed_at=starts - timedelta(days=1),
                        cancelled_at=ends + timedelta(minutes=5) if reason else None,
                        cancellation_reason=reason,
                    )
                )
                bookings[actor] = rsvp_id
        return activity_id, bookings

    def verify(
        self,
        activity_id: UUID,
        rsvp_id: UUID,
        label: str,
        *,
        label_version: int = 0,
        reason: str | None = None,
    ) -> Any:
        body: dict[str, Any] = {
            "action": "verify",
            "activity_version": 1,
            "rsvp_id": str(rsvp_id),
            "label_version": label_version,
            "label": label,
        }
        if reason is not None:
            body["correction_reason"] = reason
        return self.client.put(
            f"/api/v1/activities/{activity_id}/attendance", headers=self.headers(), json=body
        )

    def mark_remaining(self, activity_id: UUID) -> Any:
        return self.client.put(
            f"/api/v1/activities/{activity_id}/attendance",
            headers=self.headers(),
            json={"action": "mark_remaining_present", "activity_version": 1},
        )

    def events(self, kind: str = "attendance.verified") -> list[Any]:
        return list(
            self.conn.execute(
                text(
                    "SELECT idempotency_key, payload, status FROM outbox_events "
                    "WHERE event_type = :kind ORDER BY created_at, idempotency_key"
                ),
                {"kind": kind},
            )
        )

    def badges(self, actor: int) -> set[tuple[str, UUID | None]]:
        rows = self.conn.execute(
            select(UserBadge.badge_code, UserBadge.category_id).where(
                UserBadge.user_id == self.users[actor]
            )
        )
        return {(row.badge_code, row.category_id) for row in rows}

    def ledger(self, activity_id: UUID) -> set[UUID]:
        return set(
            self.conn.scalars(
                select(BadgeAttendance.rsvp_id).where(BadgeAttendance.activity_id == activity_id)
            )
        )

    def drain(self) -> tuple[int, int]:
        return worker.drain_badges(), worker.drain_badge_notices()


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> Iterator[World]:
    secret = token_urlsafe(48)
    with get_engine().connect() as conn:
        transaction = conn.begin()
        users = [uuid4() for _ in range(6)]
        with (
            Session(bind=conn, join_transaction_mode="create_savepoint") as session,
            session.begin(),
        ):
            venue = Venue(
                id=uuid4(),
                name="Badge venue",
                address="Badge address",
                area_id=session.scalars(
                    select(Region.id).where(Region.code == "my-kl-city-centre")
                ).one(),
                location="SRID=4326;POINT(0 0)",
            )
            session.add(venue)
            categories = {
                row.code: row.id
                for row in session.scalars(
                    select(Category).where(Category.code.in_(("futsal", "badminton")))
                )
            }
            for user in users:
                session.add(
                    User(
                        id=user,
                        email=f"{user.hex}@example.com",
                        password_hash="fixture",
                        display_name="Badge fixture",
                        email_verified_at=datetime.now(UTC),
                    )
                )
            session.flush()
            for index, user in enumerate(users):
                session.add(
                    UserRole(user_id=user, role="organiser" if index == HOST else "participant")
                )
            venue_id = venue.id

        def get_test_session() -> Iterator[Session]:
            with Session(bind=conn, join_transaction_mode="create_savepoint") as session:
                yield session

        published: list[tuple[str, dict[str, Any]]] = []
        monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
        monkeypatch.setitem(app.dependency_overrides, get_session, get_test_session)
        for module in (outbox_service, worker, notifications_service):
            monkeypatch.setattr(module, "get_engine", lambda: conn)
        monkeypatch.setattr(
            worker,
            "publish_activity_event",
            lambda *args, **kwargs: published.append((str(args), kwargs)),
        )
        try:
            with TestClient(app, base_url=ORIGIN) as client:
                yield World(client, conn, users, secret, venue_id, categories, published)
        finally:
            transaction.rollback()


def _event(world: World, activity_id: UUID) -> AttendanceVerified:
    payloads = [
        row.payload for row in world.events() if row.payload["activity_id"] == str(activity_id)
    ]
    return AttendanceVerified.model_validate(payloads[-1])


# --- the event -------------------------------------------------------------------------------


def test_event_is_queued_with_the_verification_and_awarded_only_by_its_own_drain(
    world: World,
) -> None:
    activity_id, bookings = world.activity([1, 2])
    assert world.mark_remaining(activity_id).json() == {"updated": 2}

    [row] = world.events()
    assert row.status == "pending"
    assert row.idempotency_key == f"{activity_id}:attendance.verified:2"
    assert {item["rsvp_id"] for item in row.payload["attended"]} == {
        str(bookings[1]),
        str(bookings[2]),
    }
    assert world.badges(1) == set()  # nothing before the consumer runs

    # The default drain leaves it alone, and nothing about it reaches the activity socket.
    worker.drain_outbox()
    assert world.events()[0].status == "pending"
    assert not any("attendance.verified" in args for args, _ in world.published)

    assert world.drain() == (1, 2)
    assert world.events()[0].status != "pending"
    assert world.badges(1) == world.badges(2) == {("attended_1", None)}
    assert world.ledger(activity_id) == {bookings[1], bookings[2]}
    assert not any("badge" in args for args, _ in world.published)


def test_event_rolls_back_with_the_verification(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    activity_id, bookings = world.activity([1])
    real = enqueue

    def enqueue_then_fail(*args: Any, **kwargs: Any) -> None:
        real(*args, **kwargs)
        raise RuntimeError("after the event, before the commit")

    monkeypatch.setattr("gatherx.modules.checkin.service.enqueue", enqueue_then_fail)
    assert world.verify(activity_id, bookings[1], "attended").status_code == 500
    assert world.events() == []
    assert (
        world.conn.scalar(select(AttendanceLabel.id).where(AttendanceLabel.rsvp_id == bookings[1]))
        is None
    )


def test_an_empty_attended_list_is_still_sent(world: World) -> None:
    activity_id, bookings = world.activity([1, 2])
    world.verify(activity_id, bookings[1], "no_show")
    assert world.events() == []  # player 2 still pending
    world.verify(activity_id, bookings[2], "no_show")
    [row] = world.events()
    assert row.payload["attended"] == []
    assert world.drain() == (1, 0)
    assert world.ledger(activity_id) == set()
    assert world.badges(1) == world.badges(2) == set()


def test_a_second_delivery_awards_nothing_more(world: World) -> None:
    activity_id, _ = world.activity([1])
    world.mark_remaining(activity_id)
    event = _event(world, activity_id)
    assert world.drain() == (1, 1)
    with world.session() as session, session.begin():
        assert badges_service.apply_verified(session, event, notify=True, request_id="again") == 0
    assert world.drain() == (0, 0)
    [badge_id] = world.conn.scalars(select(UserBadge.id).where(UserBadge.user_id == world.users[1]))
    payload = world.events("badge.awarded")[0].payload
    notifications_service.enqueue_badge_awarded(payload, "again")  # the notice retried too
    notices = world.conn.scalars(
        select(Notification.badge_id).where(Notification.user_id == world.users[1])
    ).all()
    assert notices == [badge_id]
    assert len(world.events("badge.awarded")) == 1


def test_a_correction_sends_again_moves_the_ledger_and_revokes_nothing(world: World) -> None:
    activity_id, bookings = world.activity([1, 2])
    world.mark_remaining(activity_id)
    first = _event(world, activity_id)
    world.drain()

    response = world.verify(
        activity_id, bookings[2], "no_show", label_version=1, reason="Left before kick-off"
    )
    assert response.json() == {"updated": 1}
    keys = [row.idempotency_key for row in world.events()]
    assert keys == [
        f"{activity_id}:attendance.verified:2",
        f"{activity_id}:attendance.verified:3",
    ]
    assert world.drain() == (1, 0)
    assert world.ledger(activity_id) == {bookings[1]}
    assert world.badges(2) == {("attended_1", None)}  # earned once, kept

    # A late copy of the older event does not put player 2 back.
    with world.session() as session, session.begin():
        assert badges_service.apply_verified(session, first, notify=True, request_id="late") == 0
    assert world.ledger(activity_id) == {bookings[1]}


# --- INV-26: what does not count -------------------------------------------------------------


def test_inv26_the_hosts_own_seat_never_counts(world: World) -> None:
    activity_id, bookings = world.activity([1])
    world.mark_remaining(activity_id)
    world.drain()
    assert bookings[HOST] not in world.ledger(activity_id)
    assert str(world.users[HOST]) not in str(world.events()[0].payload)
    assert world.badges(HOST) == set()
    assert world.verify(activity_id, bookings[HOST], "attended").status_code == 404


def test_inv26_removed_by_host_never_counts(world: World) -> None:
    activity_id, bookings = world.activity([1], removed=[2])
    assert world.verify(activity_id, bookings[2], "attended").status_code == 404
    assert world.mark_remaining(activity_id).json() == {"updated": 1}
    world.drain()
    assert world.ledger(activity_id) == {bookings[1]}
    assert world.badges(2) == set()


def test_inv26_the_24h_timeout_unknown_never_counts(world: World) -> None:
    activity_id, bookings = world.activity([1], ended=timedelta(hours=25))
    with world.session() as session:
        ends_at = activity_service.read_for_rsvp(session, activity_id).ends_at
    deadline = ends_at + timedelta(hours=24)
    with world.session() as session:
        attendance_service.finalise(session, activity_id, deadline, "timeout", schedule_version=1)
    assert world.conn.scalar(
        select(AttendanceLabel.label).where(AttendanceLabel.rsvp_id == bookings[1])
    ) == ("unknown")
    assert world.events() == []
    with world.session() as session:
        assert attendance_service.verified_events(session) == []
    assert world.drain() == (0, 0)
    assert world.badges(1) == set()


def test_inv26_a_cancelled_activity_never_counts(world: World) -> None:
    activity_id, bookings = world.activity([1], status="cancelled")
    assert world.mark_remaining(activity_id).status_code == 409
    assert world.verify(activity_id, bookings[1], "attended").status_code == 409
    assert world.events() == []
    with world.session() as session:
        assert attendance_service.verified_events(session) == []
    assert world.badges(1) == set()


def test_inv26_an_rsvp_or_a_partial_verification_alone_never_counts(world: World) -> None:
    activity_id, bookings = world.activity([1, 2])
    assert world.events() == []  # booked and ended, nobody verified
    world.verify(activity_id, bookings[1], "attended")
    assert world.events() == []  # player 2 still pending
    with world.session() as session:
        assert attendance_service.verified_events(session) == []
    assert world.drain() == (0, 0)
    assert world.badges(1) == set()
    world.mark_remaining(activity_id)
    assert world.drain() == (1, 2)


# --- thresholds and the two arms -------------------------------------------------------------


def test_thresholds_follow_the_catalogue(world: World) -> None:
    futsal, badminton = world.categories["futsal"], world.categories["badminton"]
    awarded_at: dict[str, datetime] = {}
    for n in range(1, 51):
        activity_id, bookings = world.activity(
            [1], ended=timedelta(days=60 - n), category="badminton" if n > 20 else "futsal"
        )
        verified_at = datetime(2030, 1, 1, tzinfo=UTC) + timedelta(days=n)
        event = AttendanceVerified(
            activity_id=activity_id,
            category_id=badminton if n > 20 else futsal,
            verified_at=verified_at,
            revision=1,
            attended=[AttendedRsvp(rsvp_id=bookings[1], user_id=world.users[1])],
        )
        with world.session() as session, session.begin():
            badges_service.apply_verified(session, event, notify=False, request_id=f"n{n}")
        for code, at in world.conn.execute(
            select(UserBadge.badge_code, UserBadge.awarded_at).where(
                UserBadge.user_id == world.users[1]
            )
        ):
            awarded_at.setdefault(code, at)
        if n == 4:
            assert world.badges(1) == {("attended_1", None)}
    assert world.badges(1) == {
        ("attended_1", None),
        ("attended_5", None),
        ("attended_10", None),
        ("attended_25", None),
        ("attended_50", None),
        ("category_5", futsal),
        ("category_20", futsal),
        ("category_5", badminton),
        ("category_20", badminton),
    }
    start = datetime(2030, 1, 1, tzinfo=UTC)
    assert awarded_at["attended_5"] == start + timedelta(days=5)
    assert awarded_at["attended_50"] == start + timedelta(days=50)


def test_the_same_attendance_gives_the_same_badges_whoever_the_user_is(world: World) -> None:
    """Badges depend on verified attendance only: nothing about the user picks a different set."""
    for n in range(5):
        activity_id, _ = world.activity([1, 2], ended=timedelta(hours=1 + 2 * n))
        world.mark_remaining(activity_id)
    world.drain()
    assert (
        world.badges(1)
        == world.badges(2)
        == {
            ("attended_1", None),
            ("attended_5", None),
            ("category_5", world.categories["futsal"]),
        }
    )


# --- notice and backfill ---------------------------------------------------------------------


def test_a_live_badge_makes_one_in_app_notice_with_the_badge(world: World) -> None:
    activity_id, _ = world.activity([1])
    world.mark_remaining(activity_id)
    world.drain()
    inbox = world.client.get("/api/v1/notifications", headers=world.headers(1)).json()["items"]
    [item] = [entry for entry in inbox if entry["kind"] == "badge_awarded"]
    assert item["badge"] == {"code": "attended_1", "category_id": None}
    channels = world.conn.scalars(
        select(Notification.channel).where(Notification.user_id == world.users[1])
    ).all()
    assert channels == ["in_app"]


def _backfill_module() -> ModuleType:
    spec = importlib.util.spec_from_file_location("backfill_badges", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_backfill_is_repeatable_silent_and_keeps_the_original_time(world: World) -> None:
    backfill: Callable[[Session], tuple[int, int]] = _backfill_module().backfill
    earlier, _ = world.activity([1, 2], ended=timedelta(hours=3))
    later, _ = world.activity([1], ended=timedelta(hours=1))
    world.mark_remaining(earlier)
    world.mark_remaining(later)  # labels written; their live events are still waiting

    with world.session() as session, session.begin():
        assert backfill(session) == (2, 2)
    first = set(
        world.conn.execute(select(UserBadge.user_id, UserBadge.badge_code, UserBadge.awarded_at))
    )
    assert world.events("badge.awarded") == []
    labelled_at = world.conn.scalar(
        select(AttendanceLabel.verified_at)
        .join(Rsvp, Rsvp.id == AttendanceLabel.rsvp_id)
        .where(Rsvp.activity_id == earlier, Rsvp.user_id == world.users[1])
    )
    assert (world.users[1], "attended_1", labelled_at) in first

    with world.session() as session, session.begin():
        assert backfill(session) == (2, 0)
    assert (
        set(
            world.conn.execute(
                select(UserBadge.user_id, UserBadge.badge_code, UserBadge.awarded_at)
            )
        )
        == first
    )

    assert world.drain() == (2, 0)  # the live events arrive after the backfill
    assert (
        set(
            world.conn.execute(
                select(UserBadge.user_id, UserBadge.badge_code, UserBadge.awarded_at)
            )
        )
        == first
    )
    assert world.events("badge.awarded") == []
    assert (
        world.conn.scalars(
            select(Notification.id).where(Notification.kind == "badge_awarded")
        ).all()
        == []
    )
