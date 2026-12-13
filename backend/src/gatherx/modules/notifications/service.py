from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.integrations import expo_push
from gatherx.modules.notifications import repository
from gatherx.modules.notifications.models import Notification
from gatherx.modules.rsvp.service import reminder_recipient
from gatherx.modules.users.service import (
    delivery_registrations,
    delivery_token,
    revoke_delivery_token,
)
from gatherx.outbox.repository import MAX_ATTEMPTS


def enqueue_rsvp_update(event_id: UUID, payload: dict[str, object], request_id: str) -> None:
    status, reason = payload.get("status"), payload.get("reason")
    if status == "withdrawn" or reason == "time_changed":
        kind = "rsvp_changed"
    elif status == "offered":
        kind = "rsvp_offer"
    else:
        return
    user_id = UUID(str(payload["user_id"]))
    activity_id = UUID(str(payload["activity_id"]))
    rsvp_id = UUID(str(payload["rsvp_id"]))
    with Session(get_engine()) as session, session.begin():
        _enqueue_for_user(session, user_id, activity_id, rsvp_id, event_id, kind, request_id)


def _enqueue_for_user(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID,
    event_id: UUID,
    kind: str,
    request_id: str,
    *,
    version: int | None = None,
) -> None:
    for device_id, generation in delivery_registrations(session, user_id):
        repository.enqueue(
            session,
            user_id,
            activity_id,
            rsvp_id,
            event_id,
            device_id,
            generation,
            kind,
            request_id,
            rsvp_version=version,
        )


def enqueue_standard_reminder(
    job_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID,
    version: int,
    kind: str,
    request_id: str,
) -> None:
    with Session(get_engine()) as session, session.begin():
        user_id = reminder_recipient(session, activity_id, rsvp_id, version, kind)
        if user_id is not None:
            _enqueue_for_user(
                session,
                user_id,
                activity_id,
                rsvp_id,
                job_id,
                kind,
                request_id,
                version=version,
            )


def _record_error(id_: UUID, phase: str, error: expo_push.PushError, attempt: int) -> None:
    retry = error.retryable and attempt < MAX_ATTEMPTS
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != phase:
            return
        row.last_error = error.code
        if phase == "queued":
            row.attempts += 1
        if not retry:
            row.status = "failed"
            if phase == "submitted":
                row.receipt_status = "error"
                row.receipt_at = datetime.now(UTC)
            if error.code == "DeviceNotRegistered":
                revoke_delivery_token(session, row.user_id, row.device_id, row.device_generation)
    if retry:
        raise error


def send(id_: UUID, attempt: int) -> None:
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "queued":
            return
        valid_reminder = True
        if row.rsvp_version is not None and row.rsvp_id is not None:
            valid_reminder = (
                reminder_recipient(
                    session,
                    row.activity_id,
                    row.rsvp_id,
                    row.rsvp_version,
                    row.kind,
                )
                == row.user_id
            )
        row = session.get(Notification, id_, with_for_update=True, populate_existing=True)
        if row is None or row.status != "queued":
            return
        if not valid_reminder:
            row.status = "cancelled"
            return
        token = delivery_token(session, row.user_id, row.device_id, row.device_generation)
        if token is None:
            row.status = "cancelled"
            return
        kind = row.kind
    try:
        ticket = expo_push.send(token, kind=kind)
    except expo_push.PushError as error:
        _record_error(id_, "queued", error, attempt)
        return

    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "queued":
            return
        submitted = datetime.now(UTC)
        row.status = "submitted"
        row.attempts += 1
        row.last_error = None
        row.provider_ticket_id = ticket
        row.submitted_at = submitted
        repository.schedule_receipt(session, row, submitted)


def check_receipt(id_: UUID, attempt: int) -> None:
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "submitted" or row.provider_ticket_id is None:
            return
        ticket = row.provider_ticket_id
    try:
        expo_push.receipt(ticket)
    except expo_push.PushError as error:
        _record_error(id_, "submitted", error, attempt)
        return
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "submitted":
            return
        row.status = "provider_accepted"
        row.receipt_status = "ok"
        row.receipt_at = datetime.now(UTC)
        row.last_error = None
