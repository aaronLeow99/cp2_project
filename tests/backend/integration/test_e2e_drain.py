"""The real-stack outbox drain (`drain_fully` in tests/e2e/w3_fixtures.py) ends only on an idle
queue: a row another process still holds stops the journey with its event named."""

import importlib.util
import os
import sys
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import ModuleType
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Connection, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.outbox import repository, service
from gatherx.outbox.repository import Claim, Queue

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL and Redis"
    ),
]
FIXTURES = Path(__file__).parents[2] / "e2e" / "w3_fixtures.py"
NOW = datetime(2030, 1, 1, tzinfo=UTC)


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("w3_fixtures", FIXTURES)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


w3 = _load()


class _Engine:
    """`get_engine()` for `_rows`: the test's own connection, so it sees the temporary table."""

    def __init__(self, connection: Connection) -> None:
        self.connection = connection

    @contextmanager
    def connect(self) -> Iterator[Connection]:
        # As a pooled connection does on close: the read ends with its transaction.
        try:
            yield self.connection
        finally:
            self.connection.rollback()


@pytest.fixture
def local_queue(monkeypatch: pytest.MonkeyPatch) -> Iterator[Connection]:
    with get_engine().connect() as connection:
        with connection.begin():
            connection.execute(
                text("CREATE TEMP TABLE outbox_events (LIKE public.outbox_events INCLUDING ALL)")
            )
        monkeypatch.setattr(service, "get_engine", lambda: connection)
        monkeypatch.setattr(w3, "get_engine", lambda: _Engine(connection))
        try:
            yield connection
        finally:
            connection.rollback()
            with connection.begin():
                connection.execute(text("DROP TABLE pg_temp.outbox_events"))


def _claimed(conn: Connection) -> UUID:
    """One `rsvp.updated` row, claimed at NOW: `processing` with a lease until NOW + LEASE."""
    event = uuid4()
    with conn.begin():
        conn.execute(
            text("""
            INSERT INTO outbox_events (id, event_type, event_version, aggregate_type,
                aggregate_id, payload, correlation_id, idempotency_key, available_at)
            VALUES (:event, 'rsvp.updated', 1, 'rsvp', :event, '{}', 'fixture', :key, :now)
        """),
            {"event": event, "key": str(event), "now": NOW},
        )
    with Session(bind=conn) as session, session.begin():
        claim = repository.claim_next(session, Queue.OUTBOX, NOW)
        assert claim is not None and claim.id == event
    return event


def _step(at: datetime, handled: list[UUID]) -> Callable[[], int]:
    def consume(claim: Claim) -> None:
        handled.append(claim.id)

    return lambda: service.dispatch(Queue.OUTBOX, consume, now=lambda: at)


def test_a_row_another_process_still_holds_stops_the_drain(local_queue: Connection) -> None:
    event = _claimed(local_queue)
    handled: list[UUID] = []
    with pytest.raises(SystemExit) as stopped:
        w3.drain_fully(_step(NOW, handled), Queue.OUTBOX, at=NOW)
    assert handled == []
    assert str(stopped.value) == (
        f"outbox_events rows still processing: rsvp.updated {event} processing"
        f" (lease until {NOW + repository.LEASE:%Y-%m-%d %H:%M:%S%z})"
    )


def test_a_row_whose_lease_expired_is_taken_again_and_finished(local_queue: Connection) -> None:
    event = _claimed(local_queue)
    later = NOW + repository.LEASE + timedelta(seconds=1)
    handled: list[UUID] = []
    assert w3.drain_fully(_step(later, handled), Queue.OUTBOX, at=later) == 1
    assert handled == [event]
    with local_queue.begin():
        row = local_queue.execute(
            text("SELECT status, attempts, last_error FROM outbox_events WHERE id = :id"),
            {"id": event},
        ).one()
    assert tuple(row) == ("published", 2, None)
