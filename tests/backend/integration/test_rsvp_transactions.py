import json
import os
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta, tzinfo
from secrets import token_urlsafe
from typing import Any, cast
from uuid import UUID, uuid4

import pytest
from fastapi import Response
from fastapi.testclient import TestClient
from httpx import Response as ClientResponse
from sqlalchemy import Connection, event, func, insert, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine, get_session
from gatherx.core.redis_client import get_redis
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.core.web_session import CSRF_COOKIE, CSRF_HEADER, set_session
from gatherx.integrations import expo_push, task_queue
from gatherx.main import app
from gatherx.modules.activities import service as activity_service
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.chat import service as chat_service
from gatherx.modules.chat.models import ChatMessage, ChatUserState
from gatherx.modules.checkin import repository as attendance_repository
from gatherx.modules.checkin import service as attendance_service
from gatherx.modules.checkin.models import AttendanceEvent, AttendanceLabel
from gatherx.modules.gear import service as gear_service
from gatherx.modules.notifications import service as notifications_service
from gatherx.modules.notifications import templates
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import repository, service
from gatherx.modules.rsvp.models import Rsvp, RsvpStatusHistory
from gatherx.modules.users.models import User
from gatherx.outbox import service as outbox_service
from gatherx.outbox.repository import Queue
from gatherx.worker import dispatch as worker

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]
NOW = datetime(2030, 1, 1, 4, tzinfo=UTC)
ORIGIN = "https://gatherx.test"


class Clock:
    current = NOW

    @classmethod
    def now(cls, tz: tzinfo | None = None) -> datetime:
        return cls.current.astimezone(tz) if tz is not None else cls.current.replace(tzinfo=None)


@dataclass
class Schedule:
    client: TestClient
    conn: Connection
    activities: list[UUID]
    users: list[UUID]
    secret: str

    def headers(self, actor: int, key: str | None = None) -> dict[str, str]:
        token = issue_access_token(self.users[actor], self.secret, datetime.now(UTC))
        headers = {"Authorization": f"Bearer {token}"}
        if key is not None:
            headers["Idempotency-Key"] = key
        return headers

    def join(self, actor: int, key: str, activity: int = 0, version: int = 1) -> RsvpViewFixture:
        result = self.client.post(
            f"/api/v1/activities/{self.activities[activity]}/rsvps",
            headers=self.headers(actor, key),
            json={"version": version},
        )
        assert result.status_code == 201, result.text
        data = result.json()
        return RsvpViewFixture(UUID(data["id"]), data["status"], data["version"])


@dataclass(frozen=True)
class RsvpViewFixture:
    id: UUID
    status: str
    version: int


@pytest.fixture
def schedule(monkeypatch: pytest.MonkeyPatch) -> Iterator[Schedule]:
    monkeypatch.setattr(Clock, "current", NOW)
    monkeypatch.setattr(service, "datetime", Clock)
    monkeypatch.setattr(activity_service, "datetime", Clock)
    secret = token_urlsafe(48)
    with get_engine().connect() as conn:
        transaction = conn.begin()
        users = [uuid4() for _ in range(4)]
        ids = [uuid4(), uuid4()]
        with (
            Session(bind=conn, join_transaction_mode="create_savepoint") as session,
            session.begin(),
        ):
            venue = Venue(
                id=uuid4(),
                name="Test venue",
                address="Test address",
                area_id=session.scalars(
                    select(Region.id).where(Region.code == "my-kl-city-centre")
                ).one(),
                location="SRID=4326;POINT(0 0)",
            )
            # Seats, not levels: a category that asks for no level (levels: test_rsvp_levels.py).
            category = session.scalars(
                select(Category).where(Category.code == "social-meetups")
            ).one()
            session.add(venue)
            for user in users:
                session.add(
                    User(
                        id=user,
                        email=f"{user.hex}@example.com",
                        password_hash="fixture",
                        display_name="RSVP fixture",
                        email_verified_at=datetime.now(UTC),  # as backfilled by migration 0012
                    )
                )
            session.flush()
            for activity_id in ids:
                session.add(
                    Activity(
                        id=activity_id,
                        organiser_id=users[0],
                        category_id=category.id,
                        venue_id=venue.id,
                        title="Session",
                        description="",
                        status="published",
                        min_players=1,
                        max_players=1,
                        waitlist_capacity=2,
                        fee_minor_units=0,
                        time_range=Range(NOW + timedelta(hours=4), NOW + timedelta(hours=5)),
                    )
                )

        def get_test_session() -> Iterator[Session]:
            with Session(bind=conn, join_transaction_mode="create_savepoint") as session:
                yield session

        monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
        monkeypatch.setitem(app.dependency_overrides, get_session, get_test_session)
        try:
            with TestClient(app, base_url=ORIGIN) as client:
                yield Schedule(client, conn, ids, users, secret)
        finally:
            transaction.rollback()


