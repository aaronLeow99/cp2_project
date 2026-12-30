from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from time import monotonic
from typing import Protocol

import structlog
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.outbox import repository
from gatherx.outbox.repository import Claim, Queue
from gatherx.outbox.repository import enqueue as enqueue

logger = structlog.get_logger()
# A run starts no new item after this many seconds: the worker kills a task at 100
# (`task_time_limit`), and the last item may wait for a slow server.
RUN_SECONDS = 60.0


class Consumer(Protocol):
    def __call__(self, claim: Claim, /) -> None: ...


def dispatch(
    queue: Queue,
    consume: Consumer,
    *,
    batch_size: int = 25,
    kind: str | None = None,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
    more: Callable[[str], None] | None = None,
    stop_after_failures: int | None = None,
) -> int:
    """Run consumers after releasing the claims transaction.

    A run that ends before it finds the queue empty calls `more` (with the last request id), so
    that the rest starts at once and not with the next minute scan. `stop_after_failures` in a
    row ends the run without `more`: the server behind the consumer does not answer, so the rest
    keeps its attempts and waits for the next scan.
    """
    started = monotonic()
    with Session(get_engine()) as session, session.begin():
        repository.recover_expired(session, queue, now(), kind=kind)
    processed = failures = 0
    request_id = None
    for _ in range(batch_size):
        with Session(get_engine()) as session, session.begin():
            claim = repository.claim_next(session, queue, now(), kind=kind)
        if claim is None:
            return processed
        request_id = claim.correlation_id
        error = None
        try:
            consume(claim)
        except Exception as exc:
            error = type(exc).__name__
            logger.warning(
                "job_attempt_failed",
                request_id=claim.correlation_id,
                queue=queue,
                job_id=str(claim.id),
                error_type=error,
            )
        with Session(get_engine()) as session, session.begin():
            finished = repository.finish(session, claim, now(), error)
        processed += int(finished and error is None)
        failures = 0 if error is None else failures + 1
        if failures == stop_after_failures:
            return processed
        if monotonic() - started >= RUN_SECONDS:
            break
    if more is not None and request_id is not None:
        more(request_id)
    return processed


def purge_old_work(session: Session, now: datetime) -> int:
    total = 0
    cutoff = now - timedelta(days=30)
    for queue in Queue:
        while True:
            with session.begin():
                removed = repository.purge_terminal_batch(session, queue, cutoff, 1000)
            if not removed:
                break
            total += removed
    return total
