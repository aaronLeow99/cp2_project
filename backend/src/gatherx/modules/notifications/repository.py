from collections.abc import Sequence
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import Select, delete, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.notifications.models import Notification

# Which outbox event delivers a channel. In-app rows need none: they are delivered on insert.
_DELIVERY_EVENT = {"push": "notification.send", "email": "notification.deliver"}


def add(
    session: Session,
    *,
    user_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID,
    kind: str,
    channel: str,
    key: str,
    request_id: str,
    device_id: UUID | None = None,
    generation: int | None = None,
    rsvp_version: int | None = None,
    schedule_version: int | None = None,
) -> UUID | None:
    """Insert one notification row, idempotently by `key`; None if it already exists."""
    id_ = session.scalar(
        insert(Notification)
        .values(
            id=uuid4(),
            user_id=user_id,
            activity_id=activity_id,
            rsvp_id=rsvp_id,
            rsvp_version=rsvp_version,
            schedule_version=schedule_version,
            device_id=device_id,
            device_generation=generation,
            kind=kind,
            channel=channel,
            status="delivered" if channel == "in_app" else "queued",
            idempotency_key=key,
        )
        .on_conflict_do_nothing(index_elements=[Notification.idempotency_key])
        .returning(Notification.id)
    )
    event = _DELIVERY_EVENT.get(channel)
    if id_ is None or event is None:
        return id_
    session.execute(
        text("""
        INSERT INTO outbox_events (id, event_type, event_version, aggregate_type, aggregate_id,
            payload, correlation_id, idempotency_key)
        VALUES (:id, :event, 1, 'notification', :notification_id,
            jsonb_build_object('notification_id', CAST(:notification_id AS uuid)),
            :request_id, :key)
    """),
        {
            "id": uuid4(),
            "event": event,
            "notification_id": id_,
            "request_id": request_id,
            "key": f"notification-send:{id_}",
        },
    )
    return id_


def schedule_receipt(session: Session, notification: Notification, submitted: datetime) -> None:
    session.execute(
        text("""
        INSERT INTO scheduled_tasks (id, kind, activity_id, rsvp_id, due_at, idempotency_key)
        VALUES (:id, 'receipt_check', :activity_id, :rsvp_id, :due_at, :key)
        ON CONFLICT (idempotency_key) DO NOTHING
    """),
        {
            "id": uuid4(),
            "activity_id": notification.activity_id,
            "rsvp_id": notification.rsvp_id,
            "due_at": submitted + timedelta(minutes=15),
            "key": f"{notification.id}:receipt_check",
        },
    )


def retention_batch(
    session: Session, finished: Select[tuple[UUID]], limit: int
) -> list[tuple[UUID, UUID]]:
    """Rows of finished activities that are past retention and not yet snapshots."""
    rows = session.execute(
        select(Notification.id, Notification.user_id)
        .where(Notification.research_snapshot_at.is_(None), Notification.activity_id.in_(finished))
        .order_by(Notification.created_at, Notification.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    return [(row.id, row.user_id) for row in rows]


def keep_snapshots(session: Session, ids: Sequence[UUID], now: datetime) -> None:
    session.execute(
        update(Notification).where(Notification.id.in_(ids)).values(research_snapshot_at=now)
    )


def delete_rows(session: Session, ids: Sequence[UUID]) -> None:
    session.execute(delete(Notification).where(Notification.id.in_(ids)))


def delete_snapshots(session: Session, user_id: UUID) -> int:
    result = session.execute(
        delete(Notification).where(
            Notification.user_id == user_id, Notification.research_snapshot_at.is_not(None)
        )
    )
    return int(getattr(result, "rowcount", 0) or 0)