def test_inv11_attendance_verification_versions_and_bulk_evidence(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(attendance_service, "datetime", Clock)
    activity = f"/api/v1/activities/{schedule.activities[0]}"
    path = f"{activity}/attendance"
    owner = schedule.headers(0)
    assert (
        schedule.client.patch(
            activity,
            headers=owner,
            json={
                "version": 1,
                "max_players": 2,
            },
        ).status_code
        == 200
    )
    first = schedule.join(1, "first", version=2)
    second = schedule.join(2, "second", version=2)
    waiting = schedule.join(3, "waiting", version=2)
    assert schedule.client.get(path, headers=schedule.headers(1)).status_code == 403
    body = {
        "action": "verify",
        "activity_version": 2,
        "rsvp_id": str(first.id),
        "label_version": 0,
        "label": "no_show",
    }
    assert schedule.client.put(path, headers=owner, json=body).status_code == 409
    Clock.current = NOW + timedelta(hours=5)
    page = schedule.client.get(path, headers=owner, params={"limit": 1}).json()
    assert page["verification_open"]
    assert page["items"][0]["label"] == "pending"
    remaining = schedule.client.get(path, headers=owner, params={"cursor": page["next_cursor"]})
    assert {page["items"][0]["rsvp_id"], remaining.json()["items"][0]["rsvp_id"]} == {
        str(first.id),
        str(second.id),
    }
    assert (
        schedule.client.put(
            path,
            headers=owner,
            json=body
            | {
                "rsvp_id": str(waiting.id),
            },
        ).status_code
        == 404
    )
    assert schedule.client.put(path, headers=owner, json=body).json() == {"updated": 1}
    correction = body | {"label_version": 1, "label": "attended"}
    assert schedule.client.put(path, headers=owner, json=correction).status_code == 422
    assert schedule.client.put(
        path,
        headers=owner,
        json=correction
        | {
            "correction_reason": "Checked the sign-in sheet",
        },
    ).json() == {"updated": 1}
    assert schedule.client.put(path, headers=owner, json=body).json()["error"]["code"] == (
        "STALE_ATTENDANCE_VERSION"
    )
    bulk = {"action": "mark_remaining_present", "activity_version": 2}
    assert schedule.client.put(path, headers=owner, json=bulk).json() == {"updated": 1}
    assert schedule.client.put(path, headers=owner, json=bulk).json() == {"updated": 0}
    history = schedule.conn.execute(
        select(
            AttendanceLabel.id,
            AttendanceLabel.label,
            AttendanceLabel.label_version,
            AttendanceLabel.supersedes_id,
            AttendanceLabel.verified_by,
        )
        .where(AttendanceLabel.rsvp_id == first.id)
        .order_by(AttendanceLabel.label_version)
    ).all()
    assert history[0][1:] == ("no_show", 1, None, schedule.users[0])
    assert history[1][1:] == ("attended", 2, history[0].id, schedule.users[0])
    evidence = schedule.conn.execute(
        select(
            AttendanceEvent.rsvp_id,
            AttendanceEvent.event_type,
            AttendanceEvent.correction_reason,
        )
        .join(Rsvp, Rsvp.id == AttendanceEvent.rsvp_id)
        .where(Rsvp.activity_id == schedule.activities[0])
    ).all()
    assert set(evidence) == {
        (first.id, "verified_absent", None),
        (first.id, "correction", "Checked the sign-in sheet"),
        (second.id, "verified_present", None),
    }
    assert schedule.conn.scalar(select(Rsvp.attendance_status).where(Rsvp.id == first.id)) == (
        "attended"
    )


def test_inv11_attendance_finalisation_uses_latest_deadline_and_unknown(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(attendance_service, "datetime", Clock)
    activity_id = schedule.activities[0]
    activity = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    schedule.conn.execute(
        text("CREATE TEMP TABLE scheduled_tasks (LIKE public.scheduled_tasks INCLUDING ALL)")
    )
    _move(schedule, 1, NOW + timedelta(hours=6))
    booking = schedule.join(1, "join", version=2)
    _move(schedule, 2, NOW + timedelta(hours=7))
    rows = schedule.conn.execute(
        text("""
        SELECT due_at, status FROM scheduled_tasks WHERE kind = 'label_finalise' ORDER BY due_at
    """)
    ).all()
    old_due, current_due = (row.due_at for row in rows)
    assert rows[0].status == "cancelled" and rows[1].status == "pending"
    Clock.current = old_due
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        attendance_service.finalise(session, activity_id, old_due, "stale", schedule_version=1)
    assert schedule.conn.scalar(select(Activity.status).where(Activity.id == activity_id)) == (
        "published"
    )
    assert (
        schedule.client.post(
            f"/api/v1/rsvps/{booking.id}/cancel",
            headers=schedule.headers(1),
            json={"version": 2},
        ).status_code
        == 200
    )
    Clock.current = current_due
    path = f"{activity}/attendance"
    assert (
        schedule.client.put(
            path,
            headers=owner,
            json={
                "action": "mark_remaining_present",
                "activity_version": 3,
            },
        ).status_code
        == 409
    )
    monkeypatch.setattr(outbox_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(worker, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **_: outbox_service.dispatch(
            queue,
            consume,
            now=lambda: Clock.current,
        ),
    )
    # The two reminders to the host are due as well, but too late: they make no notification.
    assert worker.drain_scheduled() == 3
    assert worker.drain_scheduled() == 0
    assert _host_reminders(schedule) == []
    result = schedule.client.get(path, headers=owner).json()
    assert result["activity_status"] == "completed"
    assert [(row["label"], row["source"], row["label_version"]) for row in result["items"]] == [
        ("unknown", "timeout", 1)
    ]
    assert schedule.conn.scalar(select(Rsvp.attendance_status).where(Rsvp.id == booking.id)) == (
        "unknown"
    )


def test_inv11_attendance_cancellation_supersedes_verified_label(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(attendance_service, "datetime", Clock)
    activity_id = schedule.activities[0]
    _move(schedule, 1, NOW + timedelta(hours=6))
    booking = schedule.join(1, "join", version=2)
    Clock.current = NOW + timedelta(hours=7)
    activity = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    assert schedule.client.put(
        f"{activity}/attendance",
        headers=owner,
        json={
            "action": "mark_remaining_present",
            "activity_version": 2,
        },
    ).json() == {"updated": 1}
    assert (
        schedule.client.patch(
            activity,
            headers=owner,
            json={
                "version": 2,
                "starts_at": (Clock.current + timedelta(hours=2)).isoformat(),
                "ends_at": (Clock.current + timedelta(hours=3)).isoformat(),
            },
        ).json()["error"]["code"]
        == "ATTENDANCE_ALREADY_RECORDED"
    )
    rejected = schedule.client.post(
        f"{activity}/cancel",
        headers=owner,
        json={"version": 2, "reason": "No game", "no_activity_held": True},
    )
    assert rejected.status_code == 409
    assert rejected.json()["error"]["code"] == "ACTIVITY_CANCELLATION_NOT_ALLOWED"
    assert (
        schedule.conn.scalar(
            select(AttendanceLabel.label).where(AttendanceLabel.rsvp_id == booking.id)
        )
        == "attended"
    )
    # Exercise the defensive internal path with an existing label independently of the API guard.
    with (
        Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        previous = activity_service.lock_for_rsvp(session, activity_id)
        attendance_service.schedule_activity(
            session, previous, replace(previous, status=ActivityStatus.CANCELLED), Clock.current
        )
    old, new = schedule.conn.execute(
        select(
            AttendanceLabel.id,
            AttendanceLabel.label,
            AttendanceLabel.supersedes_id,
        )
        .where(AttendanceLabel.rsvp_id == booking.id)
        .order_by(AttendanceLabel.label_version)
    )
    assert old.label == "attended"
    assert (new.label, new.supersedes_id) == ("not_applicable", old.id)
    assert (
        schedule.conn.scalar(
            text("""
        SELECT status FROM scheduled_tasks WHERE activity_id = :activity AND kind = 'label_finalise'
    """),
            {"activity": activity_id},
        )
        == "cancelled"
    )


def test_inv04_fifo_offer_accept_history_and_idempotent_replay(
    schedule: Schedule,
) -> None:
    first = schedule.join(1, "first")
    assert schedule.join(1, "first") == first
    next_up = schedule.join(2, "wait-1")
    Clock.current = NOW + timedelta(minutes=1)
    last = schedule.join(3, "wait-2")
    assert [first.status, next_up.status, last.status] == [
        "confirmed",
        "waitlisted",
        "waitlisted",
    ]
    reused = schedule.client.post(
        f"/api/v1/activities/{schedule.activities[1]}/rsvps",
        headers=schedule.headers(1, "first"),
        json={"version": 1},
    )
    assert reused.status_code == 422
    cancelled = schedule.client.post(
        f"/api/v1/rsvps/{first.id}/cancel",
        headers=schedule.headers(1),
        json={"version": 1},
    )
    assert cancelled.json()["status"] == "cancelled"
    invitation = schedule.conn.execute(
        text("""
        SELECT status, due_at FROM scheduled_tasks WHERE rsvp_id = :id
    """),
        {"id": next_up.id},
    ).one()
    assert invitation.status == "pending"
    assert invitation.due_at == Clock.current + timedelta(hours=2)
    path = f"/api/v1/rsvps/{next_up.id}/accept"
    denied = schedule.client.post(path, headers=schedule.headers(3, "accept"), json={"version": 2})
    assert denied.status_code == 404
    accepted = schedule.client.post(
        path, headers=schedule.headers(2, "accept"), json={"version": 2}
    )
    assert accepted.status_code == 200 and accepted.json()["status"] == "confirmed"
    assert (
        schedule.client.post(
            path,
            headers=schedule.headers(2, "accept"),
            json={"version": 2},
        ).json()
        == accepted.json()
    )
    assert (
        schedule.conn.execute(
            text("""
        SELECT status FROM scheduled_tasks WHERE rsvp_id = :id AND kind = 'offer_expiry'
    """),
            {"id": next_up.id},
        ).scalar_one()
        == "cancelled"
    )
    history = schedule.conn.execute(
        select(
            RsvpStatusHistory.from_status,
            RsvpStatusHistory.to_status,
        ).where(
            RsvpStatusHistory.rsvp_id == next_up.id,
        )
    ).all()
    assert len(history) == 3
    assert set(history) == {
        (None, "waitlisted"),
        ("waitlisted", "offered"),
        ("offered", "confirmed"),
    }
    # Reminder keys carry the activity schedule_version; the RSVP version has its own column.
    assert _reminder_states(schedule, next_up.id) == {f"{next_up.id}:t2_standard:1": "pending"}
    reminder_version = schedule.conn.execute(
        text("SELECT rsvp_version FROM scheduled_tasks WHERE rsvp_id = :id AND kind = :kind"),
        {"id": next_up.id, "kind": "t2_standard"},
    ).scalar_one()
    assert reminder_version == 3
    assert (
        schedule.conn.execute(
            text("""
        SELECT count(*) FROM outbox_events WHERE aggregate_id = :id
    """),
            {"id": next_up.id},
        ).scalar_one()
        == 3
    )


def test_inv05_expiry_releases_seat_and_stale_job_is_a_noop(schedule: Schedule) -> None:
    first = schedule.join(1, "first")
    next_up = schedule.join(2, "second")
    Clock.current = NOW + timedelta(minutes=1)
    last = schedule.join(3, "third")
    assert (
        schedule.client.post(
            f"/api/v1/rsvps/{first.id}/cancel",
            headers=schedule.headers(1),
            json={"version": 1},
        ).status_code
        == 200
    )
    Clock.current += timedelta(hours=2)
    result = schedule.client.post(
        f"/api/v1/rsvps/{next_up.id}/accept",
        headers=schedule.headers(2, "late"),
        json={"version": 2},
    )
    assert result.status_code == 409 and result.json()["error"]["code"] == "OFFER_EXPIRED"
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        for _ in range(2):
            service.expire(session, schedule.activities[0], next_up.id, 2, "test-expiry")
    assert (
        schedule.conn.execute(select(Rsvp.status).where(Rsvp.id == next_up.id)).scalar_one()
        == "expired"
    )
    assert (
        schedule.conn.execute(select(Rsvp.status).where(Rsvp.id == last.id)).scalar_one()
        == "offered"
    )


def test_event_failure_rolls_back_rsvp_history_and_receipt(
    schedule: Schedule,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail(*args: object) -> None:
        raise RuntimeError("Injected outbox write failure")

    with monkeypatch.context() as patch:
        patch.setattr(repository, "enqueue_update", fail)
        failure = schedule.client.post(
            f"/api/v1/activities/{schedule.activities[0]}/rsvps",
            headers=schedule.headers(1, "retry"),
            json={"version": 1},
        )
    assert failure.status_code == 500
    assert not schedule.conn.execute(
        select(Rsvp.id).where(
            Rsvp.activity_id == schedule.activities[0],
        )
    ).all()
    assert (
        schedule.conn.execute(
            text("""
        SELECT count(*) FROM rsvp_request_receipts WHERE user_id = :id
    """),
            {"id": schedule.users[1]},
        ).scalar_one()
        == 0
    )
    assert schedule.join(1, "retry").status == "confirmed"


def test_activity_edit_preserves_invariants_and_cancel_withdraws(
    schedule: Schedule,
) -> None:
    first = schedule.join(1, "first")
    second = schedule.join(2, "waiting")
    Clock.current += timedelta(minutes=1)
    third = schedule.join(3, "next")
    assert (
        schedule.client.post(
            f"/api/v1/rsvps/{first.id}/cancel",
            headers=schedule.headers(1),
            json={"version": 1},
        ).status_code
        == 200
    )
    path = f"/api/v1/activities/{schedule.activities[0]}"
    denied = schedule.client.patch(
        path,
        headers=schedule.headers(0),
        json={"version": 1, "waitlist_capacity": 0},
    )
    assert denied.status_code == 409
    assert denied.json()["error"]["code"] == "WAITLIST_FULL"
    assert (
        schedule.client.post(
            f"{path}/cancel",
            headers=schedule.headers(0),
            json={"version": 1},
        ).status_code
        == 200
    )
    rows = schedule.conn.execute(
        select(Rsvp.status).where(Rsvp.id.in_([second.id, third.id]))
    ).all()
    assert [row[0] for row in rows] == ["withdrawn", "withdrawn"]
    assert (
        schedule.conn.execute(
            text("""
        SELECT status FROM scheduled_tasks WHERE rsvp_id = :id
    """),
            {"id": second.id},
        ).scalar_one()
        == "cancelled"
    )


def test_offer_job_failure_rolls_back_cancel_and_promotion(
    schedule: Schedule,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    first = schedule.join(1, "first")
    waiting = schedule.join(2, "waiting")

    def fail(*args: object) -> None:
        raise RuntimeError("Injected scheduled task failure")

    path = f"/api/v1/rsvps/{first.id}/cancel"
    with monkeypatch.context() as patch:
        patch.setattr(repository, "schedule_expiry", fail)
        assert (
            schedule.client.post(
                path,
                headers=schedule.headers(1),
                json={"version": 1},
            ).status_code
            == 500
        )
    rows = schedule.conn.execute(
        select(Rsvp.id, Rsvp.status).where(Rsvp.id.in_([first.id, waiting.id]))
    ).all()
    assert {row.id: row.status for row in rows} == {first.id: "confirmed", waiting.id: "waitlisted"}
    assert (
        schedule.conn.execute(
            text("""
        SELECT count(*) FROM outbox_events WHERE aggregate_id = :id
    """),
            {"id": waiting.id},
        ).scalar_one()
        == 1
    )
    assert (
        schedule.client.post(path, headers=schedule.headers(1), json={"version": 1}).status_code
        == 200
    )


def test_capacity_increase_offers_seat_and_decreases_preserve_holds(schedule: Schedule) -> None:
    schedule.conn.execute(
        text("UPDATE activities SET min_players = 2, max_players = 2 WHERE id = :id"),
        {"id": schedule.activities[0]},
    )
    schedule.join(1, "first")
    schedule.join(2, "second")
    waiting = schedule.join(3, "waiting")
    activity = f"/api/v1/activities/{schedule.activities[0]}"
    owner = schedule.headers(0)
    assert (
        schedule.client.patch(
            activity, headers=owner, json={"version": 1, "max_players": 3}
        ).status_code
        == 200
    )
    blocked = schedule.client.patch(activity, headers=owner, json={"version": 2, "max_players": 2})
    assert (
        blocked.status_code == 409 and blocked.json()["error"]["code"] == "CAPACITY_BELOW_OCCUPIED"
    )
    accept = schedule.client.post(
        f"/api/v1/rsvps/{waiting.id}/accept",
        headers=schedule.headers(3, "accept"),
        json={"version": 2},
    )
    assert accept.status_code == 200 and accept.json()["status"] == "confirmed"
    blocked = schedule.client.patch(activity, headers=owner, json={"version": 2, "max_players": 2})
    assert (
        blocked.status_code == 409 and blocked.json()["error"]["code"] == "CAPACITY_BELOW_CONFIRMED"
    )


def test_w3_third_place_goes_to_existing_waitlist_before_a_new_arrival(
    schedule: Schedule,
) -> None:
    activity_id = schedule.activities[0]
    root = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    schedule.conn.execute(
        text(
            "UPDATE activities SET status = 'draft', min_players = 2, max_players = 2"
            " WHERE id = :id"
        ),
        {"id": activity_id},
    )
    published = schedule.client.post(
        f"{root}/publish", headers=owner, json={"version": 1, "host_plays": True}
    )
    assert published.status_code == 200, published.text
    assert published.json()["confirmed_count"] == 1
    assert schedule.join(1, "fill-second-place", version=2).status == "confirmed"
    waiting = schedule.join(2, "join-existing-waitlist", version=2)
    assert waiting.status == "waitlisted"

    expanded = schedule.client.patch(root, headers=owner, json={"version": 2, "max_players": 3})
    assert expanded.status_code == 200, expanded.text
    assert expanded.json()["max_players"] == 3
    held = schedule.conn.execute(
        select(Rsvp.status, Rsvp.version).where(Rsvp.id == waiting.id)
    ).one()
    assert held == ("offered", waiting.version + 1)
    assert schedule.join(3, "new-arrival-after-expansion", version=3).status == "waitlisted"
    accepted = schedule.client.post(
        f"/api/v1/rsvps/{waiting.id}/accept",
        headers=schedule.headers(2, "claim-third-place"),
        json={"version": waiting.version + 1},
    )
    assert accepted.status_code == 200 and accepted.json()["status"] == "confirmed"
    assert schedule.client.get(root, headers=owner).json()["confirmed_count"] == 3


def test_reschedule_withdraws_conflict_and_emits_reason(schedule: Schedule) -> None:
    def move(activity: int, version: int, starts: datetime) -> None:
        response = schedule.client.patch(
            f"/api/v1/activities/{schedule.activities[activity]}",
            headers=schedule.headers(0),
            json={
                "version": version,
                "starts_at": starts.isoformat(),
                "ends_at": (starts + timedelta(hours=1)).isoformat(),
            },
        )
        assert response.status_code == 200, response.text

    new_start = NOW + timedelta(hours=8)
    move(1, 1, new_start)
    first = schedule.join(1, "first")
    schedule.join(1, "separate", activity=1, version=2)
    move(0, 1, new_start)
    row = schedule.conn.execute(
        select(Rsvp.status, Rsvp.cancellation_reason, Rsvp.time_range).where(Rsvp.id == first.id)
    ).one()
    assert row.status == "withdrawn" and row.cancellation_reason == "time_changed"
    assert row.time_range.lower == new_start
    assert (
        schedule.conn.execute(
            text("""
        SELECT payload->>'reason' FROM outbox_events
        WHERE aggregate_id = :id AND payload->>'status' = 'withdrawn'
    """),
            {"id": first.id},
        ).scalar_one()
        == "time_changed"
    )


def test_reschedule_shortens_offer_and_replaces_expiry_job(schedule: Schedule) -> None:
    schedule.join(1, "first")
    waiting = schedule.join(2, "waiting")
    path = f"/api/v1/activities/{schedule.activities[0]}"
    owner = schedule.headers(0)
    assert (
        schedule.client.patch(
            path, headers=owner, json={"version": 1, "max_players": 2}
        ).status_code
        == 200
    )
    starts = NOW + timedelta(hours=1)
    assert (
        schedule.client.patch(
            path,
            headers=owner,
            json={
                "version": 2,
                "starts_at": starts.isoformat(),
                "ends_at": (starts + timedelta(hours=1)).isoformat(),
            },
        ).status_code
        == 200
    )
    deadline = starts - timedelta(minutes=15)
    assert (
        schedule.conn.execute(
            select(Rsvp.offer_expires_at).where(Rsvp.id == waiting.id)
        ).scalar_one()
        == deadline
    )
    scheduled = schedule.conn.execute(
        text("""
        SELECT status, due_at FROM scheduled_tasks WHERE rsvp_id = :id ORDER BY due_at
    """),
        {"id": waiting.id},
    ).all()
    assert [(row.status, row.due_at) for row in scheduled] == [
        ("pending", deadline),
        ("cancelled", NOW + timedelta(hours=2)),
    ]


def test_personal_rsvps_and_roster_respect_scope_and_cursor(schedule: Schedule) -> None:
    confirmed = schedule.join(1, "first")
    waiting = schedule.join(2, "waiting")
    mine = schedule.client.get("/api/v1/users/me/rsvps", headers=schedule.headers(1))
    assert mine.status_code == 200
    assert [item["id"] for item in mine.json()["items"]] == [str(confirmed.id)]
    assert mine.json()["items"][0]["activity_title"] == "Session"
    path = f"/api/v1/activities/{schedule.activities[0]}/rsvps"
    assert schedule.client.get(path, headers=schedule.headers(1)).status_code == 403
    owner = schedule.headers(0)
    first = schedule.client.get(path, headers=owner, params={"limit": 1}).json()
    second = schedule.client.get(
        path, headers=owner, params={"cursor": first["next_cursor"]}
    ).json()
    assert {row["id"] for row in first["items"] + second["items"]} == {
        str(confirmed.id),
        str(waiting.id),
    }
    assert all(
        row["display_name"] == "RSVP fixture" and "email" not in row for row in first["items"]
    )
    # Hosting is per activity: a member is not the host of this one.
    assert schedule.client.get(path, headers=schedule.headers(2)).status_code == 403


def test_cancelled_rsvp_rejoins_with_same_id_and_new_version(
    schedule: Schedule,
) -> None:
    original = schedule.join(1, "original")
    assert (
        schedule.client.post(
            f"/api/v1/rsvps/{original.id}/cancel",
            headers=schedule.headers(1),
            json={"version": original.version},
        ).status_code
        == 200
    )
    Clock.current += timedelta(minutes=1)
    rejoined = schedule.join(1, "rejoin")
    assert rejoined == RsvpViewFixture(original.id, "confirmed", 3)
    assert schedule.join(1, "original") == original
    assert (
        schedule.conn.execute(select(Rsvp.queued_at).where(Rsvp.id == original.id)).scalar_one()
        == Clock.current
    )


def test_inv03_time_conflict_returns_409_and_rolls_back_receipt(
    schedule: Schedule,
) -> None:
    schedule.join(1, "original")
    duplicate_time = schedule.client.post(
        f"/api/v1/activities/{schedule.activities[1]}/rsvps",
        headers=schedule.headers(1, "overlap"),
        json={"version": 1},
    )
    assert duplicate_time.status_code == 409
    assert duplicate_time.json()["error"]["code"] == "RSVP_TIME_CONFLICT"
    assert (
        schedule.conn.execute(
            text("""
        SELECT count(*) FROM rsvp_request_receipts WHERE user_id = :id AND key = 'overlap'
    """),
            {"id": schedule.users[1]},
        ).scalar_one()
        == 0
    )


def test_scheduled_dispatcher_expires_due_offer_once(
    schedule: Schedule,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    schedule.join(1, "first")
    waiting = schedule.join(2, "waiting")
    path = f"/api/v1/activities/{schedule.activities[0]}"
    assert (
        schedule.client.patch(
            path, headers=schedule.headers(0), json={"version": 1, "max_players": 2}
        ).status_code
        == 200
    )
    schedule.conn.execute(
        text("""
        CREATE TEMP TABLE scheduled_tasks (LIKE public.scheduled_tasks INCLUDING ALL)
    """)
    )
    schedule.conn.execute(
        text("""
        INSERT INTO pg_temp.scheduled_tasks SELECT * FROM public.scheduled_tasks WHERE rsvp_id=:id
    """),
        {"id": waiting.id},
    )
    Clock.current += timedelta(hours=2)
    monkeypatch.setattr(outbox_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(worker, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **_: outbox_service.dispatch(
            queue,
            consume,
            now=lambda: Clock.current,
        ),
    )
    assert worker.drain_scheduled() == 1
    assert (
        outbox_service.dispatch(
            Queue.SCHEDULED, lambda _: pytest.fail("Job replayed"), now=lambda: Clock.current
        )
        == 0
    )
    assert (
        schedule.conn.execute(select(Rsvp.status).where(Rsvp.id == waiting.id)).scalar_one()
        == "expired"
    )


def _reminder_states(schedule: Schedule, rsvp_id: UUID) -> dict[str, str]:
    rows = schedule.conn.execute(
        text("""
        SELECT idempotency_key, status FROM scheduled_tasks
        WHERE rsvp_id=:id AND kind IN ('t24_standard','t2_standard')
    """),
        {"id": rsvp_id},
    )
    return {row.idempotency_key: row.status for row in rows}


def _move(schedule: Schedule, version: int, starts: datetime, *, activity: int = 0) -> None:
    response = schedule.client.patch(
        f"/api/v1/activities/{schedule.activities[activity]}",
        headers=schedule.headers(0),
        json={
            "version": version,
            "starts_at": starts.isoformat(),
            "ends_at": (starts + timedelta(hours=1)).isoformat(),
        },
    )
    assert response.status_code == 200, response.text


@pytest.mark.parametrize(("hours", "offsets"), [(48, (24, 2)), (4, (2,)), (1, ())])
def test_standard_reminders_use_future_thresholds(
    schedule: Schedule,
    hours: int,
    offsets: tuple[int, ...],
) -> None:
    starts = NOW + timedelta(hours=hours)
    _move(schedule, 1, starts)
    booked = schedule.join(1, "confirmed", version=2)
    assert schedule.join(1, "confirmed", version=2) == booked
    rows = schedule.conn.execute(
        text("""
        SELECT kind, due_at, idempotency_key FROM scheduled_tasks WHERE rsvp_id=:id
    """),
        {"id": booked.id},
    ).all()
    # The fixture already starts at NOW + 4h; moving it there again keeps schedule_version 1.
    schedule_version = 1 if hours == 4 else 2
    assert {(row.kind, row.due_at, row.idempotency_key) for row in rows} == {
        (
            f"t{offset}_standard",
            starts - timedelta(hours=offset),
            f"{booked.id}:t{offset}_standard:{schedule_version}",
        )
        for offset in offsets
    }


@pytest.mark.parametrize("organiser_cancels", [False, True])
def test_inv07_reschedule_replaces_jobs_and_cancellation_revokes_them(
    schedule: Schedule,
    organiser_cancels: bool,
) -> None:
    _move(schedule, 1, NOW + timedelta(hours=40))
    booking = schedule.join(1, "join", version=2)
    _move(schedule, 2, NOW + timedelta(hours=48))
    expected = {
        f"{booking.id}:t{hours}_standard:{version}": status
        for hours in (24, 2)
        for version, status in ((2, "cancelled"), (3, "pending"))
    }
    assert _reminder_states(schedule, booking.id) == expected
    if organiser_cancels:
        path = f"/api/v1/activities/{schedule.activities[0]}/cancel"
        response = schedule.client.post(path, headers=schedule.headers(0), json={"version": 3})
    else:
        path = f"/api/v1/rsvps/{booking.id}/cancel"
        response = schedule.client.post(path, headers=schedule.headers(1), json={"version": 2})
    assert response.status_code == 200
    assert _reminder_states(schedule, booking.id) == dict.fromkeys(expected, "cancelled")


@pytest.mark.parametrize(
    ("outcome", "kind"),
    [
        ("sent", "t24_standard"),
        ("sent", "t2_standard"),
        ("cancelled", "t2_standard"),
        ("started", "t2_standard"),
        ("rescheduled", "t2_standard"),
    ],
)
def test_inv08_standard_reminder_worker_replays_and_checks_before_sending(
    schedule: Schedule,
    monkeypatch: pytest.MonkeyPatch,
    outcome: str,
    kind: str,
) -> None:
    for table in ("outbox_events", "scheduled_tasks"):
        schedule.conn.execute(
            text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)")
        )
    assert (
        schedule.client.post(
            "/api/v1/devices",
            headers=schedule.headers(1),
            json={"expo_token": f"ExpoPushToken[{uuid4().hex}]"},
        ).status_code
        == 200
    )
    if kind == "t24_standard":
        _move(schedule, 1, NOW + timedelta(hours=26))
    booking = schedule.join(1, "join", version=2 if kind == "t24_standard" else 1)
    job = schedule.conn.scalar(
        text("SELECT id FROM scheduled_tasks WHERE rsvp_id=:id AND kind=:kind"),
        {"id": booking.id, "kind": kind},
    )
    assert isinstance(job, UUID)
    monkeypatch.setattr(outbox_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(notifications_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(notifications_service, "datetime", Clock)
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **options: outbox_service.dispatch(
            queue,
            consume,
            now=lambda: Clock.current,
            **options,
        ),
    )
    assert worker.drain_scheduled() == 0
    Clock.current += timedelta(hours=2)
    assert worker.drain_scheduled() == 1
    scheduled_for = schedule.conn.scalar(
        text("SELECT schedule_version FROM activities WHERE id = :id"),
        {"id": schedule.activities[0]},
    )
    assert isinstance(scheduled_for, int)
    notifications_service.enqueue_reminder(
        job,
        schedule.activities[0],
        booking.id,
        1,
        kind,
        "replay",
        schedule_version=scheduled_for,
    )
    # The push rows only: the email and in-app rows are covered in test_notification_channels.
    statement = select(Notification.status, Notification.rsvp_version).where(
        Notification.rsvp_id == booking.id,
        Notification.kind == kind,
        Notification.channel == "push",
    )
    assert schedule.conn.execute(statement).one() == ("queued", 1)
    if outcome == "cancelled":
        assert (
            schedule.client.post(
                f"/api/v1/rsvps/{booking.id}/cancel",
                headers=schedule.headers(1),
                json={"version": 1},
            ).status_code
            == 200
        )
    elif outcome == "rescheduled":
        _move(schedule, 1, NOW + timedelta(hours=7))
        notifications_service.enqueue_reminder(
            job,
            schedule.activities[0],
            booking.id,
            1,
            kind,
            "stale",
            schedule_version=scheduled_for,
        )
    elif outcome == "started":
        Clock.current += timedelta(hours=2)

    calls = _push_spy(monkeypatch)
    assert worker.drain_push() == 1
    assert worker.drain_push() == 0
    assert calls == ([kind] if outcome == "sent" else [])
    assert schedule.conn.execute(statement).one() == (
        "submitted" if outcome == "sent" else "cancelled",
        1,
    )


def test_cookie_rsvp_requires_csrf(schedule: Schedule, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    get_settings.cache_clear()
    response = Response()
    access = issue_access_token(schedule.users[1], schedule.secret, datetime.now(UTC))
    set_session(response, access, token_urlsafe(32), 900, schedule.secret)
    for cookie in response.headers.getlist("set-cookie"):
        name, value = cookie.split(";", 1)[0].split("=", 1)
        schedule.client.cookies.set(name, value)
    path = f"/api/v1/activities/{schedule.activities[0]}/rsvps"
    try:
        headers = {"Idempotency-Key": "browser", "Origin": ORIGIN}
        assert schedule.client.post(path, headers=headers, json={"version": 1}).status_code == 403
        headers[CSRF_HEADER] = schedule.client.cookies[CSRF_COOKIE]
        assert schedule.client.post(path, headers=headers, json={"version": 1}).status_code == 201
    finally:
        monkeypatch.delenv("WEB_ORIGIN")
        get_settings.cache_clear()


def _second_venue(schedule: Schedule) -> UUID:
    venue_id = uuid4()
    with (
        Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        session.add(
            Venue(
                id=venue_id,
                name="Second venue",
                address="Second address",
                # Venue ids are accepted only from someone who can see the address (T-W3.01).
                created_by=schedule.users[0],
                area_id=session.scalars(
                    select(Region.id).where(Region.code == "my-kl-city-centre")
                ).one(),
                location="SRID=4326;POINT(0 0)",
            )
        )
    return venue_id


def _patch(schedule: Schedule, body: dict[str, object]) -> None:
    response = schedule.client.patch(
        f"/api/v1/activities/{schedule.activities[0]}", headers=schedule.headers(0), json=body
    )
    assert response.status_code == 200, response.text


def _schedule_version(schedule: Schedule) -> int:
    return schedule.conn.execute(
        select(Activity.schedule_version).where(Activity.id == schedule.activities[0])
    ).scalar_one()


def _reminder_rows(schedule: Schedule, rsvp_id: UUID) -> dict[str, tuple[str, int]]:
    rows = schedule.conn.execute(
        text("""
        SELECT idempotency_key, status, rsvp_version FROM scheduled_tasks
        WHERE rsvp_id = :id AND kind IN ('t24_standard', 't2_standard')
    """),
        {"id": rsvp_id},
    )
    return {row.idempotency_key: (row.status, row.rsvp_version) for row in rows}


def _push_spy(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The kinds handed to Expo, in order: two kinds can share a text, so the text is the kind."""
    calls: list[str] = []

    def send(_token: str, *, body: str, ttl: int) -> str:
        assert ttl > 0
        calls.append(body)
        return "reminder-fixture-ticket"

    monkeypatch.setattr(templates, "push_text", lambda kind, _locale: kind)
    monkeypatch.setattr(expo_push, "send", send)
    return calls


def _push_worker(schedule: Schedule, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Route the scheduled and push workers to the test connection; return the sent kinds."""
    for table in ("outbox_events", "scheduled_tasks"):
        schedule.conn.execute(
            text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)")
        )
    assert (
        schedule.client.post(
            "/api/v1/devices",
            headers=schedule.headers(1),
            json={"expo_token": f"ExpoPushToken[{uuid4().hex}]"},
        ).status_code
        == 200
    )
    monkeypatch.setattr(outbox_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(notifications_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(notifications_service, "datetime", Clock)
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **options: outbox_service.dispatch(
            queue, consume, now=lambda: Clock.current, **options
        ),
    )
    calls = _push_spy(monkeypatch)
    return calls


def _run_workers(at: datetime) -> tuple[int, int]:
    Clock.current = at
    scheduled = worker.drain_scheduled()
    return scheduled, worker.drain_push()


def test_schedule_version_bumps_only_on_time_or_venue_change(schedule: Schedule) -> None:
    starts = NOW + timedelta(hours=48)
    _move(schedule, 1, starts)
    assert _schedule_version(schedule) == 2
    booking = schedule.join(1, "join", version=2)
    _patch(schedule, {"version": 2, "title": "Renamed session"})
    assert _schedule_version(schedule) == 2
    _patch(schedule, {"version": 3, "max_players": 2})
    assert _schedule_version(schedule) == 2
    assert _reminder_rows(schedule, booking.id) == {
        f"{booking.id}:t24_standard:2": ("pending", 1),
        f"{booking.id}:t2_standard:2": ("pending", 1),
    }
    _patch(schedule, {"version": 4, "venue_id": str(_second_venue(schedule))})
    assert _schedule_version(schedule) == 3
    # A venue change moves reminders to the new key without touching the RSVP version.
    assert _reminder_rows(schedule, booking.id) == {
        f"{booking.id}:t24_standard:2": ("cancelled", 1),
        f"{booking.id}:t2_standard:2": ("cancelled", 1),
        f"{booking.id}:t24_standard:3": ("pending", 1),
        f"{booking.id}:t2_standard:3": ("pending", 1),
    }
    assert schedule.conn.scalar(select(Rsvp.version).where(Rsvp.id == booking.id)) == 1

    def venue_events() -> list[str]:
        return list(
            schedule.conn.scalars(
                text(
                    "SELECT payload->>'rsvp_id' FROM outbox_events"
                    " WHERE event_type = 'rsvp.updated' AND payload->>'reason' = 'venue_changed'"
                    " ORDER BY idempotency_key"
                )
            )
        )

    # Everyone holding a place or a waitlist spot is told, once, without a new RSVP version.
    assert str(booking.id) in venue_events()
    before = venue_events()
    _move(schedule, 5, starts + timedelta(hours=1))
    assert _schedule_version(schedule) == 4
    assert venue_events() == before


def test_a_hosts_own_changes_are_pushed_to_the_guest_and_not_to_the_host(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Through the real edit, publish and cancel endpoints, for a host who also plays."""
    activity = f"/api/v1/activities/{schedule.activities[0]}"
    schedule.conn.execute(
        text(
            "UPDATE activities SET status = 'draft', min_players = 2, max_players = 3"
            " WHERE id = :id"
        ),
        {"id": schedule.activities[0]},
    )
    published = schedule.client.post(
        f"{activity}/publish", headers=schedule.headers(0), json={"version": 1, "host_plays": True}
    )
    assert published.status_code == 200, published.text
    _push_worker(schedule, monkeypatch)
    for actor in (0, 1):
        token = f"ExpoPushToken[{uuid4().hex}]"
        assert (
            schedule.client.post(
                "/api/v1/devices", headers=schedule.headers(actor), json={"expo_token": token}
            ).status_code
            == 200
        )
    schedule.join(1, "guest", version=2)
    monkeypatch.setattr(worker, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(worker, "publish_activity_event", lambda _claim: None)

    def told(kind: str) -> dict[int, list[str]]:
        while worker.drain_outbox():
            pass
        rows = schedule.conn.execute(
            select(Notification.user_id, Notification.channel).where(
                Notification.activity_id == schedule.activities[0], Notification.kind == kind
            )
        ).all()
        return {
            actor: sorted(channel for user, channel in rows if user == schedule.users[actor])
            for actor in (0, 1)
        }

    # The guest has two phones: the one `_push_worker` registered, and this test's.
    everyone = {0: ["in_app"], 1: ["in_app", "push", "push"]}
    _move(schedule, 2, NOW + timedelta(hours=30))
    assert told("rsvp_changed") == everyone
    _patch(schedule, {"version": 3, "venue_id": str(_second_venue(schedule))})
    assert told("venue_changed") == everyone
    cancelled = schedule.client.post(
        f"{activity}/cancel", headers=schedule.headers(0), json={"version": 4}
    )
    assert cancelled.status_code == 200, cancelled.text
    assert told("activity_cancelled") == everyone


def test_reschedule_cancels_old_reminders_and_sends_each_once(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _push_worker(schedule, monkeypatch)
    _move(schedule, 1, NOW + timedelta(hours=30))
    booking = schedule.join(1, "join", version=2)
    _move(schedule, 2, NOW + timedelta(hours=31))
    assert _reminder_rows(schedule, booking.id) == {
        f"{booking.id}:t24_standard:2": ("cancelled", 1),
        f"{booking.id}:t2_standard:2": ("cancelled", 1),
        f"{booking.id}:t24_standard:3": ("pending", 2),
        f"{booking.id}:t2_standard:3": ("pending", 2),
    }
    assert _run_workers(NOW + timedelta(hours=6)) == (0, 0)  # old T-24h due time
    assert _run_workers(NOW + timedelta(hours=7)) == (1, 1)
    assert _run_workers(NOW + timedelta(hours=28)) == (0, 0)  # old T-2h due time
    assert _run_workers(NOW + timedelta(hours=29)) == (1, 1)
    assert _run_workers(NOW + timedelta(hours=30, minutes=59)) == (0, 0)
    assert calls == ["t24_standard", "t2_standard"]
    assert {key: status for key, (status, _) in _reminder_rows(schedule, booking.id).items()} == {
        f"{booking.id}:t24_standard:2": "cancelled",
        f"{booking.id}:t2_standard:2": "cancelled",
        f"{booking.id}:t24_standard:3": "succeeded",
        f"{booking.id}:t2_standard:3": "succeeded",
    }


def test_rejoin_revives_cancelled_reminder_and_never_resends_sent_one(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _push_worker(schedule, monkeypatch)
    _move(schedule, 1, NOW + timedelta(hours=30))
    booking = schedule.join(1, "join", version=2)
    t2_key = f"{booking.id}:t2_standard:2"
    t2_id = schedule.conn.scalar(
        text("SELECT id FROM scheduled_tasks WHERE idempotency_key = :key"), {"key": t2_key}
    )
    assert _run_workers(NOW + timedelta(hours=6)) == (1, 1)
    assert calls == ["t24_standard"]
    cancelled = schedule.client.post(
        f"/api/v1/rsvps/{booking.id}/cancel", headers=schedule.headers(1), json={"version": 1}
    )
    assert cancelled.status_code == 200
    assert _reminder_rows(schedule, booking.id) == {
        f"{booking.id}:t24_standard:2": ("succeeded", 1),
        t2_key: ("cancelled", 1),
    }
    rejoined = schedule.join(1, "rejoin", version=2)
    assert (rejoined.id, rejoined.status, rejoined.version) == (booking.id, "confirmed", 3)
    # T-24h (due exactly now) hits a succeeded task and stays as it was; T-2h is revived in place.
    assert _reminder_rows(schedule, booking.id) == {
        f"{booking.id}:t24_standard:2": ("succeeded", 1),
        t2_key: ("pending", 3),
    }
    revived = schedule.conn.execute(
        text("""
        SELECT id, attempts, last_error, locked_until, next_attempt_at, processed_at
        FROM scheduled_tasks WHERE idempotency_key = :key
    """),
        {"key": t2_key},
    ).one()
    assert tuple(revived) == (t2_id, 0, None, None, None, None)
    assert _run_workers(NOW + timedelta(hours=28)) == (1, 1)
    assert _run_workers(NOW + timedelta(hours=29, minutes=59)) == (0, 0)
    assert calls == ["t24_standard", "t2_standard"]
    sent = schedule.conn.execute(
        select(Notification.kind, Notification.rsvp_version, Notification.status).where(
            Notification.rsvp_id == booking.id, Notification.channel == "push"
        )
    ).all()
    assert sorted(tuple(row) for row in sent) == [
        ("t24_standard", 1, "submitted"),
        ("t2_standard", 3, "submitted"),
    ]


@pytest.mark.parametrize(
    ("status", "updated"),
    [
        ("cancelled", True),
        ("pending", True),
        ("retry_pending", True),
        ("processing", False),
        ("succeeded", False),
        ("failed", False),
    ],
)
def test_reminder_key_conflict_rules(schedule: Schedule, status: str, updated: bool) -> None:
    booking = schedule.join(1, "join")
    key = f"{booking.id}:t2_standard:1"
    marker = NOW - timedelta(minutes=5)
    schedule.conn.execute(
        text("""
        UPDATE scheduled_tasks SET status = :status, attempts = 2, last_error = 'boom',
            locked_until = :marker, next_attempt_at = :marker, processed_at = :marker,
            due_at = :marker
        WHERE idempotency_key = :key
    """),
        {"status": status, "marker": marker, "key": key},
    )
    with (
        Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        rsvp = session.get_one(Rsvp, booking.id)
        rsvp.version = 7
        repository.schedule_reminders(session, rsvp, 1, NOW)
    row = schedule.conn.execute(
        text("""
        SELECT status, attempts, last_error, locked_until, next_attempt_at, processed_at,
            due_at, rsvp_version
        FROM scheduled_tasks WHERE idempotency_key = :key
    """),
        {"key": key},
    ).one()
    due = NOW + timedelta(hours=2)
    expected: tuple[object, ...]
    if status == "cancelled":
        expected = ("pending", 0, None, None, None, None, due, 7)
    elif updated:
        expected = (status, 2, "boom", marker, marker, marker, due, 7)
    else:
        expected = (status, 2, "boom", marker, marker, marker, marker, 1)
    assert tuple(row) == expected


def test_label_finalise_follows_schedule_version(schedule: Schedule) -> None:
    schedule.conn.execute(
        text("CREATE TEMP TABLE scheduled_tasks (LIKE public.scheduled_tasks INCLUDING ALL)")
    )
    activity_id = schedule.activities[0]
    with (
        Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        attendance_repository.schedule_task(
            session, activity_id, "label_finalise", 1, NOW + timedelta(hours=29)
        )

    def tasks() -> list[tuple[str, str]]:
        rows = schedule.conn.execute(
            text("""
            SELECT idempotency_key, status FROM scheduled_tasks
            WHERE kind = 'label_finalise' ORDER BY idempotency_key
        """)
        )
        return [(row.idempotency_key, row.status) for row in rows]

    _patch(schedule, {"version": 1, "venue_id": str(_second_venue(schedule))})
    assert _schedule_version(schedule) == 2
    assert tasks() == [
        (f"{activity_id}:label_finalise:v1", "cancelled"),
        (f"{activity_id}:label_finalise:v2", "pending"),
    ]
    _move(schedule, 2, NOW + timedelta(hours=6))
    assert _schedule_version(schedule) == 3
    assert tasks() == [
        (f"{activity_id}:label_finalise:v1", "cancelled"),
        (f"{activity_id}:label_finalise:v2", "cancelled"),
        (f"{activity_id}:label_finalise:v3", "pending"),
    ]
    unfinished = schedule.conn.execute(
        text("""
        SELECT count(*) FROM scheduled_tasks WHERE kind = 'label_finalise'
            AND status IN ('pending', 'retry_pending', 'processing')
    """)
    ).scalar_one()
    assert unfinished == 1


def _attendance_worker(schedule: Schedule, monkeypatch: pytest.MonkeyPatch) -> None:
    _push_worker(schedule, monkeypatch)
    monkeypatch.setattr(worker, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(attendance_service, "datetime", Clock)


def _host_reminders(schedule: Schedule) -> list[str]:
    """The reminders to confirm attendance made so far: only for the host, and only in the app."""
    rows = schedule.conn.execute(
        select(Notification.kind, Notification.user_id, Notification.channel)
        .where(
            Notification.activity_id == schedule.activities[0],
            Notification.kind.in_(("verify_reminder", "verify_last_call")),
        )
        .order_by(Notification.kind.desc())
    ).all()
    assert {(row.user_id, row.channel) for row in rows} <= {(schedule.users[0], "in_app")}
    return [row.kind for row in rows]


def _reminders_at(schedule: Schedule, at: datetime) -> list[str]:
    _run_workers(at)
    _run_workers(at)
    return _host_reminders(schedule)


def test_the_host_is_reminded_to_confirm_attendance_at_the_end_and_before_the_deadline(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    _attendance_worker(schedule, monkeypatch)
    _move(schedule, 1, NOW + timedelta(hours=6))
    schedule.join(1, "guest", version=2)
    end = NOW + timedelta(hours=7)
    activity_id = schedule.activities[0]
    tasks = schedule.conn.execute(
        text("""
        SELECT idempotency_key, due_at FROM scheduled_tasks
        WHERE activity_id = :id AND rsvp_id IS NULL
    """),
        {"id": activity_id},
    )
    assert {row.idempotency_key: row.due_at for row in tasks} == {
        f"{activity_id}:verify_reminder:v2": end,
        f"{activity_id}:verify_last_call:v2": end + timedelta(hours=20),
        f"{activity_id}:label_finalise:v2": end + timedelta(hours=24),
    }

    assert _reminders_at(schedule, end - timedelta(seconds=1)) == []
    assert _reminders_at(schedule, end) == ["verify_reminder"]
    assert _reminders_at(schedule, end + timedelta(hours=19, minutes=59)) == ["verify_reminder"]
    both = ["verify_reminder", "verify_last_call"]
    assert _reminders_at(schedule, end + timedelta(hours=20)) == both
    assert _reminders_at(schedule, end + timedelta(hours=24)) == both

    inbox = schedule.client.get("/api/v1/notifications", headers=schedule.headers(0)).json()
    assert {item["kind"] for item in inbox["items"]} == set(both)
    assert {item["activity"]["id"] for item in inbox["items"]} == {str(activity_id)}
    assert inbox["unread_count"] == 2


def test_the_host_is_not_reminded_once_nobody_is_left_to_confirm(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    _attendance_worker(schedule, monkeypatch)
    _move(schedule, 1, NOW + timedelta(hours=6))
    end = NOW + timedelta(hours=7)
    # Nobody has joined yet.
    Clock.current = end
    assert (
        attendance_service.host_to_remind(
            Session(bind=schedule.conn, join_transaction_mode="create_savepoint"),
            schedule.activities[0],
            schedule_version=2,
        )
        is None
    )
    Clock.current = NOW
    schedule.join(1, "guest", version=2)
    assert _reminders_at(schedule, end) == ["verify_reminder"]
    confirmed = schedule.client.put(
        f"/api/v1/activities/{schedule.activities[0]}/attendance",
        headers=schedule.headers(0),
        json={"action": "mark_remaining_present", "activity_version": 2},
    )
    assert confirmed.json() == {"updated": 1}
    assert _reminders_at(schedule, end + timedelta(hours=20)) == ["verify_reminder"]


def test_reminders_to_confirm_attendance_follow_the_schedule(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    _attendance_worker(schedule, monkeypatch)
    _move(schedule, 1, NOW + timedelta(hours=6))
    schedule.join(1, "guest", version=2)
    _move(schedule, 2, NOW + timedelta(hours=8))
    end = NOW + timedelta(hours=9)
    assert _reminders_at(schedule, NOW + timedelta(hours=7)) == []
    assert _reminders_at(schedule, end) == ["verify_reminder"]

    # A new venue after the end moves the tasks to a new key; the first reminder is not repeated.
    _patch(schedule, {"version": 3, "venue_id": str(_second_venue(schedule))})
    assert _schedule_version(schedule) == 4
    assert _reminders_at(schedule, end + timedelta(hours=1)) == ["verify_reminder"]

    cancelled = schedule.client.post(
        f"/api/v1/activities/{schedule.activities[0]}/cancel",
        headers=schedule.headers(0),
        json={"version": 4, "reason": "Nobody came", "no_activity_held": True},
    )
    assert cancelled.status_code == 200, cancelled.text
    assert _reminders_at(schedule, end + timedelta(hours=20)) == ["verify_reminder"]
    unfinished = schedule.conn.execute(
        text("""
        SELECT count(*) FROM scheduled_tasks WHERE activity_id = :id AND rsvp_id IS NULL
            AND status IN ('pending', 'retry_pending', 'processing')
    """),
        {"id": schedule.activities[0]},
    ).scalar_one()
    assert unfinished == 0


def test_cancellation_reason_is_for_signed_in_detail_only(schedule: Schedule) -> None:
    activity_id = schedule.activities[0]
    activity = f"/api/v1/activities/{activity_id}"
    booking = schedule.join(1, "former")
    assert (
        schedule.client.post(
            f"/api/v1/rsvps/{booking.id}/cancel",
            headers=schedule.headers(1),
            json={"version": booking.version},
        ).status_code
        == 200
    )
    reason = "Court closed for repairs"
    cancelled = schedule.client.post(
        f"{activity}/cancel", headers=schedule.headers(0), json={"version": 1, "reason": reason}
    )
    assert cancelled.status_code == 200
    assert (
        schedule.client.get(activity, headers=schedule.headers(1)).json()["cancellation_reason"]
        == reason
    )
    assert schedule.client.get(activity, headers=schedule.headers(2)).status_code == 404
    assert schedule.client.get(activity).status_code == 401
    assert (
        reason
        not in schedule.client.get("/api/v1/activities?mine=true", headers=schedule.headers(0)).text
    )
    with (
        Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        projected = activity_service.activity_views(
            session, schedule.users[1], [activity_id], app.state.activity_rsvp_hooks
        )
        assert projected[0].cancellation_reason is None
    assert (
        schedule.conn.scalar(
            select(Activity.cancelled_after_start).where(Activity.id == activity_id)
        )
        is False
    )
    assert (
        schedule.conn.scalar(
            text("SELECT count(*) FROM outbox_events WHERE payload::text LIKE :reason"),
            {"reason": f"%{reason}%"},
        )
        == 0
    )


@pytest.mark.parametrize("offset", [timedelta(hours=4), timedelta(hours=10)])
def test_cancellation_after_start_requires_declaration_and_records_outcome(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch, offset: timedelta
) -> None:
    monkeypatch.setattr(attendance_service, "datetime", Clock)
    activity_id = schedule.activities[0]
    url = f"/api/v1/activities/{activity_id}/cancel"
    owner = schedule.headers(0)
    schedule.join(1, "cancel-late")
    Clock.current = NOW + offset
    assert schedule.client.post(url, headers=owner, json={"version": 1}).status_code == 422
    assert (
        schedule.client.post(
            url, headers=owner, json={"version": 1, "reason": "Closed", "no_activity_held": True}
        ).status_code
        == 200
    )
    assert (
        schedule.conn.scalar(
            select(Activity.cancelled_after_start).where(Activity.id == activity_id)
        )
        is True
    )


@pytest.mark.parametrize("evidence", [True, False])
def test_cancellation_rejected_after_checkin_or_at_deadline(
    schedule: Schedule, evidence: bool
) -> None:
    activity_id = schedule.activities[0]
    booking = schedule.join(1, "checkin")
    if evidence:
        schedule.conn.execute(
            insert(AttendanceEvent).values(
                id=uuid4(),
                rsvp_id=booking.id,
                event_type="checkin_qr",
                recorded_at=NOW + timedelta(hours=4),
            )
        )
    Clock.current = NOW + timedelta(hours=5 if evidence else 29)
    rejected = schedule.client.post(
        f"/api/v1/activities/{activity_id}/cancel",
        headers=schedule.headers(0),
        json={"version": 1, "reason": "Not held", "no_activity_held": True},
    )
    assert rejected.status_code == 409
    assert rejected.json()["error"]["code"] == "ACTIVITY_CANCELLATION_NOT_ALLOWED"


def test_fee_cannot_increase_after_a_participant_confirms(schedule: Schedule) -> None:
    url = f"/api/v1/activities/{schedule.activities[0]}"
    owner = schedule.headers(0)
    assert (
        schedule.client.patch(
            url,
            headers=owner,
            json={
                "version": 1,
                "fee_minor_units": 1000,
            },
        ).status_code
        == 200
    )
    booking = schedule.join(1, "paid", version=2)
    for value in (1000, 500):
        activity = schedule.client.get(url, headers=owner).json()
        assert (
            schedule.client.patch(
                url,
                headers=owner,
                json={
                    "version": activity["version"],
                    "fee_minor_units": value,
                },
            ).status_code
            == 200
        )
    assert (
        schedule.client.post(
            f"/api/v1/rsvps/{booking.id}/cancel",
            headers=schedule.headers(1),
            json={"version": booking.version},
        ).status_code
        == 200
    )
    rejected = schedule.client.patch(
        url, headers=owner, json={"version": 4, "fee_minor_units": 600}
    )
    assert rejected.status_code == 422
    assert rejected.json()["error"]["code"] == "ACTIVITY_FEE_INCREASE"


def test_host_removal_is_pre_start_and_blocks_rejoin(schedule: Schedule) -> None:
    activity_id = schedule.activities[0]
    url = f"/api/v1/activities/{activity_id}/rsvps"
    removed = schedule.join(1, "remove")
    waiting = schedule.join(2, "wait")
    owner = schedule.headers(0)
    assert (
        schedule.client.post(
            f"{url}/{removed.id}/remove",
            headers=schedule.headers(2),
            json={"version": removed.version},
        ).status_code
        == 403
    )
    result = schedule.client.post(
        f"{url}/{removed.id}/remove", headers=owner, json={"version": removed.version}
    )
    assert result.status_code == 200
    assert result.json()["status"] == "withdrawn"
    assert (
        schedule.conn.scalar(select(Rsvp.cancellation_reason).where(Rsvp.id == removed.id))
        == "removed_by_host"
    )
    rejected = schedule.client.post(
        url, headers=schedule.headers(1, "rejoin-removed"), json={"version": 1}
    )
    assert rejected.json()["error"]["code"] == "RSVP_BLOCKED_BY_ORGANISER"
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        assert removed.id not in {
            row.id for row in service.attendance_bookings(session, activity_id)
        }
    Clock.current = NOW + timedelta(hours=4)
    assert (
        schedule.client.post(
            f"{url}/{waiting.id}/remove", headers=owner, json={"version": waiting.version + 1}
        ).status_code
        == 409
    )


def test_inv26_host_seat_counts_but_cannot_receive_attendance(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(attendance_service, "datetime", Clock)
    activity_id = schedule.activities[0]
    activity = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    assert (
        schedule.client.patch(
            activity, headers=owner, json={"version": 1, "max_players": 2}
        ).status_code
        == 200
    )
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        with session.begin():
            current = activity_service.lock_for_rsvp(session, activity_id)
            service.reserve_host_seat(session, current, schedule.users[0], NOW, "host-seat")
        host_rsvp = session.scalar(
            select(Rsvp.id).where(
                Rsvp.activity_id == activity_id,
                Rsvp.is_organiser.is_(True),
            )
        )
    guest = schedule.join(1, "guest", version=2)
    assert schedule.client.get(activity, headers=owner).json()["confirmed_count"] == 2
    Clock.current = NOW + timedelta(hours=5)
    roster = schedule.client.get(f"{activity}/attendance?limit=1", headers=owner).json()
    assert [row["rsvp_id"] for row in roster["items"]] == [str(guest.id)]
    assert roster["next_cursor"] is None
    result = schedule.client.put(
        f"{activity}/attendance",
        headers=owner,
        json={
            "action": "verify",
            "activity_version": 2,
            "rsvp_id": str(host_rsvp),
            "label_version": 0,
            "label": "attended",
        },
    )
    assert result.status_code == 404
    assert schedule.client.put(
        f"{activity}/attendance",
        headers=owner,
        json={
            "action": "mark_remaining_present",
            "activity_version": 2,
        },
    ).json() == {"updated": 1}
    assert (
        schedule.conn.scalar(
            select(AttendanceLabel.id).where(
                AttendanceLabel.rsvp_id == host_rsvp,
            )
        )
        is None
    )


def test_inv20_invite_visibility_by_id_slug_and_direct_join(schedule: Schedule) -> None:
    activity_id = schedule.activities[0]
    owner = schedule.headers(0)
    visitor = schedule.headers(1)
    url = f"/api/v1/activities/{activity_id}"
    schedule.conn.execute(
        text("UPDATE activities SET visibility = 'invite_only' WHERE id = :id"), {"id": activity_id}
    )
    slug = schedule.client.get(url, headers=owner).json()["public_slug"]
    by_slug = f"/api/v1/activities/{slug}"
    for path in (url, by_slug):
        denied = schedule.client.get(path, headers=visitor)
        assert denied.status_code == 404
        assert denied.json()["error"]["code"] == "ACTIVITY_NOT_FOUND"
        result = schedule.client.post(
            f"{path}/rsvps", headers=schedule.headers(1, "hidden"), json={"version": 1}
        )
        assert result.status_code == 404
        assert (
            schedule.client.post(
                f"{path}/invites/redeem", headers=visitor, json={"token": "wrong"}
            ).status_code
            == 404
        )
    absent = f"/api/v1/activities/{uuid4()}"
    for target in (url, by_slug, absent):
        for payload in ({}, {"token": "unknown"}):
            missing = schedule.client.post(
                f"{target}/invites/redeem", headers=visitor, json=payload
            )
            assert missing.status_code == 404
            assert missing.json()["error"]["code"] == "ACTIVITY_NOT_FOUND"
    assert schedule.client.get(f"{url}/attendance", headers=visitor).status_code == 404
    assert schedule.client.get(f"{url}/rsvps", headers=visitor).status_code == 404
    assert schedule.client.get(f"{url}/invites", headers=visitor).status_code == 404
    created = schedule.client.post(f"{url}/invites", headers=owner, json={"max_uses": 2})
    assert created.status_code == 201, created.text
    token = created.json()["token"]
    invite_id = created.json()["id"]
    assert created.json()["expires_at"].startswith("2030-01-01T08:00:00")
    invitations = schedule.client.get(f"{url}/invites", headers=owner).json()
    assert "token" not in invitations["items"][0]
    for path in (url, by_slug):
        preview = schedule.client.post(
            f"{path}/invites/redeem", headers=visitor, json={"token": token}
        )
        assert preview.status_code == 200
        assert preview.json()["venue"]["address"] is None
        assert preview.json()["venue"]["maps_url"] is None
        assert preview.json()["viewer"]["actions"] == ["join"]
    assert schedule.client.get(f"{url}/invites", headers=owner).json()["items"][0]["use_count"] == 0
    joined = schedule.client.post(
        f"{by_slug}/rsvps",
        headers=schedule.headers(1, "invited"),
        json={"version": 1, "invite_token": token},
    )
    assert joined.status_code == 201, joined.text
    waitlisted = schedule.client.post(
        f"{url}/rsvps",
        headers=schedule.headers(2, "invited-wait"),
        json={"version": 1, "invite_token": token},
    )
    assert waitlisted.status_code == 201
    wait_detail = schedule.client.get(url, headers=schedule.headers(2)).json()
    assert wait_detail["viewer"]["role"] == "waitlisted"
    assert wait_detail["venue"]["address"] is None
    assert schedule.client.get(f"{url}/invites", headers=visitor).status_code == 403

    assert (
        schedule.client.post(
            f"{url}/invites/redeem", headers=schedule.headers(3), json={"token": token}
        ).status_code
        == 404
    )
    assert schedule.client.delete(f"{url}/invites/{invite_id}", headers=owner).status_code == 204
    replay = schedule.client.post(
        f"{by_slug}/rsvps",
        headers=schedule.headers(1, "invited"),
        json={"version": 1, "invite_token": token},
    )
    assert replay.status_code == 201
    assert replay.json() == joined.json()
    assert (
        schedule.client.get(by_slug, headers=visitor).json()["venue"]["address"] == "Test address"
    )
    expired = schedule.client.post(f"{url}/invites/redeem", headers=visitor, json={"token": token})
    assert expired.json()["error"]["code"] == "INVITE_REVOKED"
    assert (
        schedule.client.post(
            f"{url}/invites/redeem", headers=schedule.headers(3), json={"token": token}
        ).status_code
        == 404
    )


def test_published_visibility_cannot_narrow_and_drafts_can_change(schedule: Schedule) -> None:
    activity_id = schedule.activities[0]
    url = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    schedule.conn.execute(
        text(
            "UPDATE activities SET status = 'draft', min_players = 2, max_players = 2"
            " WHERE id = :id"
        ),
        {"id": activity_id},
    )
    for version, visibility in enumerate(("unlisted", "public", "invite_only"), 1):
        changed = schedule.client.patch(
            url, headers=owner, json={"version": version, "visibility": visibility}
        )
        assert changed.status_code == 200
        assert changed.json()["visibility"] == visibility
    assert (
        schedule.client.post(f"{url}/publish", headers=owner, json={"version": 4}).status_code
        == 200
    )
    assert (
        schedule.client.patch(
            url, headers=owner, json={"version": 5, "visibility": "unlisted"}
        ).status_code
        == 200
    )
    assert schedule.client.get(url, headers=schedule.headers(1)).status_code == 200
    narrowed = schedule.client.patch(
        url, headers=owner, json={"version": 6, "visibility": "invite_only"}
    )
    assert narrowed.status_code == 409
    assert narrowed.json()["error"]["code"] == "ACTIVITY_VISIBILITY_CANNOT_NARROW"
    assert (
        schedule.client.patch(
            url, headers=owner, json={"version": 6, "visibility": "public"}
        ).status_code
        == 200
    )
    assert (
        schedule.client.patch(
            url, headers=owner, json={"version": 7, "visibility": "unlisted"}
        ).status_code
        == 409
    )


def test_invite_error_for_visible_requester_and_hidden_expired_offer(schedule: Schedule) -> None:
    activity_id = schedule.activities[0]
    url = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    schedule.conn.execute(
        text("UPDATE activities SET visibility = 'invite_only' WHERE id = :id"), {"id": activity_id}
    )
    invite = schedule.client.post(f"{url}/invites", headers=owner, json={"max_uses": 1}).json()
    token = invite["token"]
    # Another valid invite keeps its holder in the authorised waitlist state.
    body = {"version": 1, "invite_token": token}
    assert (
        schedule.client.post(
            f"{url}/rsvps", headers=schedule.headers(1, "first"), json=body
        ).status_code
        == 201
    )
    exhausted = schedule.client.post(f"{url}/invites/redeem", headers=owner, json={"token": token})
    # The host did not consume this invitation but may be told why it is unusable.
    assert exhausted.json()["error"]["code"] == "INVITE_EXHAUSTED"
    other = schedule.client.post(f"{url}/invites", headers=owner, json={}).json()["token"]
    waiting = schedule.client.post(
        f"{url}/rsvps",
        headers=schedule.headers(2, "waiting"),
        json={"version": 1, "invite_token": other},
    ).json()
    assert schedule.client.get(url, headers=schedule.headers(2)).status_code == 200
    schedule.conn.execute(
        text(
            "UPDATE rsvps SET status='offered', "
            "offer_expires_at=now() - interval '10 seconds' WHERE id=:id"
        ),
        {"id": UUID(waiting["id"])},
    )
    assert schedule.client.get(url, headers=schedule.headers(2)).status_code == 404
    assert (
        schedule.client.post(
            f"{url}/invites/redeem", headers=schedule.headers(2), json={"token": token}
        ).status_code
        == 404
    )
    Clock.current = NOW + timedelta(hours=4)
    assert (
        schedule.client.post(f"{url}/invites/redeem", headers=owner, json={"token": other}).json()[
            "error"
        ]["code"]
        == "INVITE_EXPIRED"
    )


def test_invite_same_account_rejoin_and_past_access(schedule: Schedule) -> None:
    activity_id = schedule.activities[0]
    url = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    schedule.conn.execute(
        text("UPDATE activities SET visibility = 'invite_only' WHERE id = :id"), {"id": activity_id}
    )
    issued = schedule.client.post(f"{url}/invites", headers=owner, json={"max_uses": 1})
    assert issued.status_code == 201
    token = issued.json()["token"]
    body = {"version": 1, "invite_token": token}
    wrong_activity = schedule.client.post(
        f"/api/v1/activities/{schedule.activities[1]}/invites/redeem",
        headers=schedule.headers(1),
        json={"token": token},
    )
    assert wrong_activity.json()["error"]["code"] == "INVITE_INVALID"
    joined = schedule.client.post(f"{url}/rsvps", headers=schedule.headers(1, "join"), json=body)
    assert joined.status_code == 201
    duplicate = schedule.client.post(
        f"{url}/rsvps", headers=schedule.headers(1, "duplicate"), json={"version": 1}
    )
    assert duplicate.json()["error"]["code"] == "RSVP_INVALID_TRANSITION"
    cancel_url = f"/api/v1/rsvps/{joined.json()['id']}/cancel"
    assert (
        schedule.client.post(
            cancel_url, headers=schedule.headers(1), json={"version": 1}
        ).status_code
        == 200
    )
    assert schedule.client.get(url, headers=schedule.headers(1)).status_code == 404
    rejoined = schedule.client.post(
        f"{url}/rsvps", headers=schedule.headers(1, "join-again"), json=body
    )
    assert rejoined.status_code == 201
    assert rejoined.json()["id"] == joined.json()["id"]
    assert schedule.client.get(f"{url}/invites", headers=owner).json()["items"][0]["use_count"] == 1
    assert (
        schedule.client.post(f"{url}/cancel", headers=owner, json={"version": 1}).status_code == 200
    )
    historical = schedule.client.get(url, headers=schedule.headers(1))
    assert historical.status_code == 200
    assert historical.json()["venue"]["address"] is None
    assert schedule.client.get(url, headers=schedule.headers(2)).status_code == 404
    assert (
        schedule.client.post(
            f"{url}/invites/redeem", headers=schedule.headers(2), json={"token": token}
        ).status_code
        == 404
    )


@pytest.mark.parametrize(
    ("signed_in", "visibility", "status", "code"),
    [
        (False, "public", 401, "AUTH_REQUIRED"),
        (True, "public", 403, "PERMISSION_DENIED"),
        (True, "unlisted", 403, "PERMISSION_DENIED"),
        (True, "invite_only", 404, "ACTIVITY_NOT_FOUND"),
    ],
)
def test_w3_host_routes_require_ownership_and_hide_inaccessible_activities(
    schedule: Schedule, signed_in: bool, visibility: str, status: int, code: str
) -> None:
    activity_id = schedule.activities[0]
    root = f"/api/v1/activities/{activity_id}"
    owner = schedule.headers(0)
    rsvp = schedule.join(1, "booked")
    schedule.conn.execute(
        text("UPDATE activities SET visibility = 'invite_only' WHERE id = :id"),
        {"id": activity_id},
    )
    invite = schedule.client.post(f"{root}/invites", headers=owner, json={"max_uses": 1})
    assert invite.status_code == 201, invite.text
    invite_id = invite.json()["id"]
    schedule.conn.execute(
        text("UPDATE activities SET visibility = :visibility WHERE id = :id"),
        {"id": activity_id, "visibility": visibility},
    )
    headers = schedule.headers(3) if signed_in else {}
    if signed_in:
        read = schedule.client.get(root, headers=headers)
        assert read.status_code == (404 if visibility == "invite_only" else 200)
    operations = [
        ("PATCH", "", {"version": 1, "title": "Unauthorized edit"}),
        ("POST", "/publish", {"version": 1, "host_plays": True}),
        ("POST", "/cancel", {"version": 1, "reason": "Unauthorized cancellation"}),
        ("GET", "/rsvps", None),
        ("POST", f"/rsvps/{rsvp.id}/remove", {"version": rsvp.version}),
        ("GET", "/attendance", None),
        (
            "PUT",
            "/attendance",
            {
                "action": "verify",
                "activity_version": 1,
                "rsvp_id": str(rsvp.id),
                "label_version": 0,
                "label": "no_show",
            },
        ),
        ("GET", "/invites", None),
        ("POST", "/invites", {"max_uses": 1}),
        ("DELETE", f"/invites/{invite_id}", None),
    ]
    unknown = f"/api/v1/activities/{uuid4()}"
    for method, suffix, payload in operations:
        denied = schedule.client.request(method, root + suffix, headers=headers, json=payload)
        assert denied.status_code == status, (method, suffix, denied.text)
        error = denied.json()["error"]
        assert error.pop("request_id")
        assert error["code"] == code
        if status == 404:
            missing = schedule.client.request(
                method, unknown + suffix, headers=headers, json=payload
            )
            assert missing.status_code == 404, (method, suffix, missing.text)
            missing_error = missing.json()["error"]
            assert missing_error.pop("request_id")
            assert error == missing_error, (method, suffix)

    detail = schedule.client.get(root, headers=owner).json()
    assert (detail["title"], detail["status"], detail["version"]) == ("Session", "published", 1)
    seat = schedule.conn.execute(select(Rsvp.status, Rsvp.version).where(Rsvp.id == rsvp.id)).one()
    assert seat == ("confirmed", rsvp.version)
    assert (
        schedule.conn.scalar(select(AttendanceLabel.id).where(AttendanceLabel.rsvp_id == rsvp.id))
        is None
    )
    invitations = schedule.client.get(f"{root}/invites", headers=owner).json()["items"]
    assert [(item["id"], item["use_count"], item["revoked_at"]) for item in invitations] == [
        (invite_id, 0, None)
    ]


def test_w3_foreign_rsvp_actions_hide_live_offer_from_host_and_others(schedule: Schedule) -> None:
    first = schedule.join(1, "confirmed")
    waiting = schedule.join(2, "waiting")
    cancelled = schedule.client.post(
        f"/api/v1/rsvps/{first.id}/cancel",
        headers=schedule.headers(1),
        json={"version": first.version},
    )
    assert cancelled.status_code == 200
    for action in ("accept", "cancel"):
        for actor in (0, 3):
            headers = schedule.headers(actor, f"foreign-{action}")
            offered = schedule.client.post(
                f"/api/v1/rsvps/{waiting.id}/{action}", headers=headers, json={"version": 2}
            )
            missing = schedule.client.post(
                f"/api/v1/rsvps/{uuid4()}/{action}", headers=headers, json={"version": 2}
            )
            assert offered.status_code == missing.status_code == 404
            observed = offered.json()["error"]
            absent = missing.json()["error"]
            assert observed.pop("request_id") and absent.pop("request_id")
            assert observed == absent and observed["code"] == "PERMISSION_DENIED"

    offer = schedule.conn.execute(
        select(Rsvp.status, Rsvp.version).where(Rsvp.id == waiting.id)
    ).one()
    assert offer == ("offered", 2)
    accepted = schedule.client.post(
        f"/api/v1/rsvps/{waiting.id}/accept",
        headers=schedule.headers(2, "owned-offer"),
        json={"version": 2},
    )
    assert accepted.status_code == 200 and accepted.json()["status"] == "confirmed"


def test_inv19_gear_lifecycle_and_rename_receipts(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gear_service, "datetime", Clock)
    activity_id = schedule.activities[0]
    root = f"/api/v1/activities/{activity_id}/gear"
    owner, member, other = (schedule.headers(index) for index in range(3))
    assert schedule.client.get(root).status_code == 401
    assert schedule.client.get(root, headers=member).status_code == 403
    assert (
        schedule.client.post(
            root, headers=owner, json={"kind": "shared", "label": " Cooler "}
        ).status_code
        == 201
    )
    item_id = schedule.client.get(root, headers=owner).json()["items"][0]["id"]
    item = f"{root}/{item_id}"
    assert (
        schedule.client.post(
            root, headers=owner, json={"kind": "personal", "label": "cooler"}
        ).status_code
        == 422
    )
    assert (
        schedule.client.post(
            root, headers=owner, json={"kind": "personal", "label": "x" * 61}
        ).status_code
        == 422
    )
    assert (
        schedule.client.post(
            root, headers=owner, json={"kind": "personal", "label": "Own shoes"}
        ).status_code
        == 201
    )
    check_id = schedule.client.get(root, headers=owner).json()["items"][1]["id"]
    booking = schedule.join(1, "member")
    waiting = schedule.join(2, "waiting")
    assert booking.status == "confirmed" and waiting.status == "waitlisted"
    assert schedule.client.get(root, headers=other).status_code == 403
    assert (
        schedule.client.post(
            root, headers=member, json={"kind": "personal", "label": "No access"}
        ).status_code
        == 403
    )
    assert schedule.client.put(f"{root}/{check_id}/check", headers=member).status_code == 204
    assert not schedule.client.get(root, headers=owner).json()["items"][1]["checked"]
    assert schedule.client.put(f"{item}/claim", headers=member).status_code == 204
    assert schedule.client.put(f"{item}/claim", headers=member).status_code == 204
    conflict = schedule.client.put(f"{item}/claim", headers=owner)
    assert (
        conflict.status_code == 409 and conflict.json()["error"]["code"] == "GEAR_ALREADY_CLAIMED"
    )
    assert schedule.client.delete(f"{item}/claim", headers=owner).status_code == 403
    for label in ("Ice box", "Cool bag 🧊"):
        assert schedule.client.patch(item, headers=owner, json={"label": label}).status_code == 204
    current = schedule.client.get(root, headers=member).json()["items"][0]
    assert current["modified"] and current["claimed_by_me"] and current["label_version"] == 3
    assert not schedule.client.get(root, headers=owner).json()["items"][0]["modified"]
    for version, shown in ((2, True), (3, False)):
        assert (
            schedule.client.patch(
                f"{item}/claim", headers=member, json={"label_version": version}
            ).status_code
            == 204
        )
        assert schedule.client.get(root, headers=member).json()["items"][0]["modified"] is shown
    assert (
        schedule.client.patch(
            f"/api/v1/activities/{schedule.activities[1]}/gear/{item_id}",
            headers=owner,
            json={"label": "Wrong activity"},
        ).status_code
        == 404
    )

    Clock.current = NOW + timedelta(hours=4)
    live = schedule.client.get(root, headers=owner).json()
    assert not live["can_manage"] and live["can_use"]
    assert schedule.client.delete(item, headers=owner).status_code == 409
    assert schedule.client.delete(f"{item}/claim", headers=member).status_code == 204
    assert schedule.client.put(f"{item}/claim", headers=owner).status_code == 204
    Clock.current = NOW + timedelta(hours=5)
    ended = schedule.client.get(root, headers=member).json()
    assert not ended["can_manage"] and not ended["can_use"]
    assert schedule.client.put(f"{item}/claim", headers=member).status_code == 409


def test_inv19_gear_release_without_worker_and_late_cleanup(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gear_service, "datetime", Clock)
    activity_id = schedule.activities[0]
    root = f"/api/v1/activities/{activity_id}/gear"
    owner, member, other = (schedule.headers(index) for index in range(3))
    added = schedule.client.post(root, headers=owner, json={"kind": "shared", "label": "Net"})
    assert added.status_code == 201
    claim = f"{root}/{added.json()}/claim"
    first = schedule.join(1, "original")
    waiting = schedule.join(2, "waiting")
    assert schedule.client.put(claim, headers=member).status_code == 204

    Clock.current += timedelta(seconds=1)
    removed = schedule.client.post(
        f"/api/v1/rsvps/{first.id}/cancel", headers=member, json={"version": first.version}
    )
    assert removed.status_code == 200
    assert schedule.client.get(root, headers=member).status_code == 403
    assert schedule.client.get(root, headers=owner).json()["items"][0]["claimant_name"] is None
    assert schedule.client.put(claim, headers=other).status_code == 204

    # Expiry closes access while the offer is still recorded as offered.
    offer = schedule.conn.execute(
        select(Rsvp.offer_expires_at).where(Rsvp.id == waiting.id)
    ).scalar_one()
    assert offer is not None
    Clock.current = offer
    assert schedule.client.get(root, headers=other).status_code == 403
    assert schedule.client.put(claim, headers=owner).status_code == 204

    # A delayed cleanup for the first booking must leave a new claim intact.
    assert schedule.client.delete(f"{root}/{added.json()}/claim", headers=owner).status_code == 204
    schedule.conn.execute(
        text("UPDATE activities SET max_players = 2 WHERE id = :id"), {"id": activity_id}
    )
    Clock.current += timedelta(seconds=1)
    again = schedule.join(1, "rejoined")
    assert again.status == "confirmed"
    assert schedule.client.put(claim, headers=member).status_code == 204
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        gear_service.clear_after_rsvp_change(session, activity_id, schedule.users[1])
        gear_service.clear_after_rsvp_change(session, activity_id, schedule.users[2])
    assert schedule.client.get(root, headers=member).json()["items"][0]["claimed_by_me"]


def test_gear_purge_and_cancellation_keep_the_owner_read_only(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gear_service, "datetime", Clock)
    owner, participant = schedule.headers(0), schedule.headers(1)
    activity_id = schedule.activities[0]
    root = f"/api/v1/activities/{activity_id}"
    path = root + "/gear"
    added = schedule.client.post(path, headers=owner, json={"kind": "shared", "label": "Net"})
    assert added.status_code == 201
    schedule.join(1, "to-be-cancelled")
    assert (
        schedule.client.put(f"{path}/{added.json()}/claim", headers=participant).status_code == 204
    )
    cancelled = schedule.client.post(
        root + "/cancel", headers=owner, json={"version": 1, "reason": "Hall closed"}
    )
    assert cancelled.status_code == 200
    assert schedule.client.get(path, headers=participant).status_code == 403
    host = schedule.client.get(path, headers=owner).json()
    assert not host["can_manage"] and not host["can_use"]
    assert host["items"][0]["claimant_name"] is None
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        assert gear_service.purge(session, NOW + timedelta(days=30, seconds=-1)) == 0
        assert gear_service.purge(session, NOW + timedelta(days=30)) == 1
    assert schedule.client.get(path, headers=owner).json()["items"] == []


@pytest.fixture
def chat_schedule(schedule: Schedule, monkeypatch: pytest.MonkeyPatch) -> Schedule:
    monkeypatch.setattr(chat_service, "_now", lambda: Clock.current)
    return schedule


def _chat_root(schedule: Schedule, index: int = 0) -> str:
    return f"/api/v1/activities/{schedule.activities[index]}"


def _chat_send(
    schedule: Schedule,
    actor: int = 0,
    body: str = "Hello",
    index: int = 0,
    key: UUID | None = None,
) -> ClientResponse:
    return cast(
        ClientResponse,
        schedule.client.post(
            _chat_root(schedule, index) + "/messages",
            headers=schedule.headers(actor),
            json={"client_message_id": str(key or uuid4()), "body": body},
        ),
    )


@pytest.mark.parametrize("status", ["confirmed", "offered", "waitlisted", "cancelled", "withdrawn"])
@pytest.mark.parametrize("offer_offset", [-1, 0, 1])
def test_inv19_chat_membership(chat_schedule: Schedule, status: str, offer_offset: int) -> None:
    s = chat_schedule
    activity_id = s.activities[0]
    path = _chat_root(s) + "/messages"
    s.conn.execute(
        text("DELETE FROM rsvps WHERE activity_id = :activity"),
        {"activity": activity_id},
    )
    s.conn.execute(
        insert(Rsvp).values(
            id=uuid4(),
            activity_id=activity_id,
            user_id=s.users[1],
            status=status,
            version=1,
            queued_at=NOW,
            confirmed_at=NOW if status == "confirmed" else None,
            offer_expires_at=NOW + timedelta(seconds=offer_offset) if status == "offered" else None,
            cancelled_at=NOW if status in ("cancelled", "withdrawn") else None,
            time_range=Range(NOW + timedelta(hours=4), NOW + timedelta(hours=5)),
        )
    )
    allowed = status == "confirmed" or (status == "offered" and offer_offset > 0)
    assert s.client.get(path).status_code == 401
    assert s.client.get(path, headers=s.headers(0)).status_code == 200
    assert s.client.get(path, headers=s.headers(1)).status_code == (200 if allowed else 403)
    assert s.client.get(path, headers=s.headers(2)).status_code == 403
    assert len(s.client.get("/api/v1/chats", headers=s.headers(1)).json()["items"]) == int(allowed)


def test_chat_history_unread_cursor_and_rejoin(chat_schedule: Schedule) -> None:
    s = chat_schedule
    root = _chat_root(s)
    owner, member = s.headers(0), s.headers(1)
    literal = "<script>alert(1)</script> **hello**"
    sent = _chat_send(s, body=literal)
    assert sent.status_code == 201, sent.text
    first = sent.json()
    Clock.current += timedelta(seconds=1)
    rsvp = s.join(1, "chat-join")
    summary = s.client.get("/api/v1/chats", headers=member)
    assert summary.headers["cache-control"] == "no-store"
    room = summary.json()["items"][0]
    assert room["unread_count"] == 0 and room["last_message"]["body"] == literal
    shown = s.client.get(root + "/messages", headers=member)
    assert shown.headers["cache-control"] == "no-store"
    assert shown.json()["items"] == [first]
    Clock.current += timedelta(seconds=1)
    second = _chat_send(s, body="Read me").json()
    own = _chat_send(s, 1, body="My own message").json()
    assert s.client.get("/api/v1/chats", headers=member).json()["items"][0]["unread_count"] == 1
    page = s.client.get(root + "/messages", params={"limit": 1}, headers=member).json()
    assert page["items"] == [own] and page["next_cursor"] == own["id"]
    assert s.client.get(
        root + "/messages", params={"before": page["next_cursor"]}, headers=member
    ).json()["items"] == [first, second]
    assert s.client.get(root + "/messages", params={"after": first["id"]}, headers=member).json()[
        "items"
    ] == [second, own]
    assert (
        s.client.get(
            _chat_root(s, 1) + "/messages", params={"before": own["id"]}, headers=owner
        ).status_code
        == 422
    )
    for message in (second, first):
        assert (
            s.client.post(
                root + "/chat/read", headers=member, json={"message_id": message["id"]}
            ).status_code
            == 204
        )
    assert (
        s.client.put(
            root + "/chat/mute",
            headers=member,
            json={"muted_until": (Clock.current + timedelta(hours=1)).isoformat()},
        ).status_code
        == 204
    )
    assert (
        s.client.post(
            f"/api/v1/rsvps/{rsvp.id}/cancel",
            headers=member,
            json={"version": rsvp.version},
        ).status_code
        == 200
    )
    gone = s.client.get("/api/v1/chats", headers=member)
    assert gone.json()["items"] == []
    assert s.client.get(root + "/messages", headers=member).status_code == 403
    assert _chat_send(s, 1).status_code == 403
    assert (
        s.client.post(
            root + "/chat/read", headers=member, json={"message_id": second["id"]}
        ).status_code
        == 403
    )
    assert (
        s.client.put(root + "/chat/mute", headers=member, json={"muted_until": None}).status_code
        == 403
    )
    Clock.current += timedelta(seconds=1)
    _chat_send(s, body="While away")
    s.join(1, "chat-return")
    row = s.client.get("/api/v1/chats", headers=member).json()["items"][0]
    assert row["last_read_message_id"] == second["id"]
    assert row["unread_count"] == 1 and row["muted_until"]
    assert (
        s.client.put(root + "/chat/mute", headers=member, json={"muted_until": None}).status_code
        == 204
    )
    first_room = s.client.get("/api/v1/chats", headers=owner, params={"limit": 1}).json()
    assert first_room["next_cursor"].endswith(f"/{s.activities[0]}")
    assert s.client.get(
        "/api/v1/chats", headers=owner, params={"cursor": first_room["next_cursor"]}
    ).json()["items"][0]["activity_id"] == str(s.activities[1])


@pytest.mark.parametrize("offset", [0, 60])
@pytest.mark.parametrize("departed_by_host", [False, True])
def test_chat_cancel_notice_preserves_only_current_seats(
    chat_schedule: Schedule, offset: int, departed_by_host: bool
) -> None:
    s = chat_schedule
    root = _chat_root(s)
    s.conn.execute(
        text("UPDATE activities SET max_players = 3 WHERE id = :id"),
        {"id": s.activities[0]},
    )
    s.join(1, "current-member")
    offered = s.join(2, "offered-member")
    removed = s.join(3, "departed-member")
    departing = (
        s.client.post(
            root + f"/rsvps/{removed.id}/remove",
            headers=s.headers(0),
            json={"version": removed.version},
        )
        if departed_by_host
        else s.client.post(
            f"/api/v1/rsvps/{removed.id}/cancel",
            headers=s.headers(3),
            json={"version": removed.version},
        )
    )
    assert departing.status_code == 200
    s.conn.execute(
        text("UPDATE rsvps SET status = 'offered', offer_expires_at = :expiry WHERE id = :id"),
        {"expiry": NOW + timedelta(seconds=offset), "id": offered.id},
    )
    reason = "Venue closed <today>"
    assert (
        s.client.post(
            root + "/cancel",
            headers=s.headers(0),
            json={"version": 1, "reason": reason},
        ).status_code
        == 200
    )
    allowed = (0, 1, 2) if offset else (0, 1)
    for actor in range(4):
        history = s.client.get(root + "/messages", headers=s.headers(actor))
        if actor not in allowed:
            assert history.status_code == 403
            assert _chat_send(s, actor).status_code == 403
            continue
        assert history.status_code == 200
        data = history.json()
        assert data["read_only"]
        # The chat notice is generic. The reason lives on the activity alone (ADR 0020).
        assert [(m["kind"], m["system_code"], m["system_params"]) for m in data["items"]] == [
            ("system", "cancelled", None),
        ]
        assert reason not in history.text
        assert _chat_send(s, actor).json()["error"]["code"] == "CHAT_READ_ONLY"
    assert s.client.get(root, headers=s.headers(0)).json()["cancellation_reason"] == reason
    notice_id = s.client.get(root + "/messages", headers=s.headers(0)).json()["items"][0]["id"]
    assert (
        s.conn.scalar(
            text(
                "SELECT count(*) FROM outbox_events WHERE idempotency_key = :key "
                "AND event_type = 'chat.message_created'"
            ),
            {"key": f"{notice_id}:chat.message_created"},
        )
        == 1
    )
    assert (
        s.client.post(root + "/cancel", headers=s.headers(0), json={"version": 2}).status_code
        == 409
    )
    assert len(s.client.get(root + "/messages", headers=s.headers(0)).json()["items"]) == 1
    Clock.current = NOW + timedelta(days=30)
    assert s.client.get(root + "/messages", headers=s.headers(1)).status_code == 404
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        notice = select(ChatMessage.id).where(ChatMessage.activity_id == s.activities[0])
        chat_service.purge_expired(session, Clock.current - timedelta(seconds=1))
        assert session.scalar(notice) is not None
        session.rollback()
        assert chat_service.purge_expired(session, Clock.current) == 1
        assert chat_service.purge_expired(session, Clock.current) == 0
        assert session.scalar(notice) is None


def _chat_notices(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch, *, restamp: bool = True
) -> Callable[[], int]:
    """Post the queued chat notices as the worker would. Each call stamps the queued events
    `Clock.current` first, unless `restamp` is off (the test then sets the event time itself)."""
    monkeypatch.setattr(outbox_service, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(worker, "get_engine", lambda: schedule.conn)
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **_: outbox_service.dispatch(
            queue, consume, kind="chat.system_message", now=lambda: Clock.current
        ),
    )

    def drain() -> int:
        if restamp:
            schedule.conn.execute(
                text(
                    "UPDATE outbox_events SET created_at = :now "
                    "WHERE event_type = 'chat.system_message' AND status = 'pending'"
                ),
                {"now": Clock.current},
            )
        return worker.drain_outbox()

    return drain


def _chat_timeline(schedule: Schedule, actor: int = 0) -> list[tuple[object, ...]]:
    items = schedule.client.get(
        _chat_root(schedule) + "/messages", headers=schedule.headers(actor)
    ).json()["items"]
    return [(m["kind"], m["system_code"], m["system_params"]) for m in items]


def _unread(schedule: Schedule, actor: int) -> int:
    rooms = schedule.client.get("/api/v1/chats", headers=schedule.headers(actor)).json()["items"]
    return int(rooms[0]["unread_count"])


@pytest.mark.parametrize("change", ["time_changed", "venue_changed", "level_changed"])
def test_a_late_notice_takes_its_posting_time_last_and_unread(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch, change: str
) -> None:
    """ADR 0020 amendment (2026-12-23): the event comes first, another member then posts and the
    member reads through it, and only then does the worker post the notice. It is last, unread
    and shown after the read marker; posting the same event again adds nothing and keeps its
    time."""
    s = chat_schedule
    drain = _chat_notices(s, monkeypatch, restamp=False)
    root = _chat_root(s)
    owner = s.headers(0)
    s.join(1, "member")
    if change == "time_changed":
        start, end = NOW + timedelta(hours=6), NOW + timedelta(hours=7)
        fields: dict[str, object] = {"starts_at": start.isoformat(), "ends_at": end.isoformat()}
    elif change == "venue_changed":
        other_venue = s.conn.scalar(
            text("""
            INSERT INTO venues (id, name, address, area_id, created_by, location)
            SELECT gen_random_uuid(), 'Late venue', 'Late address', v.area_id, :owner, v.location
            FROM venues v JOIN activities a ON a.venue_id = v.id WHERE a.id = :activity
            RETURNING id
        """),
            {"owner": s.users[0], "activity": s.activities[0]},
        )
        fields = {"venue_id": str(other_venue)}
    else:
        fields = {"level": "advanced"}
    event_time = NOW + timedelta(minutes=1)
    Clock.current = event_time
    version = s.client.get(root, headers=owner).json()["version"]
    patched = s.client.patch(root, headers=owner, json={"version": version, **fields})
    assert patched.status_code == 200, patched.text
    s.conn.execute(
        text(
            "UPDATE outbox_events SET created_at = :at "
            "WHERE event_type = 'chat.system_message' AND status = 'pending' "
            "AND aggregate_id = :activity"
        ),
        {"at": event_time, "activity": s.activities[0]},
    )
    # The host posts, and the member reads through that message, before the worker runs.
    Clock.current = NOW + timedelta(minutes=2)
    posted = _chat_send(s, 0, "See you all").json()
    read = s.client.post(
        root + "/chat/read", headers=s.headers(1), json={"message_id": posted["id"]}
    )
    assert read.status_code == 204
    assert _unread(s, 1) == 0
    late = NOW + timedelta(minutes=5)
    Clock.current = late
    assert drain() == 1

    items = s.client.get(root + "/messages", headers=s.headers(1)).json()["items"]
    assert [(m["kind"], m["system_code"]) for m in items] == [("text", None), ("system", change)]
    assert datetime.fromisoformat(items[-1]["created_at"]) == late
    assert _unread(s, 1) == 1
    # What the page asks for after its read marker (realtime catch-up) includes the notice.
    after = s.client.get(
        root + "/messages", headers=s.headers(1), params={"after": posted["id"]}
    ).json()["items"]
    assert [m["system_code"] for m in after] == [change]
    # The chat list previews the notice.
    room = s.client.get("/api/v1/chats", headers=s.headers(1)).json()["items"][0]
    assert room["last_message"]["system_code"] == change

    # The same event again, later: no second notice, and the time does not move.
    (key,) = s.conn.execute(
        text(
            "SELECT idempotency_key FROM outbox_events "
            "WHERE event_type = 'chat.system_message' AND aggregate_id = :activity"
        ),
        {"activity": s.activities[0]},
    ).scalars()
    Clock.current = NOW + timedelta(minutes=9)
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        chat_service.compose_notice(session, key, s.activities[0], change, None, "again")
    items = s.client.get(root + "/messages", headers=s.headers(1)).json()["items"]
    assert [m["system_code"] for m in items] == [None, change]
    assert datetime.fromisoformat(items[-1]["created_at"]) == late
    assert _unread(s, 1) == 1


def test_chat_time_and_venue_notices_are_idempotent_and_unread(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _chat_notices(s, monkeypatch)
    root = _chat_root(s)
    owner = s.headers(0)
    joined = s.join(1, "member")
    other_venue = s.conn.scalar(
        text("""
        INSERT INTO venues (id, name, address, area_id, created_by, location)
        SELECT gen_random_uuid(), 'Second venue', 'Second address', v.area_id, :owner, v.location
        FROM venues v JOIN activities a ON a.venue_id = v.id WHERE a.id = :activity
        RETURNING id
    """),
        {"owner": s.users[0], "activity": s.activities[0]},
    )
    # Joining posts nothing: the room starts empty and the roster tells who is in.
    assert _chat_timeline(s) == []
    assert drain() == 0

    Clock.current = NOW + timedelta(minutes=1)
    start, end = NOW + timedelta(hours=6), NOW + timedelta(hours=7)
    assert (
        s.client.patch(
            root,
            headers=owner,
            json={"version": 1, "starts_at": start.isoformat(), "ends_at": end.isoformat()},
        ).status_code
        == 200
    )
    assert drain() == 1
    Clock.current = NOW + timedelta(minutes=2)
    assert (
        s.client.patch(
            root, headers=owner, json={"version": 2, "venue_id": str(other_venue)}
        ).status_code
        == 200
    )
    assert drain() == 1
    assert drain() == 0
    # The venue notice carries no address, and neither notice carries anything else.
    assert _chat_timeline(s) == [
        ("system", "time_changed", {"starts_at": start.isoformat(), "ends_at": end.isoformat()}),
        ("system", "venue_changed", None),
    ]
    assert "Second address" not in s.client.get(root + "/messages", headers=owner).text
    # Both count as unread for a member.
    assert _unread(s, 1) == 2

    # A redelivered request does not post twice, and every notice is announced once.
    keys = (
        s.conn.execute(
            text(
                "SELECT idempotency_key FROM outbox_events "
                "WHERE event_type = 'chat.system_message' AND aggregate_id = :activity"
            ),
            {"activity": s.activities[0]},
        )
        .scalars()
        .all()
    )
    assert len(keys) == 2
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        chat_service.compose_notice(
            session, keys[0], s.activities[0], "venue_changed", None, "again"
        )
    assert len(_chat_timeline(s)) == 2
    assert (
        s.conn.scalar(
            text(
                "SELECT count(*) FROM outbox_events WHERE event_type = 'chat.message_created' "
                "AND payload->>'activity_id' = :activity"
            ),
            {"activity": str(s.activities[0])},
        )
        == 2
    )

    # Leaving posts nothing either. The schedule change moved the RSVP's version on.
    current = s.client.get(root, headers=s.headers(1)).json()["viewer"]["rsvp"]["version"]
    left = s.client.post(
        f"/api/v1/rsvps/{joined.id}/cancel", headers=s.headers(1), json={"version": current}
    )
    assert left.status_code == 200
    assert drain() == 0
    assert len(_chat_timeline(s)) == 2


def test_chat_gear_rename_notice_only_for_claimed_items_and_not_unread(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    monkeypatch.setattr(gear_service, "datetime", Clock)
    drain = _chat_notices(s, monkeypatch)
    root = f"/api/v1/activities/{s.activities[0]}/gear"
    owner, member = s.headers(0), s.headers(1)
    for label in ("Cooler", "Spare net"):
        assert (
            s.client.post(root, headers=owner, json={"kind": "shared", "label": label}).status_code
            == 201
        )
    items = {i["label"]: i["id"] for i in s.client.get(root, headers=owner).json()["items"]}
    s.join(1, "member")
    assert s.client.put(f"{root}/{items['Cooler']}/claim", headers=member).status_code == 204

    Clock.current = NOW + timedelta(minutes=1)
    # An unclaimed item is renamed silently; a claimed one is announced, once per rename.
    assert (
        s.client.patch(
            f"{root}/{items['Spare net']}", headers=owner, json={"label": "Net"}
        ).status_code
        == 204
    )
    assert (
        s.client.patch(
            f"{root}/{items['Cooler']}", headers=owner, json={"label": "Ice box"}
        ).status_code
        == 204
    )
    assert (
        s.client.patch(
            f"{root}/{items['Cooler']}", headers=owner, json={"label": "Ice box"}
        ).status_code
        == 204
    )
    assert drain() == 1
    assert _chat_timeline(s) == [("system", "gear_renamed", {"from": "Cooler", "to": "Ice box"})]
    # It sits in the timeline but is not unread (the others are).
    assert _unread(s, 1) == 0
    Clock.current = NOW + timedelta(minutes=2)
    assert (
        s.client.patch(
            _chat_root(s), headers=owner, json={"version": 1, "title": "Renamed session"}
        ).status_code
        == 200
    )
    assert drain() == 0
    assert _unread(s, 1) == 0
    assert _chat_send(s, 0, body="Bring it").status_code == 201
    assert _unread(s, 1) == 1


def test_chat_late_notice_is_dropped_after_purge_or_cancellation(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _chat_notices(s, monkeypatch)
    patch = {"version": 1, "starts_at": (NOW + timedelta(hours=6)).isoformat()}

    def messages(index: int) -> int:
        return int(
            s.conn.scalar(
                select(func.count())
                .select_from(ChatMessage)
                .where(ChatMessage.activity_id == s.activities[index])
            )
            or 0
        )

    # A cancelled chat: the change is queued first, then the host cancels. The cancellation
    # transaction wrote its own notice, and the late one is dropped without an error.
    assert (
        s.client.patch(
            _chat_root(s, 1), headers=s.headers(0), json=patch | {"ends_at": None}
        ).status_code
        == 422
    )
    patch["ends_at"] = (NOW + timedelta(hours=7)).isoformat()
    assert s.client.patch(_chat_root(s, 1), headers=s.headers(0), json=patch).status_code == 200
    cancel = s.client.post(_chat_root(s, 1) + "/cancel", headers=s.headers(0), json={"version": 2})
    assert cancel.status_code == 200
    assert drain() == 1
    history = s.client.get(_chat_root(s, 1) + "/messages", headers=s.headers(0)).json()["items"]
    assert [(m["system_code"], m["system_params"]) for m in history] == [("cancelled", None)]

    # A purged chat: the change is queued, the daily purge removes the chat, the late notice
    # arrives and the chat stays empty.
    assert _chat_send(s, 0, body="Before the purge").status_code == 201
    assert s.client.patch(_chat_root(s), headers=s.headers(0), json=patch).status_code == 200
    Clock.current = NOW + timedelta(days=31)
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        assert chat_service.purge_expired(session, Clock.current) >= 1
    assert messages(0) == 0
    assert drain() == 1
    assert messages(0) == 0
    assert s.client.get(_chat_root(s) + "/messages", headers=s.headers(0)).status_code == 404


def test_chat_notices_wake_the_dispatcher_and_survive_a_missed_wakeup(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _chat_notices(s, monkeypatch)
    monkeypatch.setattr(gear_service, "datetime", Clock)
    wakeups: list[str] = []

    def wake(request_id: str) -> None:
        wakeups.append(request_id)
        drain()  # what the woken dispatcher does, without waiting for the minute scan

    monkeypatch.setattr(activity_service, "kick_activity_events", wake)
    monkeypatch.setattr(gear_service, "kick_activity_events", wake)
    root = _chat_root(s)
    gear = root + "/gear"
    owner, member = s.headers(0), s.headers(1)
    s.join(1, "member")
    for label in ("Cooler", "Spare net"):
        assert (
            s.client.post(gear, headers=owner, json={"kind": "shared", "label": label}).status_code
            == 201
        )
    items = {i["label"]: i["id"] for i in s.client.get(gear, headers=owner).json()["items"]}
    assert s.client.put(f"{gear}/{items['Cooler']}/claim", headers=member).status_code == 204

    Clock.current = NOW + timedelta(minutes=1)
    start = NOW + timedelta(hours=6)
    patch = s.client.patch(
        root,
        headers=owner,
        json={
            "version": 1,
            "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(hours=1)).isoformat(),
        },
    )
    assert patch.status_code == 200
    # The notice is already in the history: no timer job ran.
    assert [code for _, code, _ in _chat_timeline(s)] == ["time_changed"]
    assert len(wakeups) == 1
    assert (
        s.client.patch(root, headers=owner, json={"version": 2, "title": "Same plan"}).status_code
        == 200
    )
    assert len(wakeups) == 1  # nothing was queued, nothing is woken

    Clock.current = NOW + timedelta(minutes=2)
    assert (
        s.client.patch(
            f"{gear}/{items['Cooler']}", headers=owner, json={"label": "Ice box"}
        ).status_code
        == 204
    )
    assert (
        s.client.patch(
            f"{gear}/{items['Spare net']}", headers=owner, json={"label": "Net"}
        ).status_code
        == 204
    )
    assert (
        s.client.patch(
            f"{gear}/{items['Cooler']}", headers=owner, json={"label": "Ice box"}
        ).status_code
        == 204
    )
    assert len(wakeups) == 2  # only the claimed rename; an unclaimed or unchanged one wakes nothing
    assert [code for _, code, _ in _chat_timeline(s)] == ["time_changed", "gear_renamed"]

    # The wake-up cannot be sent (broker down): the request still succeeds, and the minute scan
    # (the next drain) posts the notice.
    def unavailable(name: str) -> None:
        raise OSError("broker offline")

    monkeypatch.setattr(activity_service, "kick_activity_events", task_queue.kick_activity_events)
    monkeypatch.setattr(gear_service, "kick_activity_events", task_queue.kick_activity_events)
    monkeypatch.setattr(task_queue, "import_module", unavailable)
    Clock.current = NOW + timedelta(minutes=3)
    renamed = s.client.patch(
        f"{gear}/{items['Cooler']}", headers=owner, json={"label": "Big cooler"}
    )
    assert renamed.status_code == 204
    assert [code for _, code, _ in _chat_timeline(s)] == ["time_changed", "gear_renamed"]
    assert drain() == 1
    assert [code for _, code, _ in _chat_timeline(s)] == [
        "time_changed",
        "gear_renamed",
        "gear_renamed",
    ]


def test_chat_list_ignores_gear_renames_in_order_and_preview(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    monkeypatch.setattr(gear_service, "datetime", Clock)
    drain = _chat_notices(s, monkeypatch)
    owner, member = s.headers(0), s.headers(1)
    gear = _chat_root(s) + "/gear"
    assert (
        s.client.post(gear, headers=owner, json={"kind": "shared", "label": "Cooler"}).status_code
        == 201
    )
    item = s.client.get(gear, headers=owner).json()["items"][0]["id"]
    s.join(1, "member")
    assert s.client.put(f"{gear}/{item}/claim", headers=member).status_code == 204

    def rooms() -> list[tuple[str, object, int]]:
        listed = s.client.get("/api/v1/chats", headers=owner).json()["items"]
        return [
            (
                r["activity_id"],
                (r["last_message"] or {}).get("body")
                or (r["last_message"] or {}).get("system_code"),
                r["unread_count"],
            )
            for r in listed
        ]

    Clock.current = NOW + timedelta(minutes=1)
    assert _chat_send(s, 0, body="First room", index=0).status_code == 201
    Clock.current = NOW + timedelta(minutes=2)
    assert _chat_send(s, 0, body="Second room", index=1).status_code == 201
    before = rooms()
    assert [r[1] for r in before] == ["Second room", "First room"]

    Clock.current = NOW + timedelta(minutes=3)
    assert (
        s.client.patch(f"{gear}/{item}", headers=owner, json={"label": "Ice box"}).status_code
        == 204
    )
    assert drain() == 1
    assert _chat_timeline(s)[-1] == ("system", "gear_renamed", {"from": "Cooler", "to": "Ice box"})
    # The rename is in the first room's timeline, but its place in the list, its preview and its
    # unread count are as before; a time change would move it up (it is listed).
    assert rooms() == before
    assert (
        s.client.get("/api/v1/chats", headers=member).json()["items"][0]["last_message"]["body"]
        == "First room"
    )

    Clock.current = NOW + timedelta(minutes=4)
    start = NOW + timedelta(hours=6)
    assert (
        s.client.patch(
            _chat_root(s),
            headers=owner,
            json={
                "version": 1,
                "starts_at": start.isoformat(),
                "ends_at": (start + timedelta(hours=1)).isoformat(),
            },
        ).status_code
        == 200
    )
    assert drain() == 1
    assert [r[1] for r in rooms()] == ["time_changed", "Second room"]


def _name_users(s: Schedule, *names: str) -> None:
    for user, name in zip(s.users, names, strict=False):
        s.conn.execute(
            text("UPDATE users SET display_name = :name WHERE id = :id"), {"name": name, "id": user}
        )


def _senders(s: Schedule, actor: int = 0) -> list[tuple[str, object, object]]:
    items = s.client.get(_chat_root(s) + "/messages", headers=s.headers(actor)).json()["items"]
    return [(m["body"], m["sender_name"], m["sender_is_organiser"]) for m in items]


def test_chat_messages_name_the_sender_and_mark_the_host(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    _name_users(s, "Hana Host", "Mei Member")
    joined = s.join(1, "member")
    Clock.current = NOW + timedelta(minutes=1)
    assert _chat_send(s, 0, body="From the host").status_code == 201
    Clock.current = NOW + timedelta(minutes=2)
    sent = _chat_send(s, 1, body="From a member")
    assert sent.status_code == 201
    # The sender's own reply and both readers see the same names and the host mark.
    assert (sent.json()["sender_name"], sent.json()["sender_is_organiser"]) == ("Mei Member", False)
    expected = [("From the host", "Hana Host", True), ("From a member", "Mei Member", False)]
    assert _senders(s, 0) == expected
    assert _senders(s, 1) == expected
    listed = s.client.get("/api/v1/chats", headers=s.headers(1)).json()["items"][0]["last_message"]
    assert (listed["sender_name"], listed["sender_is_organiser"]) == ("Mei Member", False)

    # A rename shows on the old messages: the name is read, not stored.
    _name_users(s, "Hana H.", "Mei M.")
    assert _senders(s, 0) == [
        ("From the host", "Hana H.", True),
        ("From a member", "Mei M.", False),
    ]

    # A member who left keeps the name on their old messages for those still in the room.
    left = s.client.post(
        f"/api/v1/rsvps/{joined.id}/cancel", headers=s.headers(1), json={"version": joined.version}
    )
    assert left.status_code == 200, left.text
    assert _senders(s, 0)[-1] == ("From a member", "Mei M.", False)
    # ...and the person who left no longer reads the room, so there is nothing to name.
    gone = s.client.get(_chat_root(s) + "/messages", headers=s.headers(1))
    assert gone.status_code in (403, 404)
    assert "sender_name" not in gone.text


def test_chat_stranger_reads_neither_messages_nor_names(chat_schedule: Schedule) -> None:
    s = chat_schedule
    _name_users(s, "Hana Host", "Mei Member", "Sam Stranger")
    s.join(1, "member")
    assert _chat_send(s, 0, body="Members only").status_code == 201
    for actor in (2,):
        response = s.client.get(_chat_root(s) + "/messages", headers=s.headers(actor))
        assert response.status_code in (403, 404)
        assert "Hana" not in response.text and "Members only" not in response.text
    chats = s.client.get("/api/v1/chats", headers=s.headers(2)).json()["items"]
    assert chats == []


def test_chat_system_messages_have_no_sender_fields(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    _name_users(s, "Hana Host", "Mei Member")
    drain = _chat_notices(s, monkeypatch)
    Clock.current = NOW + timedelta(minutes=1)
    start = NOW + timedelta(hours=6)
    patched = s.client.patch(
        _chat_root(s),
        headers=s.headers(0),
        json={
            "version": 1,
            "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(hours=1)).isoformat(),
        },
    )
    assert patched.status_code == 200
    assert drain() == 1
    items = s.client.get(_chat_root(s) + "/messages", headers=s.headers(0)).json()["items"]
    assert [(m["system_code"], m["sender_name"], m["sender_is_organiser"]) for m in items] == [
        ("time_changed", None, None)
    ]


def test_chat_history_queries_do_not_grow_with_the_page(chat_schedule: Schedule) -> None:
    s = chat_schedule
    _name_users(s, "Hana Host", "Mei Member")
    s.join(1, "member")

    def add(count: int) -> None:
        s.conn.execute(
            text("""
            INSERT INTO chat_messages
                (id, activity_id, user_id, kind, client_message_id, body, created_at)
            SELECT gen_random_uuid(), :activity,
                   (ARRAY[CAST(:a AS uuid), CAST(:b AS uuid)])[1 + n % 2],
                   'text', gen_random_uuid(), 'Message ' || n,
                   :now - make_interval(secs => n)
            FROM generate_series(1, :count) AS n
        """),
            {
                "activity": s.activities[0],
                "a": s.users[0],
                "b": s.users[1],
                "now": NOW,
                "count": count,
            },
        )

    def statements() -> int:
        seen: list[str] = []

        def record(*args: object) -> None:
            seen.append(str(args[2]))

        event.listen(s.conn, "before_cursor_execute", record)
        try:
            response = s.client.get(_chat_root(s) + "/messages?limit=50", headers=s.headers(0))
        finally:
            event.remove(s.conn, "before_cursor_execute", record)
        assert response.status_code == 200
        return len(seen)

    add(2)
    small = statements()
    add(38)
    page = s.client.get(_chat_root(s) + "/messages?limit=50", headers=s.headers(0)).json()["items"]
    assert len(page) == 40 and {m["sender_name"] for m in page} == {"Hana Host", "Mei Member"}
    assert statements() == small


def test_chat_cancel_notice_is_unread_and_purge_runs_daily(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    s.join(1, "member")
    Clock.current = NOW + timedelta(minutes=1)
    assert (
        s.client.post(
            _chat_root(s) + "/cancel", headers=s.headers(0), json={"version": 1, "reason": "Rain"}
        ).status_code
        == 200
    )
    assert _unread(s, 1) == 1
    # The daily purge job removes the chat at the 30-day cutoff, as in ADR 0020.
    monkeypatch.setattr(worker, "get_engine", lambda: s.conn)
    monkeypatch.setattr(worker, "datetime", Clock)
    Clock.current = NOW + timedelta(days=30, minutes=1)
    worker.purge_infrastructure()
    assert (
        s.conn.scalar(
            select(func.count())
            .select_from(ChatMessage)
            .where(ChatMessage.activity_id == s.activities[0])
        )
        == 0
    )


def test_chat_finished_boundaries_and_rate_limit(chat_schedule: Schedule) -> None:
    s = chat_schedule
    assert _chat_send(s, body="   ").status_code == 422
    assert _chat_send(s, body="x" * 1001).status_code == 422
    s.join(1, "member")
    key = uuid4()
    sent = _chat_send(s, key=key)
    assert sent.status_code == 201
    assert _chat_send(s, key=key).json() == sent.json()
    assert _chat_send(s, body="changed", key=key).status_code == 422
    assert _chat_send(s, index=1, key=key).status_code == 422
    for _ in range(9):
        assert _chat_send(s).status_code == 201
    reject = _chat_send(s)
    assert reject.status_code == 429 and reject.json()["error"]["code"] == "RATE_LIMITED"
    assert _chat_send(s, actor=1).status_code == 201
    for _ in range(10):
        assert _chat_send(s, index=1).status_code == 201
    # Clear only the room window. The account window still prevents a send.
    get_redis().delete(f"chat:send:{{{s.users[0]}}}:{s.activities[1]}")
    assert _chat_send(s, index=1).status_code == 429
    Clock.current = NOW + timedelta(hours=5, days=7, seconds=-1)
    assert (
        s.client.get(_chat_root(s) + "/messages", headers=s.headers(0)).json()["read_only"] is False
    )
    Clock.current += timedelta(seconds=1)
    assert _chat_send(s, actor=1).status_code == 409
    end = NOW + timedelta(hours=5, days=30)
    assert (
        s.client.put(
            _chat_root(s) + "/chat/mute",
            headers=s.headers(1),
            json={"muted_until": (Clock.current + timedelta(hours=1)).isoformat()},
        ).status_code
        == 204
    )
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        rooms = select(ChatMessage.activity_id).where(ChatMessage.activity_id.in_(s.activities))
        chat_service.purge_expired(session, end - timedelta(seconds=1))
        assert set(session.scalars(rooms)) == set(s.activities)
        session.rollback()
        assert chat_service.purge_expired(session, end, batch_size=1) == 1
        assert len(set(session.scalars(rooms))) == 1
        session.rollback()
        assert chat_service.purge_expired(session, end, batch_size=1) == 1
        assert chat_service.purge_expired(session, end) == 0
        assert (
            session.scalar(select(ChatMessage).where(ChatMessage.activity_id.in_(s.activities)))
            is None
        )
        assert (
            session.scalar(select(ChatUserState).where(ChatUserState.activity_id.in_(s.activities)))
            is None
        )
    assert s.conn.scalar(select(Rsvp.id).where(Rsvp.activity_id == s.activities[0]))


# T-W4.05 group polls (ADR 0011, INV-22, INV-27)


def _seats(s: Schedule, count: int) -> None:
    s.conn.execute(
        text("UPDATE activities SET max_players = :n WHERE id = :id"),
        {"n": count, "id": s.activities[0]},
    )


def _poll(
    s: Schedule,
    actor: int = 0,
    *,
    question: str = "Which court?",
    options: tuple[str, ...] = ("Court A", "Court B"),
    closes_at: datetime | None = None,
    key: UUID | None = None,
    index: int = 0,
) -> ClientResponse:
    body: dict[str, object] = {
        "client_message_id": str(key or uuid4()),
        "question": question,
        "options": list(options),
    }
    if closes_at is not None:
        body["closes_at"] = closes_at.isoformat()
    return cast(
        ClientResponse,
        s.client.post(_chat_root(s, index) + "/polls", headers=s.headers(actor), json=body),
    )


def _ballot(s: Schedule, actor: int, poll_id: str, option: str | None) -> ClientResponse:
    url = f"{_chat_root(s)}/polls/{poll_id}/vote"
    if option is None:
        return cast(ClientResponse, s.client.delete(url, headers=s.headers(actor)))
    return cast(
        ClientResponse, s.client.put(url, headers=s.headers(actor), json={"option_id": option})
    )


def _result(s: Schedule, actor: int, poll_id: str) -> dict[str, Any]:
    items = s.client.get(_chat_root(s) + "/messages", headers=s.headers(actor)).json()["items"]
    return cast(dict[str, Any], next(m["poll"] for m in items if m["id"] == poll_id))


def _tally(poll: dict[str, Any]) -> list[int]:
    return [option["votes"] for option in poll["options"]]


def _options(created: ClientResponse) -> list[str]:
    return [option["id"] for option in created.json()["poll"]["options"]]


def _stored_votes(s: Schedule, poll_id: str) -> int:
    return int(
        s.conn.scalar(
            text("SELECT count(*) FROM chat_poll_votes WHERE message_id = :id"),
            {"id": UUID(poll_id)},
        )
        or 0
    )


def _poll_events(s: Schedule, poll_id: str) -> list[dict[str, Any]]:
    rows = s.conn.scalars(
        text(
            "SELECT payload FROM outbox_events WHERE event_type = 'chat.poll_updated' "
            "AND aggregate_id = :id ORDER BY (payload->>'revision')::int"
        ),
        {"id": UUID(poll_id)},
    )
    return [dict(row) for row in rows]


def _outbox_worker(s: Schedule, monkeypatch: pytest.MonkeyPatch) -> Callable[[], int]:
    """Run the outbox and scheduled workers on the test connection, at `Clock.current`.

    Events committed by other tests would fill the dispatcher's batch, so this test's transaction
    sets them aside (it is rolled back at the end).
    """
    s.conn.execute(
        text("DELETE FROM outbox_events WHERE payload->>'activity_id' <> ALL(:rooms)"),
        {"rooms": [str(room) for room in s.activities]},
    )
    monkeypatch.setattr(outbox_service, "get_engine", lambda: s.conn)
    monkeypatch.setattr(worker, "get_engine", lambda: s.conn)
    monkeypatch.setattr(notifications_service, "get_engine", lambda: s.conn)
    monkeypatch.setattr(
        worker,
        "dispatch",
        lambda queue, consume, **options: outbox_service.dispatch(
            queue, consume, now=lambda: Clock.current, **options
        ),
    )
    return worker.drain_outbox


def _leave(s: Schedule, actor: int, booking: RsvpViewFixture) -> None:
    left = s.client.post(
        f"/api/v1/rsvps/{booking.id}/cancel",
        headers=s.headers(actor),
        json={"version": booking.version},
    )
    assert left.status_code == 200, left.text


def test_inv22_poll_question_and_options_are_literal_plain_text(chat_schedule: Schedule) -> None:
    s = chat_schedule
    question = "<b>Court?</b> **bold** [link](http://example.test) &amp;"
    created = _poll(s, question=question, options=("<i>A</i>", "# B", "line\nbreak"))
    assert created.status_code == 201, created.text
    data = created.json()
    assert (data["kind"], data["body"], data["sender_is_organiser"]) == ("poll", question, True)
    assert [o["label"] for o in data["poll"]["options"]] == ["<i>A</i>", "# B", "line\nbreak"]
    assert data["poll"]["revision"] == 0 and data["poll"]["closed"] is False
    for bad in (
        {"question": "   "},
        {"question": "x" * 201},
        {"question": "Hello\x00"},
        {"options": ("Only one",)},
        {"options": tuple(f"Option {i}" for i in range(7))},
        {"options": ("Court", " court")},
        {"options": ("Court", "")},
        {"options": ("Court", "x" * 81)},
        {"options": ("Court", "Bell\x07")},
        {"options": ("Court", "   ")},
    ):
        assert _poll(s, **bad).status_code == 422, bad
    edge = _poll(s, question="q" * 200, options=("o" * 80, "p" * 80, "c", "d", "e", "f"))
    assert edge.status_code == 201, edge.text
    # No markup parsing anywhere: the stored text is what was sent.
    assert (
        s.conn.scalar(
            text("SELECT body FROM chat_messages WHERE id = :id"), {"id": UUID(data["id"])}
        )
        == question
    )


def test_inv19_poll_access_follows_chat_membership(chat_schedule: Schedule) -> None:
    s = chat_schedule
    holder = s.join(1, "holder")
    s.join(2, "waiting")
    poll = _poll(s)
    assert poll.status_code == 201
    pid, (a, _) = poll.json()["id"], _options(poll)
    assert s.client.post(_chat_root(s) + "/polls").status_code == 401
    assert _ballot(s, 1, pid, a).status_code == 200
    for actor in (2, 3):
        assert _poll(s, actor).status_code == 403
        assert _ballot(s, actor, pid, a).status_code == 403
        assert _ballot(s, actor, pid, None).status_code == 403
    assert _poll(s, 1).status_code == 201
    # The leave frees the seat: the waiting user is offered it and may vote while it is live.
    _leave(s, 1, holder)
    assert _ballot(s, 1, pid, a).status_code == 403
    assert _ballot(s, 2, pid, a).status_code == 200
    offer = s.conn.scalar(select(Rsvp.offer_expires_at).where(Rsvp.user_id == s.users[2]))
    assert offer is not None
    Clock.current = offer
    assert _ballot(s, 2, pid, a).status_code == 403
    assert _poll(s, 2).status_code == 403


def test_poll_creation_is_idempotent_and_the_deadline_has_bounds(chat_schedule: Schedule) -> None:
    s = chat_schedule
    key = uuid4()
    first = _poll(s, key=key)
    assert first.status_code == 201
    again = _poll(s, key=key)
    assert again.status_code == 201 and again.json() == first.json()
    assert _poll(s, key=key, question="Another question?").status_code == 422
    assert _poll(s, key=key, options=("Court A", "Court C")).status_code == 422
    assert _poll(s, key=key, closes_at=NOW + timedelta(hours=1)).status_code == 422
    assert _poll(s, index=1, key=key).status_code == 422
    # The same key and the same words as text do not turn the poll into a text reply.
    assert _chat_send(s, body="Which court?", key=key).status_code == 422
    assert (
        s.conn.scalar(
            text("SELECT count(*) FROM chat_polls WHERE activity_id = :id"),
            {"id": s.activities[0]},
        )
        == 1
    )
    ends = NOW + timedelta(hours=5)
    assert _poll(s, closes_at=NOW + timedelta(minutes=5) - timedelta(seconds=1)).status_code == 422
    assert _poll(s, closes_at=NOW - timedelta(hours=1)).status_code == 422
    assert _poll(s, closes_at=ends + timedelta(days=7, seconds=1)).status_code == 422
    assert _poll(s, closes_at=NOW + timedelta(minutes=5)).status_code == 201
    created = _poll(s, closes_at=ends + timedelta(days=7))
    assert created.status_code == 201
    assert created.json()["poll"]["closes_at"].startswith("2030-01-08")


def test_poll_open_limit_counts_only_polls_that_have_not_ended(chat_schedule: Schedule) -> None:
    s = chat_schedule
    short = _poll(s, closes_at=NOW + timedelta(minutes=5))
    assert short.status_code == 201
    for _ in range(4):
        assert _poll(s).status_code == 201
    limited = _poll(s)
    assert limited.status_code == 409 and limited.json()["error"]["code"] == "POLL_LIMIT_REACHED"
    Clock.current = NOW + timedelta(minutes=5)
    assert _poll(s).status_code == 201
    assert _poll(s).json()["error"]["code"] == "POLL_LIMIT_REACHED"


def test_inv27_vote_change_withdraw_and_anonymous_results(chat_schedule: Schedule) -> None:
    s = chat_schedule
    _seats(s, 3)
    s.join(1, "first")
    s.join(2, "second")
    Clock.current = NOW + timedelta(minutes=1)
    created = _poll(s)
    pid, (a, b) = created.json()["id"], _options(created)
    assert _unread(s, 1) == 1
    room = s.client.get("/api/v1/chats", headers=s.headers(1)).json()["items"][0]
    assert room["last_message"]["kind"] == "poll" and room["last_message"]["poll"] is None

    voted = _ballot(s, 1, pid, a)
    assert voted.status_code == 200
    assert (_tally(voted.json()), voted.json()["my_option_id"], voted.json()["revision"]) == (
        [1, 0],
        a,
        1,
    )
    # The same vote again changes nothing: no new revision, no new event.
    assert _ballot(s, 1, pid, a).json()["revision"] == 1
    assert len(_poll_events(s, pid)) == 1
    assert _tally(_ballot(s, 1, pid, b).json()) == [0, 1]
    assert _ballot(s, 2, pid, b).json()["revision"] == 3
    assert _tally(_ballot(s, 0, pid, a).json()) == [1, 2]
    seen = {actor: _result(s, actor, pid) for actor in (0, 1, 2)}
    assert [seen[actor]["my_option_id"] for actor in (0, 1, 2)] == [a, b, b]
    assert all(_tally(view) == [1, 2] and view["voters"] == 3 for view in seen.values())
    withdrawn = _ballot(s, 1, pid, None)
    assert (_tally(withdrawn.json()), withdrawn.json()["my_option_id"]) == ([1, 1], None)
    assert _ballot(s, 1, pid, None).json()["revision"] == withdrawn.json()["revision"] == 5
    # Nobody learns who voted for what: not in the page, the replies or the events.
    page = s.client.get(_chat_root(s) + "/messages", headers=s.headers(0)).text
    events = _poll_events(s, pid)
    assert [e["revision"] for e in events] == [1, 2, 3, 4, 5]
    assert set(events[-1]) == {"activity_id", "message_id", "revision", "voters", "options"}
    assert events[-1]["options"] == [{"id": a, "votes": 1}, {"id": b, "votes": 1}]
    everything = page + json.dumps(events) + withdrawn.text + voted.text
    assert str(s.users[1]) not in everything and str(s.users[2]) not in everything
    # An option of another poll, and a poll that is not in this chat, are refused.
    other = _poll(s)
    assert _ballot(s, 1, pid, _options(other)[0]).status_code == 422
    assert _ballot(s, 1, str(uuid4()), a).status_code == 422
    assert (
        s.client.put(
            f"{_chat_root(s)}/polls/{pid}/vote", headers=s.headers(1), json={"option_id": "nope"}
        ).status_code
        == 422
    )
    assert (
        s.client.put(
            f"{_chat_root(s, 1)}/polls/{pid}/vote", headers=s.headers(0), json={"option_id": a}
        ).status_code
        == 422
    )


def test_poll_ends_at_its_deadline_and_with_the_activity(chat_schedule: Schedule) -> None:
    s = chat_schedule
    s.join(1, "member")
    closes = NOW + timedelta(minutes=10)
    timed, open_ended = _poll(s, closes_at=closes), _poll(s)
    (a, b), (c, _) = _options(timed), _options(open_ended)
    tid, oid = timed.json()["id"], open_ended.json()["id"]
    assert _ballot(s, 1, tid, a).status_code == 200 and _ballot(s, 1, oid, c).status_code == 200
    Clock.current = closes - timedelta(seconds=1)
    assert _tally(_ballot(s, 1, tid, b).json()) == [0, 1]
    Clock.current = closes
    for call in (_ballot(s, 1, tid, a), _ballot(s, 1, tid, None), _ballot(s, 0, tid, a)):
        assert call.status_code == 409 and call.json()["error"]["code"] == "POLL_CLOSED"
    frozen = _result(s, 1, tid)
    assert (frozen["closed"], _tally(frozen), frozen["my_option_id"]) == (True, [0, 1], b)
    assert _result(s, 1, oid)["closed"] is False
    cancel = s.client.post(_chat_root(s) + "/cancel", headers=s.headers(0), json={"version": 1})
    assert cancel.status_code == 200
    for actor in (0, 1):
        stopped = _ballot(s, actor, oid, c)
        assert stopped.status_code == 409 and stopped.json()["error"]["code"] == "CHAT_READ_ONLY"
        assert _ballot(s, actor, oid, None).json()["error"]["code"] == "CHAT_READ_ONLY"
        assert _poll(s, actor).json()["error"]["code"] == "CHAT_READ_ONLY"
        result = _result(s, actor, oid)
        assert (result["closed"], _tally(result)) == (True, [1, 0])


def test_poll_votes_leave_with_the_member_and_redelivery_changes_nothing(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _outbox_worker(s, monkeypatch)
    _seats(s, 3)
    leaving = s.join(1, "leaving")
    s.join(2, "staying")
    created = _poll(s)
    pid, (a, b) = created.json()["id"], _options(created)
    for actor, option in ((1, a), (2, a), (0, b)):
        assert _ballot(s, actor, pid, option).status_code == 200
    assert (_tally(_result(s, 0, pid)), _result(s, 0, pid)["revision"]) == ([2, 1], 3)

    Clock.current += timedelta(seconds=1)
    _leave(s, 1, leaving)
    # Read before the worker: the vote is already gone from the count, nothing else moved.
    early = _result(s, 0, pid)
    assert (_tally(early), early["voters"], early["revision"]) == ([1, 1], 2, 3)
    assert _stored_votes(s, pid) == 3
    drain()
    late = _result(s, 0, pid)
    assert (_tally(late), late["voters"], late["revision"]) == ([1, 1], 2, 4)
    assert _stored_votes(s, pid) == 2
    last = _poll_events(s, pid)[-1]
    assert last["revision"] == 4 and last["voters"] == 2
    assert last["options"] == [{"id": a, "votes": 1}, {"id": b, "votes": 1}]

    # The same event delivered again, then the consumer called directly: still one deduction.
    s.conn.execute(
        text(
            "UPDATE outbox_events SET status = 'pending', attempts = 0, published_at = NULL "
            "WHERE event_type = 'rsvp.updated' AND payload->>'status' = 'cancelled'"
        )
    )
    drain()
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        for _ in range(2):
            chat_service.drop_votes_after_rsvp_change(session, s.activities[0], s.users[1], "again")
    assert (_result(s, 0, pid)["revision"], _stored_votes(s, pid)) == (4, 2)
    assert len(_poll_events(s, pid)) == 4
    # The host never holds a seat to lose, and a member who stays keeps their vote.
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        chat_service.drop_votes_after_rsvp_change(session, s.activities[0], s.users[0], "host")
        chat_service.drop_votes_after_rsvp_change(session, s.activities[0], s.users[2], "stays")
    assert _stored_votes(s, pid) == 2


def test_poll_votes_of_a_member_removed_by_the_host_are_dropped(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _outbox_worker(s, monkeypatch)
    _seats(s, 3)
    removed = s.join(1, "removed")
    s.join(2, "kept")
    created = _poll(s)
    pid, (a, _) = created.json()["id"], _options(created)
    assert _ballot(s, 1, pid, a).status_code == 200 and _ballot(s, 2, pid, a).status_code == 200
    gone = s.client.post(
        _chat_root(s) + f"/rsvps/{removed.id}/remove",
        headers=s.headers(0),
        json={"version": removed.version},
    )
    assert gone.status_code == 200
    assert _tally(_result(s, 0, pid)) == [1, 0]
    drain()
    after = _result(s, 0, pid)
    assert (_tally(after), after["revision"], _stored_votes(s, pid)) == ([1, 0], 3, 1)


def test_poll_votes_of_an_expired_offer_are_not_counted_before_the_worker_runs(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _outbox_worker(s, monkeypatch)
    holder = s.join(1, "holder")
    waiting = s.join(2, "waiting")
    created = _poll(s)
    pid, (a, b) = created.json()["id"], _options(created)
    assert _ballot(s, 0, pid, b).status_code == 200
    _leave(s, 1, holder)
    assert _ballot(s, 2, pid, a).status_code == 200
    assert _tally(_result(s, 0, pid)) == [1, 1]
    offer = s.conn.scalar(select(Rsvp.offer_expires_at).where(Rsvp.id == waiting.id))
    assert offer is not None
    s.conn.execute(
        text("CREATE TEMP TABLE scheduled_tasks (LIKE public.scheduled_tasks INCLUDING ALL)")
    )
    s.conn.execute(
        text(
            "INSERT INTO pg_temp.scheduled_tasks SELECT * FROM public.scheduled_tasks "
            "WHERE rsvp_id = :id AND kind = 'offer_expiry'"
        ),
        {"id": waiting.id},
    )
    Clock.current = offer - timedelta(seconds=1)
    assert _tally(_result(s, 0, pid)) == [1, 1]
    Clock.current = offer
    # The offer has run out but the worker has not: the status is still `offered`.
    assert s.conn.scalar(select(Rsvp.status).where(Rsvp.id == waiting.id)) == "offered"
    early = _result(s, 0, pid)
    assert (_tally(early), early["voters"], early["revision"]) == ([0, 1], 1, 2)
    assert _stored_votes(s, pid) == 2
    assert worker.drain_scheduled() == 1
    assert s.conn.scalar(select(Rsvp.status).where(Rsvp.id == waiting.id)) == "expired"
    drain()
    after = _result(s, 0, pid)
    assert (_tally(after), after["voters"], after["revision"]) == ([0, 1], 1, 3)
    assert _stored_votes(s, pid) == 1
    assert _poll_events(s, pid)[-1]["options"] == [{"id": a, "votes": 0}, {"id": b, "votes": 1}]


def test_poll_that_has_ended_keeps_its_result_when_a_voter_leaves(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _outbox_worker(s, monkeypatch)
    _seats(s, 3)
    leaving = s.join(1, "leaving")
    s.join(2, "staying")
    closes = NOW + timedelta(minutes=10)
    ended, running = _poll(s, closes_at=closes), _poll(s)
    ended_id, running_id = ended.json()["id"], running.json()["id"]
    for actor in (1, 2):
        assert _ballot(s, actor, ended_id, _options(ended)[0]).status_code == 200
        assert _ballot(s, actor, running_id, _options(running)[0]).status_code == 200
    Clock.current = closes
    _leave(s, 1, leaving)
    assert _tally(_result(s, 0, ended_id)) == [2, 0]
    assert _tally(_result(s, 0, running_id)) == [1, 0]
    drain()
    kept = _result(s, 0, ended_id)
    assert (_tally(kept), kept["revision"], _stored_votes(s, ended_id)) == ([2, 0], 2, 2)
    assert (_result(s, 0, running_id)["revision"], _stored_votes(s, running_id)) == (3, 1)


def test_poll_of_a_cancelled_activity_keeps_every_vote(chat_schedule: Schedule) -> None:
    s = chat_schedule
    _seats(s, 3)
    s.join(1, "first")
    s.join(2, "second")
    created = _poll(s)
    pid, (a, _) = created.json()["id"], _options(created)
    assert _ballot(s, 1, pid, a).status_code == 200 and _ballot(s, 2, pid, a).status_code == 200
    cancel = s.client.post(_chat_root(s) + "/cancel", headers=s.headers(0), json={"version": 1})
    assert cancel.status_code == 200
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        for user in (1, 2):
            chat_service.drop_votes_after_rsvp_change(session, s.activities[0], s.users[user], "x")
    assert _stored_votes(s, pid) == 2
    for actor in (0, 1, 2):
        result = _result(s, actor, pid)
        assert (result["closed"], _tally(result), result["revision"]) == (True, [2, 0], 2)


def test_poll_member_who_rejoins_can_vote_again_and_a_late_cleanup_keeps_it(
    chat_schedule: Schedule, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = chat_schedule
    drain = _outbox_worker(s, monkeypatch)
    _seats(s, 2)
    first = s.join(1, "first")
    created = _poll(s)
    pid, (a, b) = created.json()["id"], _options(created)
    assert _ballot(s, 1, pid, a).status_code == 200
    Clock.current += timedelta(seconds=1)
    _leave(s, 1, first)
    Clock.current += timedelta(seconds=1)
    assert s.join(1, "again").status == "confirmed"
    # Back before the worker ran: the old vote is not counted and is not the member's choice.
    stale = _result(s, 1, pid)
    assert (_tally(stale), stale["my_option_id"], stale["revision"]) == ([0, 0], None, 1)
    voted = _ballot(s, 1, pid, b)
    assert (_tally(voted.json()), voted.json()["my_option_id"], voted.json()["revision"]) == (
        [0, 1],
        b,
        2,
    )
    assert _stored_votes(s, pid) == 1
    drain()
    # The leave event arrives late and finds only a vote made in the new seat.
    kept = _result(s, 1, pid)
    assert (_tally(kept), kept["my_option_id"], kept["revision"]) == ([0, 1], b, 2)
    assert _stored_votes(s, pid) == 1
    # A member who left and rejoined once the worker had run votes again as well.
    Clock.current += timedelta(seconds=1)
    _leave(s, 1, RsvpViewFixture(first.id, "confirmed", 3))
    drain()
    assert _tally(_result(s, 0, pid)) == [0, 0]
    Clock.current += timedelta(seconds=1)
    assert s.join(1, "third").status == "confirmed"
    assert _tally(_ballot(s, 1, pid, a).json()) == [1, 0]


def test_poll_pages_cost_the_same_queries_for_any_number_of_polls(chat_schedule: Schedule) -> None:
    s = chat_schedule
    _seats(s, 3)
    s.join(1, "member")
    ended = _poll(s, closes_at=NOW + timedelta(minutes=5))
    assert _ballot(s, 1, ended.json()["id"], _options(ended)[0]).status_code == 200
    Clock.current = NOW + timedelta(minutes=6)

    def statements() -> int:
        seen: list[str] = []

        def record(*args: object) -> None:
            seen.append(str(args[2]))

        event.listen(s.conn, "before_cursor_execute", record)
        try:
            page = s.client.get(_chat_root(s) + "/messages?limit=50", headers=s.headers(1))
        finally:
            event.remove(s.conn, "before_cursor_execute", record)
        assert page.status_code == 200
        return len(seen)

    one = _poll(s)
    assert _ballot(s, 1, one.json()["id"], _options(one)[0]).status_code == 200
    small = statements()
    for _ in range(3):
        extra = _poll(s)
        assert _ballot(s, 0, extra.json()["id"], _options(extra)[1]).status_code == 200
    polls = [
        m
        for m in s.client.get(_chat_root(s) + "/messages", headers=s.headers(1)).json()["items"]
        if m["kind"] == "poll"
    ]
    assert len(polls) == 5 and sum(m["poll"]["closed"] for m in polls) == 1
    assert statements() == small


def test_poll_purge_removes_options_and_votes_with_the_chat(chat_schedule: Schedule) -> None:
    s = chat_schedule
    s.join(1, "member")
    created = _poll(s)
    pid = created.json()["id"]
    assert _ballot(s, 1, pid, _options(created)[0]).status_code == 200
    counts = text(
        "SELECT (SELECT count(*) FROM chat_polls WHERE activity_id = :a), "
        "(SELECT count(*) FROM chat_poll_options o JOIN chat_polls p USING (message_id) "
        "WHERE p.activity_id = :a), "
        "(SELECT count(*) FROM chat_poll_votes v JOIN chat_polls p USING (message_id) "
        "WHERE p.activity_id = :a)"
    )
    assert tuple(s.conn.execute(counts, {"a": s.activities[0]}).one()) == (1, 2, 1)
    with Session(bind=s.conn, join_transaction_mode="create_savepoint") as session:
        assert chat_service.purge_expired(session, NOW + timedelta(days=30, hours=5)) >= 1
    assert tuple(s.conn.execute(counts, {"a": s.activities[0]}).one()) == (0, 0, 0)


def test_user_reminder_choices_start_from_defaults_and_follow_the_schedule(
    schedule: Schedule,
) -> None:
    defaults_url = "/api/v1/users/me/settings"
    first = schedule.client.patch(
        defaults_url, headers=schedule.headers(1), json={"extra_reminder_offsets": [180, 30]}
    )
    assert first.status_code == 200, first.text
    assert first.json()["extra_reminder_offsets"] == [30, 180]

    booking = schedule.join(1, "choose-reminders")
    url = f"/api/v1/rsvps/{booking.id}/reminders"

    def choices() -> list[int]:
        reply = schedule.client.get(
            "/api/v1/users/me/rsvps",
            headers=schedule.headers(1),
            params={"activity_id": str(schedule.activities[0])},
        )
        assert reply.status_code == 200, reply.text
        return cast(list[int], reply.json()["items"][0]["reminder_offsets"])

    def jobs() -> dict[str, tuple[str, datetime]]:
        rows = schedule.conn.execute(
            text("""
            SELECT idempotency_key, status, due_at FROM scheduled_tasks
            WHERE rsvp_id = :id AND kind = 'user_reminder'
        """),
            {"id": booking.id},
        )
        return {row.idempotency_key: (row.status, row.due_at) for row in rows}

    version_one = f"{booking.id}:user_reminder"
    assert choices() == [30, 180]
    assert jobs() == {
        f"{version_one}:30:1": ("pending", NOW + timedelta(hours=3, minutes=30)),
        f"{version_one}:180:1": ("pending", NOW + timedelta(hours=1)),
    }
    denied = schedule.client.put(url, headers=schedule.headers(2), json={"offsets": [60]})
    assert denied.status_code == 404
    for invalid in ([10], [30, 30], [30, "60"]):
        assert (
            schedule.client.put(
                url, headers=schedule.headers(1), json={"offsets": invalid}
            ).status_code
            == 422
        )
    for _ in range(2):
        reply = schedule.client.put(url, headers=schedule.headers(1), json={"offsets": [60]})
        assert reply.status_code == 200 and reply.json() == {"offsets": [60]}
    assert choices() == [60]
    assert jobs()[f"{version_one}:60:1"] == ("pending", NOW + timedelta(hours=3))
    assert jobs()[f"{version_one}:30:1"][0] == "cancelled"
    assert jobs()[f"{version_one}:180:1"][0] == "cancelled"

    _move(schedule, 1, NOW + timedelta(hours=6))
    assert choices() == [60]
    assert jobs()[f"{version_one}:60:1"][0] == "cancelled"
    assert jobs()[f"{version_one}:60:2"] == ("pending", NOW + timedelta(hours=5))
    response = schedule.client.put(url, headers=schedule.headers(1), json={"offsets": []})
    assert response.status_code == 200 and choices() == []
    assert all(status == "cancelled" for status, _ in jobs().values())
    assert _reminder_rows(schedule, booking.id)[f"{booking.id}:t2_standard:2"][0] == "pending"


# PR 3 (ADR 0026): the account checks that used to sit inside the role lookup stay the same.
# A deactivated account gets the same 401 AUTH_REQUIRED at every RSVP entry, before and after.


def _deactivate(schedule: Schedule, actor: int) -> None:
    schedule.conn.execute(
        text("UPDATE users SET account_status = 'disabled' WHERE id = :id"),
        {"id": schedule.users[actor]},
    )


def _assert_refused(response: ClientResponse) -> None:
    assert response.status_code == 401, response.text
    error = response.json()["error"]
    assert error.pop("request_id") == response.headers["X-Request-ID"]
    assert error == {"code": "AUTH_REQUIRED", "message": "Authentication failed"}


def _rows_of(schedule: Schedule, actor: int) -> tuple[int, int]:
    user = {"u": schedule.users[actor]}
    return (
        schedule.conn.scalar(text("SELECT count(*) FROM rsvps WHERE user_id = :u"), user),
        schedule.conn.scalar(
            text("SELECT count(*) FROM rsvp_request_receipts WHERE user_id = :u"), user
        ),
    )


def test_a_deactivated_account_cannot_join_or_enter_the_waitlist(schedule: Schedule) -> None:
    schedule.join(1, "seat")  # activity 0 is now full, so a join there enters the waitlist
    _deactivate(schedule, 2)
    for activity in (1, 0):  # an open seat, then the waitlist
        refused = schedule.client.post(
            f"/api/v1/activities/{schedule.activities[activity]}/rsvps",
            headers=schedule.headers(2, f"inactive-{activity}"),
            json={"version": 1},
        )
        _assert_refused(refused)
    assert _rows_of(schedule, 2) == (0, 0)


def test_an_unverified_email_cannot_join_or_enter_the_waitlist(schedule: Schedule) -> None:
    schedule.join(1, "seat")
    schedule.conn.execute(
        text("UPDATE users SET email_verified_at = NULL WHERE id = :id"),
        {"id": schedule.users[2]},
    )
    for activity in (1, 0):  # an open seat, then the waitlist
        denied = schedule.client.post(
            f"/api/v1/activities/{schedule.activities[activity]}/rsvps",
            headers=schedule.headers(2, f"unverified-{activity}"),
            json={"version": 1},
        )
        assert denied.status_code == 403, denied.text
        assert denied.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"
    assert _rows_of(schedule, 2) == (0, 0)


def test_a_deactivated_account_cannot_leave_or_change_its_rsvps(schedule: Schedule) -> None:
    booked = schedule.join(1, "seat")
    _deactivate(schedule, 1)
    rsvp = f"/api/v1/rsvps/{booked.id}"
    headers = schedule.headers(1)
    _assert_refused(schedule.client.put(f"{rsvp}/reminders", headers=headers, json={"offsets": []}))
    _assert_refused(
        schedule.client.post(f"{rsvp}/cancel", headers=headers, json={"version": booked.version})
    )
    _assert_refused(schedule.client.get("/api/v1/users/me/rsvps", headers=headers))
    seat = schedule.conn.execute(select(Rsvp.status, Rsvp.version).where(Rsvp.id == booked.id))
    assert seat.one() == ("confirmed", booked.version)


def test_promotion_skips_a_deactivated_account_which_cannot_accept_either(
    schedule: Schedule,
) -> None:
    seat = schedule.join(1, "seat")
    first = schedule.join(2, "first")
    second = schedule.join(3, "second")
    assert (first.status, second.status) == ("waitlisted", "waitlisted")
    _deactivate(schedule, 2)
    left = schedule.client.post(
        f"/api/v1/rsvps/{seat.id}/cancel",
        headers=schedule.headers(1),
        json={"version": seat.version},
    )
    assert left.status_code == 200, left.text

    def state(rsvp_id: UUID) -> tuple[str, int]:
        row = schedule.conn.execute(
            select(Rsvp.status, Rsvp.version).where(Rsvp.id == rsvp_id)
        ).one()
        return row.status, row.version

    assert state(first.id) == ("waitlisted", first.version)  # skipped, not offered
    status, version = state(second.id)
    assert status == "offered"
    _deactivate(schedule, 3)
    refused = schedule.client.post(
        f"/api/v1/rsvps/{second.id}/accept",
        headers=schedule.headers(3, "accept"),
        json={"version": version},
    )
    _assert_refused(refused)
    assert state(second.id) == ("offered", version)


def _viewer(schedule: Schedule, actor: int) -> tuple[list[str], str | None]:
    response = schedule.client.get(
        f"/api/v1/activities/{schedule.activities[0]}", headers=schedule.headers(actor)
    )
    assert response.status_code == 200, response.text
    viewer = response.json()["viewer"]
    return viewer["actions"], viewer["join_blocked"]


def _try_join(schedule: Schedule, actor: int, version: int = 1) -> tuple[int, str]:
    response = schedule.client.post(
        f"/api/v1/activities/{schedule.activities[0]}/rsvps",
        headers=schedule.headers(actor, f"again-{uuid4()}"),
        json={"version": version},
    )
    body = response.json()
    return response.status_code, body.get("status") or body["error"]["code"]


def test_an_expired_offer_can_join_again_on_the_same_row_without_priority(
    schedule: Schedule,
) -> None:
    member = schedule.join(1, "member")
    late = schedule.join(2, "late")
    cancel = schedule.client.post(
        f"/api/v1/rsvps/{member.id}/cancel",
        headers=schedule.headers(1),
        json={"version": member.version},
    )
    assert cancel.status_code == 200, cancel.text
    offered = schedule.conn.execute(select(Rsvp.version).where(Rsvp.id == late.id)).scalar_one()
    Clock.current = NOW + timedelta(hours=2)
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        service.expire(session, schedule.activities[0], late.id, offered, "expire")
    # Somebody else waits first; the one whose offer ran out goes behind them.
    schedule.join(3, "newcomer")
    schedule.join(1, "queued")
    Clock.current += timedelta(minutes=1)

    assert _viewer(schedule, 2) == (["join_waitlist"], None)
    assert _try_join(schedule, 2) == (201, "waitlisted")
    row = schedule.conn.execute(
        select(Rsvp.id, Rsvp.queued_at, Rsvp.offer_expires_at).where(
            Rsvp.activity_id == schedule.activities[0], Rsvp.user_id == schedule.users[2]
        )
    ).one()
    assert (row.id, row.queued_at, row.offer_expires_at) == (late.id, Clock.current, None)
    viewer = schedule.client.get(
        f"/api/v1/activities/{schedule.activities[0]}", headers=schedule.headers(2)
    ).json()["viewer"]
    assert viewer["rsvp"]["position"] == 2


def test_a_place_withdrawn_by_a_time_change_can_be_joined_again(schedule: Schedule) -> None:
    later = NOW + timedelta(hours=8)
    _move(schedule, 1, later, activity=1)
    first = schedule.join(1, "first")
    other = schedule.join(1, "other", activity=1, version=2)
    _move(schedule, 1, later)  # now both are at the same time: the first place is withdrawn
    left = schedule.client.post(
        f"/api/v1/rsvps/{other.id}/cancel",
        headers=schedule.headers(1),
        json={"version": other.version},
    )
    assert left.status_code == 200, left.text

    assert _viewer(schedule, 1) == (["join"], None)
    assert _try_join(schedule, 1, version=2) == (201, "confirmed")
    row = schedule.conn.execute(
        select(Rsvp.status, Rsvp.cancellation_reason, Rsvp.cancelled_at).where(Rsvp.id == first.id)
    ).one()
    assert tuple(row) == ("confirmed", None, None)


def test_a_person_the_host_removed_is_offered_no_way_to_join(schedule: Schedule) -> None:
    member = schedule.join(1, "member")
    removed = schedule.client.post(
        f"/api/v1/activities/{schedule.activities[0]}/rsvps/{member.id}/remove",
        headers=schedule.headers(0),
        json={"version": member.version},
    )
    assert removed.status_code == 200, removed.text

    assert _viewer(schedule, 1) == ([], "removed")
    listed = schedule.client.get(
        "/api/v1/activities", headers=schedule.headers(1), params={"limit": 100}
    ).json()["items"]
    mine = next(item for item in listed if item["id"] == str(schedule.activities[0]))
    assert (mine["viewer"]["actions"], mine["viewer"]["join_blocked"]) == ([], "removed")
    assert _try_join(schedule, 1) == (409, "RSVP_BLOCKED_BY_ORGANISER")
    # Somebody else is not affected.
    assert _viewer(schedule, 2) == (["join"], None)


@pytest.mark.parametrize("ended", ["expired", "withdrawn"])
def test_joining_an_invite_only_activity_again_needs_the_invite_again(
    schedule: Schedule, ended: str
) -> None:
    root = f"/api/v1/activities/{schedule.activities[0]}"
    first = schedule.join(1, "first")
    schedule.conn.execute(
        text("UPDATE activities SET visibility = 'invite_only' WHERE id = :id"),
        {"id": schedule.activities[0]},
    )
    schedule.conn.execute(
        text("UPDATE rsvps SET status = :status, cancellation_reason = :reason WHERE id = :id"),
        {
            "status": ended,
            "reason": "time_changed" if ended == "withdrawn" else None,
            "id": first.id,
        },
    )
    created = schedule.client.post(f"{root}/invites", headers=schedule.headers(0), json={})
    assert created.status_code == 201, created.text
    token = created.json()["token"]

    assert _try_join(schedule, 1) == (404, "ACTIVITY_NOT_FOUND")
    preview = schedule.client.post(
        f"{root}/invites/redeem", headers=schedule.headers(1), json={"token": token}
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["viewer"]["actions"] == ["join"]
    again = schedule.client.post(
        f"{root}/rsvps",
        headers=schedule.headers(1, "with-invite"),
        json={"version": 1, "invite_token": token},
    )
    assert again.status_code == 201, again.text
    assert (again.json()["id"], again.json()["status"]) == (str(first.id), "confirmed")


@pytest.mark.parametrize("still_open", [True, False])
def test_a_move_keeps_only_an_open_offer_confirmable_from_the_inbox(
    schedule: Schedule, monkeypatch: pytest.MonkeyPatch, still_open: bool
) -> None:
    member = schedule.join(1, "member")
    waiting = schedule.join(2, "waiting")
    cancel = schedule.client.post(
        f"/api/v1/rsvps/{member.id}/cancel",
        headers=schedule.headers(1),
        json={"version": member.version},
    )
    assert cancel.status_code == 200, cancel.text
    with Session(bind=schedule.conn, join_transaction_mode="create_savepoint") as session:
        offered = session.get_one(Rsvp, waiting.id)
        payload = {
            "user_id": str(offered.user_id),
            "activity_id": str(offered.activity_id),
            "rsvp_id": str(offered.id),
            "status": "offered",
            "reason": "offer",
            "version": offered.version,
        }
    monkeypatch.setattr(notifications_service, "get_engine", lambda: schedule.conn)
    notifications_service.enqueue_rsvp_update(uuid4(), payload, "offer-fixture")
    _move(schedule, 1, NOW + timedelta(hours=8))
    if not still_open:
        Clock.current = NOW + timedelta(hours=2)  # the deadline; no worker has marked it yet

    def inbox_offer() -> dict[str, object] | None:
        page = schedule.client.get("/api/v1/notifications", headers=schedule.headers(2))
        assert page.status_code == 200, page.text
        found: dict[str, object] | None = next(
            item for item in page.json()["items"] if item["kind"] == "rsvp_offer"
        )["offer"]
        return found

    version = schedule.conn.execute(select(Rsvp.version).where(Rsvp.id == waiting.id)).scalar_one()
    offer = inbox_offer()
    if not still_open:
        assert offer is None
        return
    assert offer is not None and offer["version"] == version
    accepted = schedule.client.post(
        f"/api/v1/rsvps/{waiting.id}/accept",
        headers=schedule.headers(2, "accept-after-move"),
        json={"version": offer["version"]},
    )
    assert accepted.status_code == 200, accepted.text
    # An accepted offer is over.
    assert inbox_offer() is None
