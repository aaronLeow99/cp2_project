from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Protocol

import structlog
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.outbox import repository
from gatherx.outbox.repository import Claim, Queue
from gatherx.outbox.repository import enqueue as enqueue

logger = structlog.get_logger()


class Consumer(Protocol):
    def __call__(self, claim: Claim, /) -> None: ...


def dispatch(
    queue: Queue,
    consume: Consumer,
    *,
    batch_size: int = 25,
    kind: str | None = None,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> int:
    """Run consumers after releasing the claims transaction."""
    with Session(get_engine()) as session, session.begin():
        repository.recover_expired(session, queue, now(), kind=kind)
    processed = 0
    for _ in range(batch_size):
        with Session(get_engine()) as session, session.begin():
            claim = repository.claim_next(session, queue, now(), kind=kind)
        if claim is None:
            break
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
