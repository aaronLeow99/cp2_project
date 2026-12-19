from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import bindparam, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session

LEASE = timedelta(minutes=2)
MAX_ATTEMPTS = 5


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


def enqueue(
    session: Session,
    *,
    event_type: str,
    aggregate_type: str,
    aggregate_id: UUID,
    payload: dict[str, object],
    request_id: str,
    key: str,
    event_version: int = 1,
) -> None:
    """Insert one event in the caller's transaction, idempotently by its stable key."""
    session.execute(
        text("""
        INSERT INTO outbox_events (id, event_type, event_version, aggregate_type, aggregate_id,
            payload, correlation_id, idempotency_key)
        VALUES (:id, :event_type, :event_version, :aggregate_type, :aggregate_id,
            :payload, :request_id, :key)
        ON CONFLICT (idempotency_key) DO NOTHING
        """).bindparams(bindparam("payload", type_=JSONB)),
        {
            "id": uuid4(),
            "event_type": event_type,
            "event_version": event_version,
            "aggregate_type": aggregate_type,
            "aggregate_id": aggregate_id,
            "payload": payload,
            "request_id": request_id,
            "key": key,
        },
    )


def enqueue_activity_update(
    session: Session, activity_id: UUID, status: str, version: int, request_id: str
) -> None:
    event_type = "activity.cancelled" if status == "cancelled" else "activity.updated"
    enqueue(
        session,
        event_type=event_type,
        aggregate_type="activity",
        aggregate_id=activity_id,
        payload={"activity_id": str(activity_id), "status": status, "version": version},
        request_id=request_id,
        key=f"{activity_id}:{event_type}:{version}",
    )


def enqueue_chat_notice(
    session: Session,
    activity_id: UUID,
    code: str,
    params: dict[str, str] | None,
    key: str,
    request_id: str,
) -> None:
    """Ask the chat to post one system notice; the worker composes it idempotently by `key`."""
    enqueue(
        session,
        event_type="chat.system_message",
        aggregate_type="activity",
        aggregate_id=activity_id,
        payload={"activity_id": str(activity_id), "code": code, "params": params},
        request_id=request_id,
        key=key,
    )


def enqueue_email(
    session: Session, user_id: UUID, token_id: UUID, purpose: str, request_id: str
) -> None:
    """Queue one email per token with only its lookup ID and purpose."""
    enqueue(
        session,
        event_type="email.send",
        aggregate_type="user",
        aggregate_id=user_id,
        payload={"token_id": str(token_id), "purpose": purpose},
        request_id=request_id,
        key=f"{token_id}:email.send",
    )


def _due(queue: Queue) -> str:
    return "available_at" if queue == Queue.OUTBOX else "coalesce(next_attempt_at, due_at)"


def _implemented(queue: Queue, kind: str | None) -> str:
    if kind is not None:
        column = "event_type" if queue == Queue.OUTBOX else "kind"
        return f"{column} = :kind"
    if queue == Queue.OUTBOX:
        return (
            "event_type NOT IN ('notification.send', 'notification.deliver', 'email.send', "
            "'attendance.verified', 'badge.awarded')"
        )
    return (
        "kind IN ('offer_expiry', 't24_standard', 't2_standard', 'user_reminder', 'label_finalise')"
    )


def recover_expired(
    session: Session, queue: Queue, now: datetime, *, kind: str | None = None
) -> None:
    retry = "available_at" if queue == Queue.OUTBOX else "next_attempt_at"
    session.execute(
        text(f"""
        WITH expired AS (
            SELECT id FROM {queue}
            WHERE status = 'processing' AND locked_until <= :now AND {_implemented(queue, kind)}
            ORDER BY locked_until, id LIMIT 100 FOR UPDATE SKIP LOCKED
        )
        UPDATE {queue} AS work
        SET status = CASE WHEN attempts >= :limit THEN 'failed' ELSE 'retry_pending' END,
            {retry} = :now, locked_until = NULL, last_error = 'LeaseExpired'
        FROM expired WHERE work.id = expired.id
    """),
        {"now": now, "limit": MAX_ATTEMPTS, "kind": kind},
    )


def claim_next(
    session: Session, queue: Queue, now: datetime, *, kind: str | None = None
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
                AND {_implemented(queue, kind)}
            ORDER BY {_due(queue)}, id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE {queue} AS work SET status = 'processing', attempts = attempts + 1,
            locked_until = :locked_until
        FROM next WHERE work.id = next.id
        RETURNING work.id, work.idempotency_key, work.attempts, {projection}
    """),
            {"now": now, "locked_until": now + LEASE, "kind": kind},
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
            {retry} = CASE WHEN :should_retry THEN :retry_at
                WHEN :did_fail THEN :now ELSE {retry} END,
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
                "did_fail": status == "failed",
                "error": error,
                "now": now,
                "retry_at": now + timedelta(seconds=30 * 2 ** (claim.attempts - 1)),
            },
        )
        is not None
    )


def purge_terminal_batch(session: Session, queue: Queue, cutoff: datetime, limit: int) -> int:
    # A terminal failure records its time in the retry column. Older failed rows
    # use their last known eligibility time.
    terminal_at = (
        "CASE status WHEN 'published' THEN coalesce(published_at, available_at) "
        "WHEN 'failed' THEN available_at END"
        if queue == Queue.OUTBOX
        else (
            "CASE status WHEN 'succeeded' THEN coalesce(processed_at, due_at) "
            "WHEN 'failed' THEN coalesce(next_attempt_at, due_at) END"
        )
    )
    ids = session.scalars(
        text(f"""
        WITH expired AS (
            SELECT id FROM {queue}
            WHERE {terminal_at} < :cutoff
            ORDER BY {terminal_at}, id LIMIT :limit FOR UPDATE SKIP LOCKED
        )
        DELETE FROM {queue} AS work USING expired WHERE work.id = expired.id
        RETURNING work.id
        """),
        {"cutoff": cutoff, "limit": limit},
    )
    return len(ids.all())
