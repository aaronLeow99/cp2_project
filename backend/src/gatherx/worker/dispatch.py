from datetime import UTC, datetime
from functools import partial
from uuid import UUID

import structlog
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key
from gatherx.integrations.realtime import publish_activity_event
from gatherx.integrations.task_queue import kick_activity_events, kick_push, kick_scheduled
from gatherx.modules.account import service as account_service
from gatherx.modules.activities import service as activities_service
from gatherx.modules.auth import service as auth_service
from gatherx.modules.chat import service as chat_service
from gatherx.modules.checkin import service as attendance_service
from gatherx.modules.gear import service as gear_service
from gatherx.modules.grouping import service as grouping_service
from gatherx.modules.media import service as media_service
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.notifications import service as notifications_service
from gatherx.modules.rsvp import service as rsvp_service
from gatherx.outbox.repository import Claim, Queue
from gatherx.outbox.service import dispatch, purge_old_work

logger = structlog.get_logger()
# The outbox events the sockets push (system_design section 9.4), and only these. Another kind
# is logged and finished, so it reaches no one and does not hold the queue.
PUSHED_EVENTS = frozenset(
    {
        "activity.updated",
        "activity.cancelled",
        "rsvp.updated",
        "chat.message_created",
        "chat.poll_updated",
        "notification.created",
    }
)


# A push that Expo does not answer costs its timeout. After two in a row the run ends, so that an
# outage does not keep a worker process busy while the live events wait for it.
_PUSH_FAILURES = 2


def _wake_push(pushes: list[str]) -> None:
    """Once per run, not once per push: the push run takes everything that waits."""
    if pushes:
        kick_push(pushes[0])


def _scheduled_rsvp_job(claim: Claim, pushes: list[str]) -> None:
    rsvp_id = UUID(str(claim.payload["rsvp_id"]))
    activity_id = UUID(str(claim.payload["activity_id"]))
    key_rsvp, kind, *occurrence = claim.key.split(":")
    if UUID(key_rsvp) != rsvp_id or kind != claim.kind:
        raise ValueError("Unexpected scheduled task key")
    if kind == "user_reminder":
        offset, version = occurrence
        offset_minutes = int(offset)
    else:
        (version,) = occurrence
        offset_minutes = None
    if kind != "offer_expiry":
        # Reminder keys carry schedule_version; the RSVP version lives in its own column.
        if notifications_service.enqueue_reminder(
            claim.id,
            activity_id,
            rsvp_id,
            int(str(claim.payload["rsvp_version"])),
            kind,
            claim.correlation_id,
            schedule_version=int(version),
            offset_minutes=offset_minutes,
        ):
            pushes.append(claim.correlation_id)
        return
    with Session(get_engine()) as session:
        rsvp_service.expire(session, activity_id, rsvp_id, int(version), claim.correlation_id)


def _scheduled_attendance_job(claim: Claim) -> None:
    activity_id = UUID(str(claim.payload["activity_id"]))
    key_activity, kind, version = claim.key.split(":")
    if UUID(key_activity) != activity_id or kind != claim.kind or not version.startswith("v"):
        raise ValueError("Unexpected attendance task key")
    schedule_version = int(version[1:])
    if kind == "label_finalise":
        with Session(get_engine()) as session:
            attendance_service.finalise(
                session,
                activity_id,
                claim.occurred_at,
                claim.correlation_id,
                schedule_version=schedule_version,
            )
            # Also on a later attempt, when the first one stopped in between (INV-09).
            grouping_service.apply_result(session, activity_id)
        return
    with Session(get_engine()) as session:
        host = attendance_service.host_to_remind(
            session, activity_id, schedule_version=schedule_version
        )
    if host is not None:
        notifications_service.enqueue_host_reminder(
            claim.id,
            host,
            activity_id,
            kind,
            claim.correlation_id,
            schedule_version=schedule_version,
        )


def _scheduled_job(claim: Claim, pushes: list[str]) -> None:
    if claim.kind in ("verify_reminder", "verify_last_call", "label_finalise"):
        _scheduled_attendance_job(claim)
    else:
        _scheduled_rsvp_job(claim, pushes)


def purge_infrastructure() -> int:
    now = datetime.now(UTC)
    with Session(get_engine()) as session:
        return (
            auth_service.purge_expired_tokens(session, now)
            + purge_old_work(session, now)
            + rsvp_service.purge_expired_receipts(session, now)
            + gear_service.purge(session, now)
            + _purge_chats(session, now)
            + notifications_service.purge(session, now)
            + activities_service.clear_retired_addresses(session, now)
        )


