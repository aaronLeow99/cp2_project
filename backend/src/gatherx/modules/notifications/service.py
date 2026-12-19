from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.integrations import expo_push, smtp
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.badges import service as badges
from gatherx.modules.badges.schemas import BadgeAwarded
from gatherx.modules.notifications import ics, repository, templates
from gatherx.modules.notifications.exceptions import (
    InvalidNotificationCursor,
    NotificationNotFound,
)
from gatherx.modules.notifications.models import Notification
from gatherx.modules.notifications.rules import REMINDER_KINDS, RULES, Rule, kind_for_update
from gatherx.modules.notifications.schemas import (
    NotificationActivity,
    NotificationBadge,
    NotificationItem,
    NotificationOffer,
    NotificationPage,
)
from gatherx.modules.rsvp.service import held_by, limited_activities, open_offer, reminder_recipient
from gatherx.modules.users import service as users
from gatherx.modules.users.service import (
    delivery_registrations,
    delivery_token,
    revoke_delivery_token,
)
from gatherx.outbox.repository import MAX_ATTEMPTS

# A notification row is kept 90 days after its activity finished (ADR 0022).
RETENTION = timedelta(days=90)
_PURGE_BATCH = 1000


def enqueue_rsvp_update(event_id: UUID, payload: dict[str, object], request_id: str) -> None:
    kind = kind_for_update(payload)
    if kind is None:
        return
    user_id = UUID(str(payload["user_id"]))
    activity_id = UUID(str(payload["activity_id"]))
    rsvp_id = UUID(str(payload["rsvp_id"]))
    raw_version = payload.get("version")
    version = raw_version if isinstance(raw_version, int) else None
    with Session(get_engine()) as session, session.begin():
        _enqueue_for_user(
            session,
            user_id,
            activity_id,
            rsvp_id,
            event_id,
            kind,
            request_id,
            # The RSVP version an offer or confirmation message is about; a newer one makes it
            # stale. Other kinds are about a change that stays true.
            version=version if RULES[kind].stale_check in ("offer", "confirmed") else None,
        )


def enqueue_badge_awarded(payload: dict[str, object], request_id: str) -> None:
    """The in-app notice for one earned badge (T-W6.06): one row per badge, whatever the retries."""
    event = BadgeAwarded.model_validate(payload)
    with Session(get_engine()) as session, session.begin():
        if "in_app" in RULES["badge_awarded"].channels:
            repository.add(
                session,
                user_id=event.user_id,
                activity_id=event.activity_id,
                rsvp_id=event.rsvp_id,
                kind="badge_awarded",
                channel="in_app",
                key=f"badge-notification:{event.badge_id}",
                request_id=request_id,
                badge_id=event.badge_id,
            )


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
    schedule_version: int | None = None,
    offset_minutes: int | None = None,
) -> None:
    """One row per channel the kind's rule names (and per device for push), idempotently."""
    rule = RULES[kind]
    base = f"rsvp-notification:{event_id}"
    # A revived reminder task keeps its id; the RSVP version keeps its messages distinct.
    suffix = f":v{version}" if rule.stale_check == "reminder" and version is not None else ""

    def add(
        channel: str, key: str, device_id: UUID | None = None, generation: int | None = None
    ) -> None:
        repository.add(
            session,
            user_id=user_id,
            activity_id=activity_id,
            rsvp_id=rsvp_id,
            kind=kind,
            channel=channel,
            key=key,
            request_id=request_id,
            device_id=device_id,
            generation=generation,
            rsvp_version=version,
            schedule_version=schedule_version,
            reminder_offset_minutes=offset_minutes,
        )

    if "push" in rule.channels:
        for device_id, generation in delivery_registrations(session, user_id):
            add("push", f"{base}:{device_id}:{generation}{suffix}", device_id, generation)
    for channel in ("email", "in_app"):
        if channel in rule.channels:
            add(channel, f"{base}:{channel}{suffix}")


def enqueue_reminder(
    job_id: UUID,
    activity_id: UUID,
    rsvp_id: UUID,
    version: int,
    kind: str,
    request_id: str,
    *,
    schedule_version: int,
    offset_minutes: int | None = None,
) -> None:
    with Session(get_engine()) as session, session.begin():
        user_id = reminder_recipient(
            session,
            activity_id,
            rsvp_id,
            version,
            kind,
            schedule_version,
            offset_minutes=offset_minutes,
        )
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
                schedule_version=schedule_version,
                offset_minutes=offset_minutes,
            )


