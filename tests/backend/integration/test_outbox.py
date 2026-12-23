import json
import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID, uuid4

import pytest
from redis import Redis
from redis.client import PubSub
from sqlalchemy import Connection, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.redis_client import get_redis
from gatherx.integrations import realtime
from gatherx.outbox import repository, service
from gatherx.outbox.repository import Claim, Queue

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL and Redis"
    ),
]
NOW = datetime(2030, 1, 1, tzinfo=UTC)
# The six outbox events the activity sockets get (ADR 0021), written out rather than read from
# worker.PUSHED_EVENTS, so dropping one from the code fails the test below.
PUSHED = (
    "activity.cancelled",
    "activity.updated",
    "chat.message_created",
    "chat.poll_updated",
    "notification.created",
    "rsvp.updated",
)


@pytest.fixture
def local_queue(monkeypatch: pytest.MonkeyPatch) -> Iterator[Connection]:
    with get_engine().connect() as connection:
        with connection.begin():
            connection.execute(
                text("CREATE TEMP TABLE outbox_events (LIKE public.outbox_events INCLUDING ALL)")
            )
            connection.execute(
                text(
                    "CREATE TEMP TABLE scheduled_tasks (LIKE public.scheduled_tasks INCLUDING ALL)"
                )
            )
        monkeypatch.setattr(service, "get_engine", lambda: connection)
        try:
            yield connection
        finally:
            connection.rollback()
            with connection.begin():
                connection.execute(
                    text("DROP TABLE pg_temp.outbox_events, pg_temp.scheduled_tasks")
                )


def _event(conn: Connection) -> tuple[UUID, UUID]:
    event, activity = uuid4(), uuid4()
    with conn.begin():
        conn.execute(
            text("""
            INSERT INTO outbox_events (id, event_type, event_version, aggregate_type,
                aggregate_id, payload, correlation_id, idempotency_key, available_at)
            VALUES (:event, 'rsvp.updated', 1, 'rsvp', :event,
                jsonb_build_object('activity_id', CAST(:activity AS uuid)), 'fixture', :key, :now)
        """),
            {"event": event, "activity": activity, "key": str(event), "now": NOW},
        )
    return event, activity


def test_expired_lease_may_be_reclaimed_and_stale_claim_cannot_finish(
    local_queue: Connection,
) -> None:
    event, _ = _event(local_queue)
    with Session(bind=local_queue) as session, session.begin():
        old = repository.claim_next(session, Queue.OUTBOX, NOW)
        assert old is not None and old.id == event
    with Session(bind=local_queue) as session, session.begin():
        assert repository.claim_next(session, Queue.OUTBOX, NOW) is None
        later = NOW + repository.LEASE + timedelta(seconds=1)
        repository.recover_expired(session, Queue.OUTBOX, later)
        new = repository.claim_next(session, Queue.OUTBOX, later)
        assert new is not None and new.attempts == 2
        assert not repository.finish(session, old, later)
        assert repository.finish(session, new, later)


@pytest.mark.parametrize("queue", [Queue.OUTBOX, Queue.SCHEDULED])
def test_expired_claim_cannot_finish_before_recovery(local_queue: Connection, queue: Queue) -> None:
    if queue == Queue.OUTBOX:
        job, _ = _event(local_queue)
    else:
        job = uuid4()
        with local_queue.begin():
            local_queue.execute(
                text("""
                INSERT INTO scheduled_tasks (id, kind, activity_id, due_at, idempotency_key)
                VALUES (:id, 'offer_expiry', :id, :now, :key)
                """),
                {"id": job, "now": NOW, "key": str(job)},
            )
    expired_at = NOW + repository.LEASE
    with Session(bind=local_queue) as session, session.begin():
        old = repository.claim_next(session, queue, NOW)
        assert old is not None and old.id == job
    with Session(bind=local_queue) as session, session.begin():
        assert not repository.finish(session, old, expired_at)
        status = text(f"SELECT status FROM {queue} WHERE id = :id")
        assert session.scalar(status, {"id": job}) == "processing"
        repository.recover_expired(session, queue, expired_at)
        repository.recover_expired(session, queue, expired_at)
        assert session.scalar(status, {"id": job}) == "retry_pending"
        new = repository.claim_next(session, queue, expired_at)
        assert new is not None and new.attempts == 2
        assert not repository.finish(session, old, expired_at)
        assert repository.finish(session, new, expired_at)


