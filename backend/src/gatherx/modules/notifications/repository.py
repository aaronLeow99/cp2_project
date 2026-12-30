from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, Select, delete, func, select, text, tuple_, update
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
    rsvp_id: UUID | None,
    kind: str,
    channel: str,
    key: str,
    request_id: str,
    device_id: UUID | None = None,
    generation: int | None = None,
    rsvp_version: int | None = None,
    schedule_version: int | None = None,
    reminder_offset_minutes: int | None = None,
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
            reminder_offset_minutes=reminder_offset_minutes,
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
    if id_ is None:
        return None
    if channel == "in_app":
        _announce(session, id_, user_id, activity_id, request_id)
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
            "event": _DELIVERY_EVENT[channel],
            "notification_id": id_,
            "request_id": request_id,
            "key": f"notification-send:{id_}",
        },
    )
    return id_


def _announce(
    session: Session, id_: UUID, user_id: UUID, activity_id: UUID, request_id: str
) -> None:
    """Queue `notification.created` with the new in-app row, in the same transaction.

    The dispatcher publishes it only after the commit, and a repeated event that made no row makes
    no event either (T-W5.02). The payload says which row, never what it says.
    """
    session.execute(
        text("""
        INSERT INTO outbox_events (id, event_type, event_version, aggregate_type, aggregate_id,
            payload, correlation_id, idempotency_key)
        VALUES (:id, 'notification.created', 1, 'notification', :notification_id,
            jsonb_build_object(
                'activity_id', CAST(:activity_id AS uuid),
                'notification_id', CAST(:notification_id AS uuid),
                'user_id', CAST(:user_id AS uuid)),
            :request_id, :key)
    """),
        {
            "id": uuid4(),
            "notification_id": id_,
            "activity_id": activity_id,
            "user_id": user_id,
            "request_id": request_id,
            "key": f"notification-created:{id_}",
        },
    )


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


def delete_user(session: Session, user_id: UUID) -> None:
    session.execute(delete(Notification).where(Notification.user_id == user_id))


def push_devices() -> Select[tuple[UUID]]:
    query = select(Notification.device_id).where(Notification.device_id.is_not(None))
    return cast(Select[tuple[UUID]], query)


def _inbox(user_id: UUID) -> list[ColumnElement[bool]]:
    """The rows `GET /notifications` may show: the user's in-app rows that are not snapshots."""
    return [
        Notification.user_id == user_id,
        Notification.channel == "in_app",
        Notification.research_snapshot_at.is_(None),
    ]


def inbox_position(session: Session, user_id: UUID, id_: UUID) -> tuple[datetime, UUID] | None:
    row = session.execute(
        select(Notification.created_at, Notification.id).where(
            Notification.id == id_, *_inbox(user_id)
        )
    ).one_or_none()
    return (row.created_at, row.id) if row else None


def inbox_page(
    session: Session,
    user_id: UUID,
    after: tuple[datetime, UUID] | None,
    limit: int,
    *,
    kinds: Sequence[str] | None = None,
) -> list[Notification]:
    query = select(Notification).where(*_inbox(user_id))
    if kinds is not None:
        query = query.where(Notification.kind.in_(kinds))
    if after is not None:
        query = query.where(tuple_(Notification.created_at, Notification.id) < after)
    return list(
        session.scalars(
            query.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit)
        )
    )


def unread_count(session: Session, user_id: UUID) -> int:
    return int(
        session.scalar(
            select(func.count())
            .select_from(Notification)
            .where(*_inbox(user_id), Notification.opened_at.is_(None))
        )
        or 0
    )


def mark_opened(session: Session, user_id: UUID, id_: UUID, now: datetime) -> bool:
    """Set the read time once. False if the row is not one the user's inbox shows."""
    found = session.scalar(
        select(Notification.id).where(Notification.id == id_, *_inbox(user_id)).with_for_update()
    )
    if found is None:
        return False
    session.execute(
        update(Notification)
        .where(Notification.id == id_, Notification.opened_at.is_(None))
        .values(opened_at=now)
    )
    return True


def mark_all_opened(session: Session, user_id: UUID, now: datetime) -> None:
    session.execute(
        update(Notification)
        .where(*_inbox(user_id), Notification.opened_at.is_(None), Notification.created_at <= now)
        .values(opened_at=now)
    )