def _purge_chats(session: Session, now: datetime) -> int:
    """Delete chats past their 30-day cutoff, one bounded batch at a time (ADR 0020)."""
    total = 0
    while removed := chat_service.purge_expired(session, now):
        total += removed
    return total


def resume_account_deletions() -> int:
    """Queue the cleanup of deleted accounts again until nothing of them is left (ADR 0028)."""
    with Session(get_engine()) as session:
        return account_service.resume(session, datetime.now(UTC))


def drain_outbox() -> int:
    pushes: list[str] = []
    processed = dispatch(
        Queue.OUTBOX, partial(_activity_event, pushes=pushes), more=kick_activity_events
    )
    _wake_push(pushes)
    return processed


def drain_scheduled() -> int:
    pushes: list[str] = []
    processed = dispatch(
        Queue.SCHEDULED, partial(_scheduled_job, pushes=pushes), more=kick_scheduled
    )
    _wake_push(pushes)
    return processed


def _chat_notice(claim: Claim) -> None:
    params = claim.payload.get("params")
    with Session(get_engine()) as session:
        chat_service.compose_notice(
            session,
            claim.key,
            UUID(str(claim.payload["activity_id"])),
            str(claim.payload["code"]),
            {str(k): str(v) for k, v in params.items()} if isinstance(params, dict) else None,
            claim.correlation_id,
        )


def _activity_event(claim: Claim, pushes: list[str] | None = None) -> None:
    """Consume one outbox event; `pushes` collects the request ids of those that queued a push."""
    if claim.kind == media_service.DELETE_EVENT:
        media_service.delete_file(
            MediaKind(str(claim.payload["kind"])), UUID(str(claim.payload["file_id"]))
        )
        return
    if claim.kind == account_service.DELETED_EVENT:
        account_service.clean_up(UUID(str(claim.payload["user_id"])), claim.correlation_id)
        return
    if claim.kind == "chat.system_message":
        # The composer queues its own chat.message_created; this request is not published.
        _chat_notice(claim)
        return
    if claim.kind not in PUSHED_EVENTS:
        # The type and the row only: no payload, which may name a person.
        logger.error("realtime_event_not_listed", event_type=claim.kind, event_id=str(claim.id))
        return
    if claim.kind == "rsvp.updated":
        if claim.payload["status"] in ("cancelled", "withdrawn", "expired"):
            activity_id = UUID(str(claim.payload["activity_id"]))
            user_id = UUID(str(claim.payload["user_id"]))
            with Session(get_engine()) as session:
                gear_service.clear_after_rsvp_change(session, activity_id, user_id)
                chat_service.drop_votes_after_rsvp_change(
                    session, activity_id, user_id, claim.correlation_id
                )
        queued = notifications_service.enqueue_rsvp_update(
            claim.id, claim.payload, claim.correlation_id
        )
        if queued and pushes is not None:
            pushes.append(claim.correlation_id)
    if claim.kind == "activity.cancelled":
        notifications_service.enqueue_takedown_notice(
            claim.id, UUID(str(claim.payload["activity_id"])), claim.correlation_id
        )
    publish_activity_event(claim)


def _deliver_push(claim: Claim) -> None:
    notifications_service.send(UUID(str(claim.payload["notification_id"])), claim.attempts)


def _deliver_notification(claim: Claim) -> None:
    notifications_service.send_email(UUID(str(claim.payload["notification_id"])), claim.attempts)


def _deliver_email(claim: Claim) -> None:
    auth_service.deliver_email(UUID(str(claim.payload["token_id"])), get_signing_key())


def _poll_receipt(claim: Claim) -> None:
    notification, kind = claim.key.split(":")
    if kind != "receipt_check":
        raise ValueError("Unexpected receipt task key")
    notifications_service.check_receipt(UUID(notification), claim.attempts)


def drain_push() -> int:
    return dispatch(
        Queue.OUTBOX,
        _deliver_push,
        kind="notification.send",
        more=kick_push,
        stop_after_failures=_PUSH_FAILURES,
    )


def drain_notifications() -> int:
    """Send the email notifications (`notification.deliver`); in-app rows need no sending."""
    return dispatch(Queue.OUTBOX, _deliver_notification, kind="notification.deliver")


def drain_email() -> int:
    return dispatch(Queue.OUTBOX, _deliver_email, kind="email.send")


def drain_receipts() -> int:
    return dispatch(Queue.SCHEDULED, _poll_receipt, kind="receipt_check")
