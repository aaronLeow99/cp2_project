import json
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
from gatherx.integrations import expo_push, task_queue
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.notifications import service, templates
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp import repository as rsvp_repository
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import DeviceToken, User
from gatherx.outbox import service as outbox_service
from gatherx.outbox.repository import Queue
from gatherx.worker import dispatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("GATHERX_RUN_INTEGRATION") != "1", reason="Requires migrated PostgreSQL"
    ),
]

TITLE, VENUE, ADDRESS = "Rahsia futsal", "Dewan Tersembunyi", "7 Jalan Senyap"
HOST, GUEST = "Hana Hos", "Gita Tetamu"
# kind -> how its RSVP event looks; the reminders come from their own jobs.
EVENTS = {
    "rsvp_offer": ("offered", "offer"),
    "rsvp_changed": ("confirmed", "time_changed"),
    "venue_changed": ("confirmed", "venue_changed"),
    "rsvp_removed": ("withdrawn", "removed_by_host"),
    "activity_cancelled": ("withdrawn", "withdraw"),
}
REMINDERS = {"t24_standard": 20.0, "t2_standard": 1.5, "user_reminder": 1.5}
KINDS = [*EVENTS, *REMINDERS]
# Of these, the ones that are emailed too (owner, 2026-12-30).
EMAILED = ("t24_standard", "user_reminder")
# What the host does to a booking; all of EVENTS but the offer.
CHANGES = [kind for kind in EVENTS if kind != "rsvp_offer"]
HOUR = 3600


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

    def event(self, event: UUID, kind: str = "rsvp_offer", user: int = 0) -> bool:
        status, reason = EVENTS[kind]
        return service.enqueue_rsvp_update(
            event,
            {
                "user_id": str(self.users[user]),
                "activity_id": str(self.activity),
                "rsvp_id": str(self.rsvp),
                "status": status,
                "reason": reason,
                "version": 1,
            },
            "push-fixture",
        )

    def sql(self, statement: str, **values: object) -> None:
        self.db.execute(text(statement), values)

    def starts_in(self, hours: float) -> None:
        self.sql(
            "UPDATE activities SET time_range = tstzrange(now() + :start, now() + :end)"
            " WHERE id = :id",
            start=timedelta(hours=hours),
            end=timedelta(hours=hours + 1),
            id=self.activity,
        )

    def notify(self, kind: str, user: int = 0) -> bool:
        """Make the rows of `kind` as the worker would, with the booking in the state it needs."""
        if kind in EVENTS:
            return self.event(uuid4(), kind, user)
        self.sql("UPDATE rsvps SET status = 'confirmed' WHERE id = :id", id=self.rsvp)
        self.sql(
            "INSERT INTO rsvp_reminders VALUES (:id, 180) ON CONFLICT DO NOTHING", id=self.rsvp
        )
        self.starts_in(REMINDERS[kind])
        return service.enqueue_reminder(
            uuid4(),
            self.activity,
            self.rsvp,
            1,
            kind,
            "push-fixture",
            schedule_version=1,
            offset_minutes=180 if kind == "user_reminder" else None,
        )

    def host_plays(self) -> None:
        self.sql(
            "UPDATE rsvps SET user_id = :host, is_organiser = true, status = 'confirmed'"
            " WHERE id = :id",
            host=self.users[1],
            id=self.rsvp,
        )

    def rows(self, kind: str) -> dict[str, tuple[str, str | None]]:
        rows = self.db.execute(
            select(Notification.channel, Notification.status, Notification.last_error).where(
                Notification.activity_id == self.activity, Notification.kind == kind
            )
        )
        return {row.channel: (row.status, row.last_error) for row in rows}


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
                        display_name=name,
                    )
                    for id_, name in zip(users, (GUEST, HOST), strict=True)
                ]
            )
            category = session.scalars(select(Category.id).where(Category.code == "sports")).one()
            area = session.scalars(
                select(Region.id).where(Region.code == "my-kl-city-centre")
            ).one()
            session.add(
                Venue(
                    id=venue,
                    name=VENUE,
                    address=ADDRESS,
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
                    title=TITLE,
                    status="published",
                    description="",
                    min_players=1,
                    max_players=2,
                    waitlist_capacity=2,
                    fee_minor_units=0,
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

    def send(token: str, *, body: str, ttl: int) -> str:
        assert body == templates.push_text("rsvp_offer", "en") and ttl > 0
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
    monkeypatch.setattr(expo_push, "send", lambda _token, *, body, ttl: "old-ticket")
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
        lambda _token, *, body, ttl: pytest.fail("Attempted to send to revoked device"),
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


def _expo(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, object]]:
    """Every message as Expo would get it."""
    sent: list[dict[str, object]] = []

    def post(route: str, body: dict[str, object]) -> object:
        assert route == "send"
        sent.append(body)
        return {"status": "ok", "id": f"ticket-{len(sent)}"}

    monkeypatch.setattr(expo_push, "_post", post)
    return sent


@pytest.mark.parametrize("locale", [None, "en", "zh-CN", "ms"])
def test_inv20_a_push_is_in_the_persons_language_and_names_nothing(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch, locale: str | None
) -> None:
    """No activity, place, time, person or id reaches Expo and Google, for any kind."""
    setup.register()
    if locale:
        setup.sql(
            "INSERT INTO user_settings (user_id, locale) VALUES (:user, :locale)",
            user=setup.users[0],
            locale=locale,
        )
    sent = _expo(monkeypatch)
    for kind in KINDS:
        assert setup.notify(kind) is True, kind
        assert dispatch.drain_push() == 1
        assert setup.rows(kind)["push"] == ("submitted", None), kind
    assert [message["body"] for message in sent] == [
        templates.push_text(kind, locale or "en") for kind in KINDS
    ]
    slug = setup.db.scalar(select(Activity.public_slug).where(Activity.id == setup.activity))
    ids = [*setup.users, setup.activity, setup.rsvp, *setup.db.scalars(select(Notification.id))]
    for message in sent:
        assert set(message) == {"to", "title", "body", "channelId", "priority", "ttl", "data"}
        assert (message["title"], message["priority"]) == ("GatherX", "high")
        assert message["data"] == {"open": "notifications"}
        text_ = json.dumps(message, ensure_ascii=False)
        for secret in (TITLE, VENUE, ADDRESS, HOST, GUEST, slug, *map(str, ids)):
            assert str(secret) not in text_


@pytest.mark.parametrize(
    ("kind", "starts", "lives"),
    [
        ("t24_standard", 20, 18 * HOUR),  # until the 2 h reminder takes over
        ("t2_standard", 1.5, 1.5 * HOUR),
        ("user_reminder", 1.5, 1.5 * HOUR),
        # A reminder has nothing to say after the start, so it gets no full hour.
        ("t2_standard", 2 / 60, 120),
        ("user_reminder", 2 / 60, 120),
        *((kind, 2, 2 * HOUR) for kind in CHANGES),
        *((kind, 40, 40 * HOUR) for kind in CHANGES),
    ],
)
def test_a_push_lives_until_it_stops_being_useful(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch, kind: str, starts: float, lives: float
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    setup.notify(kind)
    setup.starts_in(starts)
    assert dispatch.drain_push() == 1
    _lives(sent, lives)


@pytest.mark.parametrize("minutes", [59, 2, -6])
@pytest.mark.parametrize("kind", CHANGES)
def test_a_change_has_a_full_hour_to_arrive_also_close_to_the_start_and_after_it(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch, kind: str, minutes: int
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    setup.notify(kind)
    setup.starts_in(minutes / 60)
    assert dispatch.drain_push() == 1
    assert sent[-1]["ttl"] == HOUR


@pytest.mark.parametrize("days", [28, 28.1, 61, 180])
@pytest.mark.parametrize("kind", CHANGES)
def test_a_push_about_a_far_activity_stays_within_what_firebase_accepts(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch, kind: str, days: float
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    setup.notify(kind)
    setup.starts_in(days * 24)
    assert dispatch.drain_push() == 1
    if days == 28:
        _lives(sent, 28 * 24 * HOUR)
    else:
        assert sent[-1]["ttl"] == 28 * 24 * HOUR == 2_419_200


def test_the_limit_of_firebase_holds_for_every_kind(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No offer or reminder is that long today; the limit does not depend on it."""
    setup.register()
    sent = _expo(monkeypatch)
    monkeypatch.setattr(
        service, "_push_deadline", lambda _session, _row, now: now + timedelta(days=180)
    )
    for kind in KINDS:
        setup.notify(kind)
        assert dispatch.drain_push() == 1
        assert setup.rows(kind)["push"] == ("submitted", None), kind
    assert [message["ttl"] for message in sent] == [2_419_200] * len(KINDS)


def _lives(sent: list[dict[str, object]], seconds: float) -> None:
    """The last message ends at least 10 s early, for the request itself, and never late.

    `now()` in the fixture is the start of its transaction, a few seconds ago."""
    ttl = sent[-1]["ttl"]
    assert isinstance(ttl, int) and seconds - 40 <= ttl <= seconds - 10


def test_an_offers_push_never_outlives_the_offer(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    offer = "UPDATE rsvps SET offer_expires_at = clock_timestamp() + :left WHERE id = :id"
    setup.sql(offer, left=timedelta(minutes=30), id=setup.rsvp)
    setup.notify("rsvp_offer")
    assert dispatch.drain_push() == 1
    _lives(sent, 1800)
    # Eight seconds left: the request could take longer than the offer.
    setup.sql("DELETE FROM notifications WHERE activity_id = :id", id=setup.activity)
    setup.sql(offer, left=timedelta(seconds=8), id=setup.rsvp)
    setup.notify("rsvp_offer")
    assert dispatch.drain_push() == 1 and len(sent) == 1
    assert setup.rows("rsvp_offer")["push"] == ("cancelled", "expired")
    # Over, but the worker has not marked it yet.
    setup.sql("DELETE FROM notifications WHERE activity_id = :id", id=setup.activity)
    setup.sql(offer, left=timedelta(seconds=-1), id=setup.rsvp)
    setup.notify("rsvp_offer")
    assert dispatch.drain_push() == 1 and len(sent) == 1
    assert setup.rows("rsvp_offer")["push"] == ("cancelled", "stale")


def test_a_late_24_hour_push_leaves_the_word_to_the_2_hour_one(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    setup.notify("t24_standard")
    setup.starts_in(1.9)
    assert dispatch.drain_push() == 1 and sent == []
    assert setup.rows("t24_standard")["push"] == ("cancelled", "expired")


def test_the_lifetime_follows_a_new_start_also_on_a_retry(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    post = expo_push._post

    def down(route: str, body: dict[str, object]) -> object:
        post(route, body)
        raise expo_push.PushError("ProviderUnavailable", retryable=True)

    monkeypatch.setattr(expo_push, "_post", down)
    setup.notify("rsvp_changed")
    # The row was made for a start in 3 hours; the host moved it before the push went out.
    setup.starts_in(40)
    assert dispatch.drain_push() == 0
    _lives(sent, 40 * HOUR)
    # And moved it again before the second try.
    setup.starts_in(5)
    setup.sql("UPDATE outbox_events SET available_at = now() - interval '1 second'")
    monkeypatch.setattr(expo_push, "_post", post)
    assert dispatch.drain_push() == 1
    _lives(sent, 5 * HOUR)
    assert len(sent) == 2


def test_inv24_the_push_switch_stops_only_the_reminders_the_person_set(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    for kind in KINDS:
        setup.notify(kind)
        # Off after the row was made: the setting is read when the push is sent.
        setup.sql(
            "INSERT INTO user_settings (user_id, push_notifications) VALUES (:user, false)"
            " ON CONFLICT DO NOTHING",
            user=setup.users[0],
        )
        assert dispatch.drain_push() == 1
        rows = setup.rows(kind)
        expected: tuple[str, str | None] = ("submitted", None)
        if kind == "user_reminder":
            expected = ("cancelled", "push_opt_out")
        assert rows["push"] == expected, kind
        # The switch is about the phone: the in-app notice, and the email of a kind that has
        # one, are made as before.
        assert rows["in_app"][0] == "delivered", kind
        if kind in EMAILED:
            assert rows["email"][0] == "queued", kind
        else:
            assert "email" not in rows, kind
    assert len(sent) == len(KINDS) - 1


# A host is never offered a place in their own activity, nor removed from it.
@pytest.mark.parametrize("kind", [k for k in KINDS if k not in ("rsvp_offer", "rsvp_removed")])
def test_a_host_who_plays_gets_no_push_about_their_own_change(setup: Fixture, kind: str) -> None:
    setup.host_plays()
    setup.register(index=1)
    own = kind in ("rsvp_changed", "venue_changed", "activity_cancelled")
    assert setup.notify(kind, user=1) is not own
    channels = {"in_app"} if own else {"in_app", "push"}
    if kind in EMAILED:
        channels.add("email")
    assert set(setup.rows(kind)) == channels


def _kicks(setup: Fixture, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Which dispatchers the worker wakes. Each wake-up must come after the commit."""
    kicks: list[str] = []

    def wake(name: str) -> None:
        def kick(_request_id: str) -> None:
            assert not setup.db.in_nested_transaction()
            kicks.append(name)

        monkeypatch.setattr(dispatch, f"kick_{name}", kick)

    for name in ("activity_events", "scheduled", "push"):
        wake(name)
    monkeypatch.setattr(dispatch, "publish_activity_event", lambda _claim: None)
    return kicks


def _queue_updates(setup: Fixture, count: int) -> None:
    status, reason = EVENTS["rsvp_changed"]
    for number in range(count):
        setup.sql(
            "INSERT INTO outbox_events (id, event_type, event_version, aggregate_type,"
            " aggregate_id, payload, correlation_id, idempotency_key)"
            " VALUES (gen_random_uuid(), 'rsvp.updated', 1, 'rsvp', :rsvp,"
            " CAST(:payload AS jsonb), 'push-fixture', :key)",
            rsvp=setup.rsvp,
            payload=json.dumps(
                {
                    "user_id": str(setup.users[0]),
                    "activity_id": str(setup.activity),
                    "rsvp_id": str(setup.rsvp),
                    "status": status,
                    "reason": reason,
                    "version": 1,
                }
            ),
            key=f"push-fixture:{number}",
        )


def test_a_queued_push_wakes_its_dispatcher_once_per_run(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    kicks = _kicks(setup, monkeypatch)
    _queue_updates(setup, 1)
    dispatch.drain_outbox()
    assert kicks == []  # no phone, so no push
    setup.register()
    setup.sql("DELETE FROM outbox_events")
    _queue_updates(setup, 3)
    dispatch.drain_outbox()
    assert kicks == ["push"]
    dispatch.drain_outbox()
    assert kicks == ["push"]


def test_a_due_reminder_wakes_the_push_dispatcher(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    kicks = _kicks(setup, monkeypatch)
    setup.sql("UPDATE rsvps SET status = 'confirmed' WHERE id = :id", id=setup.rsvp)
    setup.starts_in(1.5)
    for kind in ("t24_standard", "t2_standard"):
        setup.sql(
            "INSERT INTO scheduled_tasks (id, kind, activity_id, rsvp_id, rsvp_version, due_at,"
            " idempotency_key) VALUES (gen_random_uuid(), :kind, :activity, :rsvp, 1,"
            " now() - interval '1 minute', :key)",
            kind=kind,
            activity=setup.activity,
            rsvp=setup.rsvp,
            key=f"{setup.rsvp}:{kind}:1",
        )
    assert dispatch.drain_scheduled() == 2
    assert kicks == ["push"]


def test_a_run_that_leaves_work_behind_starts_the_next_one_at_once(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A cancellation for 60 people is three runs in a row, not three minutes."""
    setup.register()
    sent = _expo(monkeypatch)
    kicks = _kicks(setup, monkeypatch)
    _queue_updates(setup, 60)
    runs = {
        "activity_events": dispatch.drain_outbox,
        "push": dispatch.drain_push,
        "scheduled": dispatch.drain_scheduled,
    }
    runs["activity_events"]()
    for _ in range(40):  # what the worker does with the wake-ups, and no minute scan
        if not kicks:
            break
        runs[kicks.pop(0)]()
    assert len(sent) == 60 and not kicks
    left = "SELECT count(*) FROM outbox_events WHERE event_type <> 'notification.deliver'"
    assert setup.db.scalar(text(f"{left} AND status = 'pending'")) == 0


def test_a_full_push_run_wakes_the_next_one_and_the_last_one_does_not(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    kicks = _kicks(setup, monkeypatch)
    for _ in range(30):
        setup.notify("rsvp_changed")
    assert dispatch.drain_push() == 25 and kicks == ["push"]
    assert dispatch.drain_push() == 5 and kicks == ["push"]
    assert len(sent) == 30


def test_many_due_reminders_do_not_wait_for_the_next_scan(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    kicks = _kicks(setup, monkeypatch)
    for version in range(30):
        setup.sql(
            "INSERT INTO scheduled_tasks (id, kind, activity_id, rsvp_id, rsvp_version, due_at,"
            " idempotency_key) VALUES (gen_random_uuid(), 't2_standard', :activity, :rsvp, 1,"
            " now() - interval '1 minute', :key)",
            activity=setup.activity,
            rsvp=setup.rsvp,
            key=f"{setup.rsvp}:t2_standard:{version}",
        )
    assert dispatch.drain_scheduled() == 25 and kicks == ["scheduled"]
    assert dispatch.drain_scheduled() == 5 and kicks == ["scheduled"]


def test_an_expo_outage_ends_the_run_early_and_keeps_the_attempts_of_the_rest(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Each unanswered call costs its timeout, and the worker has other work."""
    setup.register()
    kicks = _kicks(setup, monkeypatch)
    for _ in range(30):
        setup.notify("rsvp_changed")
    calls: list[str] = []

    def down(route: str, _body: dict[str, object]) -> object:
        calls.append(route)
        raise expo_push.PushError("ProviderUnavailable", retryable=True)

    monkeypatch.setattr(expo_push, "_post", down)
    assert dispatch.drain_push() == 0
    assert len(calls) == 2 and kicks == []
    attempts = setup.db.execute(
        text(
            "SELECT attempts, count(*) AS rows FROM outbox_events"
            " WHERE event_type = 'notification.send' GROUP BY attempts ORDER BY attempts"
        )
    )
    assert [tuple(row) for row in attempts] == [(0, 28), (1, 2)]


def test_a_rejected_phone_does_not_end_the_run(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    for _ in range(4):
        setup.notify("rsvp_changed")
    calls: list[str] = []

    def refused(route: str, _body: dict[str, object]) -> object:
        calls.append(route)
        return {"status": "error", "details": {"error": "MessageTooBig"}}

    monkeypatch.setattr(expo_push, "_post", refused)
    assert dispatch.drain_push() == 4 and len(calls) == 4


def test_a_slow_run_stops_before_the_worker_kills_it(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    for _ in range(3):
        setup.notify("t24_standard")
    more: list[str] = []
    seen: list[str] = []
    monkeypatch.setattr(outbox_service, "RUN_SECONDS", 0.0)
    done = outbox_service.dispatch(
        Queue.OUTBOX,
        lambda claim: seen.append(claim.kind),
        kind="notification.deliver",
        more=more.append,
    )
    assert done == 1 and len(seen) == 1 and more == ["push-fixture"]


def test_a_broker_that_is_down_does_not_undo_the_work(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The wake-up is only faster; the minute scan still delivers."""
    setup.register()
    monkeypatch.setattr(dispatch, "publish_activity_event", lambda _claim: None)

    def unavailable(_name: str) -> object:
        raise ConnectionError("fixture")

    monkeypatch.setattr(task_queue, "import_module", unavailable)
    _queue_updates(setup, 1)
    assert dispatch.drain_outbox() == 2
    sent = _expo(monkeypatch)
    assert dispatch.drain_push() == 1 and len(sent) == 1


def _move(setup: Fixture, hours: float) -> None:
    """The host moves the activity, with the booking's holder keeping the offer."""
    starts = datetime.now(UTC) + timedelta(hours=hours)
    response = setup.client.patch(
        f"/api/v1/activities/{setup.activity}",
        headers=setup.headers(1),
        json={
            "version": 1,
            "starts_at": starts.isoformat(),
            "ends_at": (starts + timedelta(hours=1)).isoformat(),
        },
    )
    assert response.status_code == 200, response.text


def test_a_move_does_not_cancel_the_unsent_push_of_an_offer_that_stays_open(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    setup.notify("rsvp_offer")
    _move(setup, 30)
    assert dispatch.drain_push() == 1 and len(sent) == 1
    assert setup.rows("rsvp_offer")["push"] == ("submitted", None)


def test_the_push_of_an_accepted_offer_stays_unsent(
    setup: Fixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    setup.register()
    sent = _expo(monkeypatch)
    setup.notify("rsvp_offer")
    setup.sql("UPDATE rsvps SET status = 'confirmed', version = 2 WHERE id = :id", id=setup.rsvp)
    assert dispatch.drain_push() == 1 and sent == []
    assert setup.rows("rsvp_offer")["push"] == ("cancelled", "stale")
