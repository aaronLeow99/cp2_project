from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

LEASE = timedelta(minutes=2)
MAX_ATTEMPTS = 5
# Outbox events sent to an outside provider by the delivery drain (notifications queue).
DELIVERY_EVENTS = "('notification.send', 'email.send')"


class Queue(StrEnum):
    OUTBOX = "outbox_events"
    SCHEDULED = "scheduled_tasks"


@dataclass(frozen=True)
class Claim:
    queue: Queue
    id: UUID
    key: str
    kind: str
    version: int
    payload: dict[str, object]
    correlation_id: str
    attempts: int
    locked_until: datetime
    occurred_at: datetime


def enqueue_activity_update(
    session: Session, activity_id: UUID, status: str, version: int, request_id: str
) -> None:
    event_type = "activity.cancelled" if status == "cancelled" else "activity.updated"
    session.execute(
        text("""
        INSERT INTO outbox_events (id, event_type, event_version, aggregate_type, aggregate_id,
            payload, correlation_id, idempotency_key)
        VALUES (:id, :kind, 1, 'activity', :activity,
            jsonb_build_object('activity_id', CAST(:activity AS uuid),
                'status', CAST(:status AS text), 'version', CAST(:version AS integer)),
            :request, :key)
        ON CONFLICT (idempotency_key) DO NOTHING
        """),
        {
            "id": uuid4(),
            "kind": event_type,
            "activity": activity_id,
            "status": status,
            "version": version,
            "request": request_id,
            "key": f"{activity_id}:{event_type}:{version}",
        },
    )


def enqueue_email(
    session: Session, user_id: UUID, token_id: UUID, purpose: str, request_id: str
) -> None:
    """Queue one email for an email token. The payload never holds the token or the link."""
    session.execute(
        text("""
        INSERT INTO outbox_events (id, event_type, event_version, aggregate_type, aggregate_id,
            payload, correlation_id, idempotency_key)
        VALUES (:id, 'email.send', 1, 'user', :user,
            jsonb_build_object('token_id', CAST(:token AS uuid), 'purpose', CAST(:purpose AS text)),
            :request, :key)
        ON CONFLICT (idempotency_key) DO NOTHING
        """),
        {
            "id": uuid4(),
            "user": user_id,
            "token": token_id,
            "purpose": purpose,
            "request": request_id,
            "key": f"{token_id}:email.send",
        },
    )


def _due(queue: Queue) -> str:
    return "available_at" if queue == Queue.OUTBOX else "coalesce(next_attempt_at, due_at)"


def _implemented(queue: Queue, delivery: bool) -> str:
    if queue == Queue.OUTBOX:
        return f"event_type {'IN' if delivery else 'NOT IN'} {DELIVERY_EVENTS}"
    return (
        "kind = 'receipt_check'"
        if delivery
        else "kind IN ('offer_expiry', 't24_standard', 't2_standard', 'label_finalise')"
    )


def recover_expired(
    session: Session, queue: Queue, now: datetime, *, delivery: bool = False
) -> None:
    retry = "available_at" if queue == Queue.OUTBOX else "next_attempt_at"
    session.execute(
        text(f"""
        WITH expired AS (
            SELECT id FROM {queue}
            WHERE status = 'processing' AND locked_until <= :now AND {_implemented(queue, delivery)}
            ORDER BY locked_until, id LIMIT 100 FOR UPDATE SKIP LOCKED
        )
        UPDATE {queue} AS work
        SET status = CASE WHEN attempts >= :limit THEN 'failed' ELSE 'retry_pending' END,
            {retry} = :now, locked_until = NULL, last_error = 'LeaseExpired'
        FROM expired WHERE work.id = expired.id
    """),
        {"now": now, "limit": MAX_ATTEMPTS},
    )


def claim_next(
    session: Session, queue: Queue, now: datetime, *, delivery: bool = False
) -> Claim | None:
    if queue == Queue.OUTBOX:
        projection = """work.event_type, work.event_version, work.payload, work.correlation_id,
            work.created_at AS occurred_at"""
    else:
        projection = """work.kind AS event_type, 1 AS event_version,
            jsonb_build_object('activity_id', work.activity_id, 'rsvp_id', work.rsvp_id,
                'rsvp_version', work.rsvp_version) AS payload,
            CAST(work.id AS text) AS correlation_id, work.due_at AS occurred_at"""
    row = (
        session.execute(
            text(f"""
        WITH next AS (
            SELECT id FROM {queue}
            WHERE status IN ('pending', 'retry_pending') AND {_due(queue)} <= :now
                AND {_implemented(queue, delivery)}
            ORDER BY {_due(queue)}, id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE {queue} AS work SET status = 'processing', attempts = attempts + 1,
            locked_until = :locked_until
        FROM next WHERE work.id = next.id
        RETURNING work.id, work.idempotency_key, work.attempts, {projection}
    """),
            {"now": now, "locked_until": now + LEASE},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    return Claim(
        queue,
        row["id"],
        row["idempotency_key"],
        row["event_type"],
        row["event_version"],
        cast(dict[str, object], row["payload"]),
        row["correlation_id"],
        row["attempts"],
        now + LEASE,
        row["occurred_at"],
    )


def finish(session: Session, claim: Claim, now: datetime, error: str | None = None) -> bool:
    outbox = claim.queue == Queue.OUTBOX
    retry = "available_at" if outbox else "next_attempt_at"
    completed = "published_at" if outbox else "processed_at"
    success = "published" if outbox else "succeeded"
    status = (
        success
        if error is None
        else ("failed" if claim.attempts >= MAX_ATTEMPTS else "retry_pending")
    )
    return (
        session.scalar(
            text(f"""
        UPDATE {claim.queue} SET status = :status, locked_until = NULL, last_error = :error,
            {retry} = CASE WHEN :should_retry THEN :retry_at ELSE {retry} END,
            {completed} = CASE WHEN :did_succeed THEN :now ELSE {completed} END
        WHERE id = :id AND status = 'processing' AND attempts = :attempts
            AND locked_until = :locked_until AND locked_until > :now
        RETURNING id
    """),
            {
                "id": claim.id,
                "attempts": claim.attempts,
                "locked_until": claim.locked_until,
                "status": status,
                "should_retry": status == "retry_pending",
                "did_succeed": status == success,
                "error": error,
                "now": now,
                "retry_at": now + timedelta(seconds=30 * 2 ** (claim.attempts - 1)),
            },
        )
        is not None
    )
