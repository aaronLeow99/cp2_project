from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.notifications.models import Notification


def enqueue(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID,
    event_id: UUID,
    device_id: UUID,
    generation: int,
    kind: str,
    request_id: str,
    *,
    rsvp_version: int | None = None,
) -> None:
    key = f"rsvp-notification:{event_id}:{device_id}:{generation}"
    if rsvp_version is not None:
        # A revived reminder task keeps its id; the RSVP version keeps its push distinct.
        key += f":v{rsvp_version}"
    id_ = session.scalar(
        insert(Notification)
        .values(
            id=uuid4(),
            user_id=user_id,
            activity_id=activity_id,
            rsvp_id=rsvp_id,
            rsvp_version=rsvp_version,
            device_id=device_id,
            device_generation=generation,
            kind=kind,
            idempotency_key=key,
        )
        .on_conflict_do_nothing(index_elements=[Notification.idempotency_key])
        .returning(Notification.id)
    )
    if id_ is None:
        return
    session.execute(
        text("""
        INSERT INTO outbox_events (id, event_type, event_version, aggregate_type, aggregate_id,
            payload, correlation_id, idempotency_key)
        VALUES (:id, 'notification.send', 1, 'notification', :notification_id,
            jsonb_build_object('notification_id', CAST(:notification_id AS uuid)),
            :request_id, :key)
    """),
        {
            "id": uuid4(),
            "notification_id": id_,
            "request_id": request_id,
            "key": f"notification-send:{id_}",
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