def test_inv17_redis_failure_retries_and_preserves_outbox(
    local_queue: Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    event, activity = _event(local_queue)
    real = get_redis()
    unavailable = Redis(host="127.0.0.1", port=1, socket_connect_timeout=0.05, socket_timeout=0.05)
    with monkeypatch.context() as patch:
        patch.setattr(realtime, "get_redis", lambda: unavailable)
        assert service.dispatch(Queue.OUTBOX, realtime.publish_activity_event, now=lambda: NOW) == 0
    with local_queue.begin():
        row = local_queue.execute(
            text("SELECT status, attempts FROM outbox_events WHERE id=:id"), {"id": event}
        ).one()
        assert row == ("retry_pending", 1)
    assert service.dispatch(Queue.OUTBOX, realtime.publish_activity_event, now=lambda: NOW) == 0
    later = NOW + timedelta(minutes=1)
    try:
        open_subscription = cast(Callable[..., PubSub], real.pubsub)
        with open_subscription(ignore_subscribe_messages=True) as subscriber:
            subscribe = cast(Callable[[str], None], subscriber.subscribe)
            subscribe(f"gatherx:activity:{activity}")
            subscriber.get_message(timeout=1)
            assert (
                service.dispatch(Queue.OUTBOX, realtime.publish_activity_event, now=lambda: later)
                == 1
            )
            message = subscriber.get_message(timeout=2)
            assert message is not None and json.loads(message["data"])["event_id"] == str(event)
            replay = Claim(
                Queue.OUTBOX,
                event,
                str(event),
                "rsvp.updated",
                1,
                {"activity_id": str(activity)},
                "fixture",
                2,
                later,
                NOW,
            )
            realtime.publish_activity_event(replay)
            assert subscriber.get_message(timeout=0.1) is None
    finally:
        real.delete(f"gatherx:broker-publish:{event}")
        unavailable.close()


def test_dispatch_bounds_retries(local_queue: Connection) -> None:
    event, _ = _event(local_queue)

    def fail(claim: Claim) -> None:
        raise RuntimeError("Fixture failure")

    for hour in range(repository.MAX_ATTEMPTS + 1):
        instant = NOW + timedelta(hours=hour)
        assert service.dispatch(Queue.OUTBOX, fail, now=lambda: instant) == 0
    with local_queue.begin():
        row = local_queue.execute(
            text("SELECT status, attempts FROM outbox_events WHERE id=:id"), {"id": event}
        ).one()
        assert row == ("failed", repository.MAX_ATTEMPTS)


def test_only_listed_events_reach_the_activity_channel(
    local_queue: Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every listed outbox event is published to its activity channel. Another kind reaches no
    one: it is logged as an error without its payload and finished, so the queue moves on."""
    from structlog.testing import capture_logs

    from gatherx.modules.notifications import service as notifications_service
    from gatherx.worker import dispatch as worker

    # rsvp.updated also queues notifications; that path has its own tests.
    monkeypatch.setattr(notifications_service, "enqueue_rsvp_update", lambda *_: None)
    activity, person = uuid4(), uuid4()
    events = {kind: uuid4() for kind in [*PUSHED, "fixture.unlisted"]}
    with local_queue.begin():
        for kind, event in events.items():
            local_queue.execute(
                text("""
                INSERT INTO outbox_events (id, event_type, event_version, aggregate_type,
                    aggregate_id, payload, correlation_id, idempotency_key, available_at)
                VALUES (:event, :kind, 1, 'activity', :activity,
                    jsonb_build_object('activity_id', CAST(:activity AS uuid),
                        'user_id', CAST(:person AS uuid), 'status', 'confirmed'),
                    'fixture', :key, :now)
            """),
                {
                    "event": event,
                    "kind": kind,
                    "activity": activity,
                    "person": person,
                    "key": str(event),
                    "now": NOW,
                },
            )
    real = get_redis()
    try:
        open_subscription = cast(Callable[..., PubSub], real.pubsub)
        with open_subscription(ignore_subscribe_messages=True) as subscriber:
            subscribe = cast(Callable[[str], None], subscriber.subscribe)
            subscribe(f"gatherx:activity:{activity}")
            subscriber.get_message(timeout=1)
            with capture_logs() as logs:
                handled = service.dispatch(Queue.OUTBOX, worker._activity_event, now=lambda: NOW)
            assert handled == len(events)
            published = []
            while (message := subscriber.get_message(timeout=1)) is not None:
                published.append(json.loads(message["data"])["event_type"])
        assert sorted(published) == list(PUSHED)
        assert [entry for entry in logs if entry["log_level"] == "error"] == [
            {
                "event": "realtime_event_not_listed",
                "event_type": "fixture.unlisted",
                "event_id": str(events["fixture.unlisted"]),
                "log_level": "error",
            }
        ]
        with local_queue.begin():
            rows = local_queue.execute(
                text("SELECT DISTINCT status, last_error FROM outbox_events")
            ).all()
        assert [tuple(row) for row in rows] == [("published", None)]  # finished, none to retry
    finally:
        real.delete(*(f"gatherx:broker-publish:{event}" for event in events.values()))