def _current(session: Session, row: Notification) -> bool:
    """Whether the message is still right just before it is sent (not stale).

    Reminders: the activity is published, in the reminder window and on the schedule the reminder
    was made for, and the booking is the same confirmed one. Offers: the offer is still open.
    Confirmations: the booking is still the confirmed one. A row without a check stays true.
    """
    rule = RULES.get(row.kind)
    if rule is None or rule.stale_check is None or row.rsvp_id is None or row.rsvp_version is None:
        return True
    if rule.stale_check == "reminder":
        if row.schedule_version is None:
            return False
        holder = reminder_recipient(
            session,
            row.activity_id,
            row.rsvp_id,
            row.rsvp_version,
            row.kind,
            row.schedule_version,
            offset_minutes=row.reminder_offset_minutes,
        )
    else:
        status = "offered" if rule.stale_check == "offer" else "confirmed"
        holder = held_by(session, row.rsvp_id, status, row.rsvp_version)
    return holder == row.user_id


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
            if error.code == "DeviceNotRegistered" and row.device_id and row.device_generation:
                revoke_delivery_token(session, row.user_id, row.device_id, row.device_generation)
    if retry:
        raise error


def send(id_: UUID, attempt: int) -> None:
    """Deliver one push notification (outbox `notification.send`)."""
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "queued" or row.channel != "push":
            return
        valid = _current(session, row)
        row = session.get(Notification, id_, with_for_update=True, populate_existing=True)
        if row is None or row.status != "queued":
            return
        if not valid or row.device_id is None or row.device_generation is None:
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


def _activity_link(slug: str, kind: str) -> str:
    link = f"{get_settings().web_origin}/a/{slug}"
    # Opening it only shows the offer: the person signs in and presses Accept (ADR 0022).
    return f"{link}?offer=1" if kind == "rsvp_offer" else link


def email_message(
    row: Notification,
    rule: Rule,
    contact: users.NoticeContact,
    activity: activities.NoticeActivity,
    *,
    attach_ics: bool,
) -> EmailMessage:
    """The email for one notification row. Its Message-ID comes from the row, so it is stable."""
    settings = get_settings()
    link = _activity_link(activity.public_slug, row.kind)
    rendered = templates.render(
        row.kind,
        contact.locale,
        title=activity.title,
        starts_at=activity.starts_at,
        ends_at=activity.ends_at,
        link=link,
        optional=rule.email_optional,
    )
    host = urlsplit(settings.web_origin).hostname or "gatherx.localhost"
    message = EmailMessage()
    message["To"] = contact.email
    message["From"] = settings.mail_from
    message["Message-ID"] = f"<{row.id}@{host}>"
    message["Subject"] = rendered.subject
    message.set_content(rendered.body)
    if attach_ics:
        message.add_attachment(
            _calendar_text(activity, settings.web_origin),
            subtype="calendar",
            filename="gatherx.ics",
            params={"method": "PUBLISH"},
        )
    return message


def _calendar_text(activity: activities.NoticeActivity, origin: str) -> str:
    return ics.build(
        activity_id=activity.id,
        title=activity.title,
        starts_at=activity.starts_at,
        ends_at=activity.ends_at,
        schedule_version=activity.schedule_version,
        url=f"{origin}/a/{activity.public_slug}",
        host=urlsplit(origin).hostname or "gatherx.localhost",
        now=datetime.now(UTC),
    )


def download_calendar(session: Session, reference: str, user_id: UUID) -> str:
    with session.begin():
        activity = activities.calendar_activity(
            session, reference, user_id, limited_activities(user_id)
        )
    return _calendar_text(activity, get_settings().web_origin)


def _skip_reason(
    session: Session, row: Notification, rule: Rule
) -> tuple[str | None, EmailMessage | None]:
    """Why the email must not be sent (None to send it), with the message when it is sent."""
    if not _current(session, row):
        return "stale", None
    contact = users.notice_contact(session, row.user_id)
    activity = activities.notice_activity(session, row.activity_id)
    if contact is None or activity is None:
        return "no_recipient", None
    if not contact.verified:
        return "email_unverified", None
    if rule.email_optional and not contact.email_enabled:
        return "email_opt_out", None
    attach = rule.attach_ics and activity.status == "published"
    if attach and row.kind == "rsvp_changed":
        # A time change that also took the seat away has no event to add to a calendar.
        attach = row.rsvp_id is not None and held_by(session, row.rsvp_id, "confirmed") is not None
    return None, email_message(row, rule, contact, activity, attach_ics=attach)


def send_email(id_: UUID, attempt: int) -> None:
    """Deliver one email notification (outbox `notification.deliver`), at least once.

    Settings and staleness are checked now, not when the row was made. The SMTP call runs outside
    a transaction. If the server accepted the message but the status could not be written, the
    outbox retries and one more copy goes out; the Message-ID is the same, so mail clients can
    fold the copies (ADR 0022).
    """
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_)
        if row is None or row.status != "queued" or row.channel != "email":
            return
        reason, message = _skip_reason(session, row, RULES[row.kind])
        if reason is not None:
            row = session.get(Notification, id_, with_for_update=True, populate_existing=True)
            if row is not None and row.status == "queued":
                row.status = "cancelled"
                row.last_error = reason
            return
    assert message is not None
    try:
        smtp.send(message)
    except smtp.MailError as error:
        _record_mail_error(id_, str(error), attempt)
        return
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "queued":
            return
        row.status = "provider_accepted"
        row.attempts += 1
        row.last_error = None
        row.submitted_at = datetime.now(UTC)


