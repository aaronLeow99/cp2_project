import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine, get_session
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.integrations import expo_push
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.notifications import service
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import repository as rsvp_repository
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import DeviceToken, User
from gatherx.outbox import service as outbox_service
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("GATHERX_RUN_INTEGRATION") != "1", reason="Requires migrated PostgreSQL"
    ),
]


@dataclass(frozen=True)
class Fixture:
    db: Connection
    client: TestClient
    users: tuple[UUID, UUID]
    secret: str
    activity: UUID
    rsvp: UUID

    def headers(self, index: int = 0) -> dict[str, str]:
        token = issue_access_token(self.users[index], self.secret, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def register(self, index: int = 0) -> str:
        response = self.client.post(
            "/api/v1/devices",
            headers=self.headers(index),
            json={
                "expo_token": "ExpoPushToken[push-fixture]",
            },
        )
        assert response.status_code == 200, response.text
        assert set(response.json()) == {"id"}
        return str(response.json()["id"])

    def event(self, event: UUID) -> None:
        service.enqueue_rsvp_update(
            event,
            {
                "user_id": str(self.users[0]),
                "activity_id": str(self.activity),
                "rsvp_id": str(self.rsvp),
                "status": "offered",
                "reason": "offer",
            },
            "push-fixture",
        )


@pytest.fixture
def setup(monkeypatch: pytest.MonkeyPatch) -> Iterator[Fixture]:
    users = (uuid4(), uuid4())
    venue, activity, rsvp = uuid4(), uuid4(), uuid4()
    secret = token_urlsafe(48)
    now = datetime.now(UTC)
    interval = Range(now + timedelta(hours=3), now + timedelta(hours=4))
    with get_engine().connect() as db:
        transaction = db.begin()
        for table in ("outbox_events", "scheduled_tasks"):
            db.execute(text(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)"))
        with Session(bind=db, join_transaction_mode="create_savepoint") as session, session.begin():
            session.add_all(
                [
                    User(
                        id=id_,
                        email=f"{id_.hex}@example.com",
                        password_hash="fixture",
                        display_name="Push fixture",
                    )
                    for id_ in users
                ]
            )
            category = session.scalars(select(Category.id).where(Category.code == "sports")).one()
            area = session.scalars(
                select(Region.id).where(Region.code == "my-kl-city-centre")
            ).one()
            session.add(
                Venue(
                    id=venue,
                    name="Fixture",
                    address="Fixture",
                    area_id=area,
                    location="SRID=4326;POINT(0 0)",
                )
            )
            session.flush()
            session.add(
                Activity(
                    id=activity,
                    organiser_id=users[1],
                    category_id=category,
                    venue_id=venue,
                    time_range=interval,
                    title="Fixture",
                    description="",
                    min_players=1,
                    max_players=2,
                    waitlist_capacity=2,
                    fee_minor_units=0,
                    skill_min=1,
                    skill_max=5,
                )
            )
            session.flush()
            session.add(
                Rsvp(
                    id=rsvp,
                    user_id=users[0],
                    activity_id=activity,
                    status="offered",
                    time_range=interval,
                    offer_expires_at=now + timedelta(hours=2),
                )
            )

        def get_test_session() -> Iterator[Session]:
            with Session(bind=db, join_transaction_mode="create_savepoint") as session:
                yield session

        monkeypatch.setitem(app.dependency_overrides, get_session, get_test_session)
        monkeypatch.setitem(app.dependency_overrides, get_signing_key, lambda: secret)
        monkeypatch.setattr(service, "get_engine", lambda: db)
        monkeypatch.setattr(outbox_service, "get_engine", lambda: db)
        try:
            with TestClient(app) as client:
                yield Fixture(db, client, users, secret, activity, rsvp)
        finally:
            transaction.rollback()


def test_device_registration_is_repeatable_and_owner_scoped(setup: Fixture) -> None:
    id_ = setup.register()
    assert setup.register() == id_
    conflict = setup.client.post(
        "/api/v1/devices",
        headers=setup.headers(1),
        json={
            "expo_token": "ExpoPushToken[push-fixture]",
        },
    )
    assert conflict.status_code == 409
    assert (
        setup.client.delete(f"/api/v1/devices/{id_}", headers=setup.headers(1)).status_code == 404
    )
    for _ in range(2):
        assert (
            setup.client.delete(f"/api/v1/devices/{id_}", headers=setup.headers()).status_code
            == 204
        )
    assert setup.register(index=1) == id_
    assert setup.db.scalar(select(DeviceToken.generation).where(DeviceToken.id == UUID(id_))) == 2


def test_inv08_replay_sends_once_and_schedules_receipt(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    with (
        Session(bind=setup.db, join_transaction_mode="create_savepoint") as session,
        session.begin(),
    ):
        rsvp_repository.enqueue_update(
            session,
            session.get_one(Rsvp, setup.rsvp),
            "push-fixture",
            "offer",
        )
    event = setup.db.scalar(text("SELECT id FROM outbox_events WHERE event_type='rsvp.updated'"))
    assert isinstance(event, UUID)
    monkeypatch.setattr(dispatch, "publish_activity_event", lambda _claim: None)
    # The RSVP event, then the `notification.created` its in-app row queued (T-W5.02).
    assert dispatch.drain_outbox() == 2
    setup.event(event)
    sent: list[str] = []

    def send(token: str, *, kind: str) -> str:
        assert kind == "rsvp_offer"
        sent.append(token)
        return "fixture-ticket"

    monkeypatch.setattr(expo_push, "send", send)
    assert dispatch.drain_push() == 1
    assert dispatch.drain_push() == 0
    assert len(sent) == 1
    notification = select(Notification.status).where(
        Notification.rsvp_id == setup.rsvp, Notification.channel == "push"
    )
    row = setup.db.execute(notification.add_columns(Notification.submitted_at)).one()
    due = setup.db.scalar(text("SELECT due_at FROM scheduled_tasks WHERE kind='receipt_check'"))
    assert row.status == "submitted" and due == row.submitted_at + timedelta(minutes=15)
    assert dispatch.drain_receipts() == 0
    setup.db.execute(text("UPDATE scheduled_tasks SET due_at = now() - interval '1 minute'"))

    def pending(_ticket: str) -> None:
        raise expo_push.PushError("ReceiptPending", retryable=True)

    monkeypatch.setattr(expo_push, "receipt", pending)
    assert dispatch.drain_receipts() == 0
    assert setup.db.scalar(notification) == "submitted"
    assert setup.db.scalar(text("SELECT status FROM scheduled_tasks")) == "retry_pending"
    setup.db.execute(
        text("UPDATE scheduled_tasks SET next_attempt_at = now() - interval '1 minute'")
    )
    monkeypatch.setattr(expo_push, "receipt", lambda _ticket: None)
    assert dispatch.drain_receipts() == 1
    assert setup.db.scalar(notification) == "provider_accepted"


@pytest.mark.parametrize("renewed", [False, True])
def test_device_not_registered_only_revokes_the_matching_generation(
    setup: Fixture,
    monkeypatch: pytest.MonkeyPatch,
    renewed: bool,
) -> None:
    id_ = setup.register()
    setup.event(uuid4())
    monkeypatch.setattr(expo_push, "send", lambda _token, *, kind: "old-ticket")
    assert dispatch.drain_push() == 1
    if renewed:
        assert (
            setup.client.delete(f"/api/v1/devices/{id_}", headers=setup.headers()).status_code
            == 204
        )
        assert setup.register(index=1) == id_

    def receipt(_ticket: str) -> None:
        raise expo_push.PushError("DeviceNotRegistered")

    monkeypatch.setattr(expo_push, "receipt", receipt)
    setup.db.execute(text("UPDATE scheduled_tasks SET due_at = now() - interval '1 minute'"))
    assert dispatch.drain_receipts() == 1
    assert (
        setup.db.scalar(
            select(Notification.status).where(
                Notification.rsvp_id == setup.rsvp, Notification.channel == "push"
            )
        )
        == "failed"
    )
    row = setup.db.execute(
        select(DeviceToken.push_capable, DeviceToken.generation).where(
            DeviceToken.id == UUID(id_),
        )
    ).one()
    assert row.push_capable is renewed and row.generation == (2 if renewed else 1)


def test_revoked_registration_is_not_sent(setup: Fixture, monkeypatch: pytest.MonkeyPatch) -> None:
    id_ = setup.register()
    setup.event(uuid4())
    assert setup.client.delete(f"/api/v1/devices/{id_}", headers=setup.headers()).status_code == 204
    monkeypatch.setattr(
        expo_push,
        "send",
        lambda _token, *, kind: pytest.fail("Attempted to send to revoked device"),
    )
    assert dispatch.drain_push() == 1
    assert (
        setup.db.scalar(
            select(Notification.status).where(
                Notification.rsvp_id == setup.rsvp, Notification.channel == "push"
            )
        )
        == "cancelled"
    )