def _record_mail_error(id_: UUID, code: str, attempt: int) -> None:
    retry = attempt < MAX_ATTEMPTS
    with Session(get_engine()) as session, session.begin():
        row = session.get(Notification, id_, with_for_update=True)
        if row is None or row.status != "queued":
            return
        row.last_error = code[:64]
        row.attempts += 1
        if not retry:
            row.status = "failed"
    if retry:
        raise smtp.MailError(code)


def purge(session: Session, now: datetime) -> int:
    """Past 90 days after the activity ended, delete a row, or keep a snapshot of it.

    A snapshot is the row itself (kind, channel, status, attempts, times: no content) for a user
    with active research consent, kept so delivery rates can still be reported (system_design
    §14.3, O1). It is marked `research_snapshot_at`, is not shown to the user and goes with a
    withdrawal of consent (`forget_snapshots`).
    """
    total = 0
    finished = activities.finished_activities(now - RETENTION)
    while True:
        with session.begin():
            batch = repository.retention_batch(session, finished, _PURGE_BATCH)
            if not batch:
                return total
            consenting = users.lock_research_consents(session, [user for _, user in batch])
            repository.keep_snapshots(
                session, [id_ for id_, user in batch if user in consenting], now
            )
            repository.delete_rows(session, [id_ for id_, user in batch if user not in consenting])
        total += len(batch)


def forget_snapshots(session: Session, user_id: UUID) -> None:
    """Research consent withdrawn: delete the user's notification snapshots (O1, ADR 0014)."""
    repository.delete_snapshots(session, user_id)


def inbox(
    session: Session,
    user_id: UUID,
    cursor: UUID | None,
    limit: int,
    *,
    reminders_only: bool = False,
) -> NotificationPage:
    """`GET /notifications`: the user's in-app rows, newest first, never research snapshots.

    The text is the client's, from `kind`; this adds what the activity is and, for an offer that
    is still open to the user at the same RSVP version, its deadline (read now, not stored).
    """
    with session.begin():
        after = None
        if cursor is not None:
            after = repository.inbox_position(session, user_id, cursor)
            if after is None:
                raise InvalidNotificationCursor
        rows = repository.inbox_page(
            session, user_id, after, limit + 1, kinds=REMINDER_KINDS if reminders_only else None
        )
        more = len(rows) > limit
        rows = rows[:limit]
        found = activities.notice_activities(session, [row.activity_id for row in rows])
        badge_rows = badges.earned(session, [row.badge_id for row in rows if row.badge_id])
        items = []
        for row in rows:
            activity = found.get(row.activity_id)
            if activity is None:
                continue
            offer = None
            if row.kind == "rsvp_offer" and row.rsvp_id and row.rsvp_version:
                deadline = open_offer(session, row.rsvp_id, user_id, row.rsvp_version)
                if deadline is not None:
                    offer = NotificationOffer(
                        rsvp_id=row.rsvp_id, version=row.rsvp_version, expires_at=deadline
                    )
            items.append(
                NotificationItem(
                    id=row.id,
                    kind=row.kind,
                    created_at=row.created_at,
                    read_at=row.opened_at,
                    activity=NotificationActivity(
                        id=activity.id,
                        public_slug=activity.public_slug,
                        title=activity.title,
                        starts_at=activity.starts_at,
                        status=ActivityStatus(activity.status),
                    ),
                    offer=offer,
                    badge=(
                        NotificationBadge(
                            code=badge_rows[row.badge_id].badge_code,
                            category_id=badge_rows[row.badge_id].category_id,
                        )
                        if row.badge_id in badge_rows
                        else None
                    ),
                )
            )
        return NotificationPage(
            items=items,
            next_cursor=rows[-1].id if more else None,
            unread_count=repository.unread_count(session, user_id),
        )


def open_notification(session: Session, user_id: UUID, notification_id: UUID) -> None:
    """`POST /notifications/{id}/opened`: the read time, set once (idempotent)."""
    with session.begin():
        if not repository.mark_opened(session, user_id, notification_id, datetime.now(UTC)):
            raise NotificationNotFound


def read_all(session: Session, user_id: UUID) -> int:
    """`POST /notifications/read-all`: rows made up to now are read; returns what is unread."""
    with session.begin():
        repository.mark_all_opened(session, user_id, datetime.now(UTC))
        return repository.unread_count(session, user_id)
