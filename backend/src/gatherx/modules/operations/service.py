"""What the owner's server commands do (ADR 0026 decision 2, T-W8.05).

Each command that changes something has a preview and an action. The action gets the preview that
was confirmed, reads it again under the lock and refuses with `ImpactChanged` if it is not the same
any more. The audit row is written in the transaction of the change.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from gatherx.core.transactions import retry_on_deadlock
from gatherx.integrations.task_queue import kick_activity_events
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.auth import service as auth
from gatherx.modules.checkin import service as checkin
from gatherx.modules.media import service as media
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.operations.models import AuditLog
from gatherx.modules.rsvp import service as rsvps
from gatherx.modules.users import service as users


class CommandRefused(Exception):
    """The command does not apply; the message says why."""


class ImpactChanged(Exception):
    """Something changed after the preview, so nothing was done."""


@dataclass(frozen=True)
class ActivityImpact:
    """An activity and how many people besides the host have a place or wait for one."""

    activity: activities.OperatorActivity
    seated: int
    waiting: int


@dataclass(frozen=True)
class TakedownImpact:
    impact: ActivityImpact
    host: str
    # After the end nothing is cancelled: the photo goes and only members can open it.
    ended: bool


@dataclass(frozen=True)
class DeactivationImpact:
    account: users.OperatorAccount
    taken_down: tuple[ActivityImpact, ...]  # hosted, not started
    running: tuple[ActivityImpact, ...]  # hosted, started and not ended: they stay as they are
    places: tuple[UUID, ...]  # activities of others, not started, where a place is given up

    @property
    def nothing_left(self) -> bool:
        return self.account.status != "active" and not self.taken_down and not self.places


@dataclass(frozen=True)
class AttendanceAudit:
    activity: activities.OperatorActivity
    people: list[tuple[str, list[checkin.AttendanceRecord]]]
    verifiers: dict[UUID, str]


def _audit(
    session: Session,
    action: str,
    entity_type: str,
    entity_id: UUID,
    request_id: str,
    **details: int | bool,
) -> None:
    session.add(
        AuditLog(
            id=uuid4(),
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            request_id=request_id,
            details=details,
        )
    )


def _account(session: Session, reference: str) -> users.OperatorAccount:
    account = users.operator_account(session, reference)
    if account is None:
        raise CommandRefused("There is no such account, or it was deleted.")
    return account


def _activity(
    session: Session, reference: str, *, lock: bool = False
) -> activities.OperatorActivity:
    activity = activities.operator_activity(session, reference, lock=lock)
    if activity is None:
        raise CommandRefused("There is no such activity.")
    return activity


def _count(session: Session, activity: activities.OperatorActivity) -> ActivityImpact:
    return ActivityImpact(activity, *rsvps.head_count(session, activity.id))


# --- Accounts -------------------------------------------------------------------------------------


def _deactivation(session: Session, reference: str, now: datetime) -> DeactivationImpact:
    account = _account(session, reference)
    hosted = [_count(session, row) for row in activities.operator_hosting(session, account.id, now)]
    return DeactivationImpact(
        account,
        tuple(row for row in hosted if row.activity.starts_at > now),
        tuple(row for row in hosted if row.activity.starts_at <= now),
        tuple(rsvps.upcoming_places(session, account.id, now)),
    )


def preview_deactivation(session: Session, reference: str) -> DeactivationImpact:
    with session.begin():
        impact = _deactivation(session, reference, datetime.now(UTC))
    if impact.nothing_left:
        raise CommandRefused("This account is already deactivated and nothing is left to do.")
    return impact


def deactivate(
    session: Session,
    confirmed: DeactivationImpact,
    hooks: activities.ActivityRsvpHooks,
    request_id: str,
) -> None:
    """Refuse the account everywhere at once (INV-30), then take down what it hosts and has not
    started, and give up its places.

    The account goes first, in a transaction of its own, so nothing new can start. The rest is one
    activity per transaction (L1); if it stops part way, running the command again finishes it.
    """
    user_id = confirmed.account.id
    auth.signal_revoked(_disable(session, confirmed, request_id), request_id)
    for row in confirmed.taken_down:
        if row.activity.starts_at > datetime.now(UTC):
            _take_down(session, row.activity.public_slug, None, hooks, request_id)
    rsvps.leave_upcoming(session, user_id, request_id)
    kick_activity_events(request_id)


@retry_on_deadlock
def _disable(session: Session, confirmed: DeactivationImpact, request_id: str) -> set[UUID]:
    account = confirmed.account
    with session.begin():
        # Publishing and joining hold the account, so each is either seen here or refused later.
        users.lock_account(session, account.id)
        now = datetime.now(UTC)
        if _deactivation(session, account.email, now) != confirmed:
            raise ImpactChanged
        families: set[UUID] = set()
        if users.disable_account(session, account.id, now):
            families = auth.revoke_all_sessions(session, account.id, now)
        _audit(
            session,
            "account.deactivate",
            "user",
            account.id,
            request_id,
            activities=len(confirmed.taken_down),
            places=len(confirmed.places),
            was_active=account.status == "active",
        )
    return families


def preview_restoration(session: Session, reference: str) -> users.OperatorAccount:
    with session.begin():
        account = _account(session, reference)
    if account.status != "disabled":
        raise CommandRefused("This account is not deactivated.")
    return account


def restore(session: Session, account: users.OperatorAccount, request_id: str) -> None:
    """Let the account sign in again. Its old logins, activities and places do not come back."""
    with session.begin():
        if not users.enable_account(session, account.id, datetime.now(UTC)):
            raise ImpactChanged
        _audit(session, "account.restore", "user", account.id, request_id)


# --- Activities -----------------------------------------------------------------------------------


def _takedown(session: Session, reference: str, *, lock: bool = False) -> TakedownImpact:
    activity = _activity(session, reference, lock=lock)
    if activity.status == ActivityStatus.DRAFT:
        raise CommandRefused("This is a draft: nobody but its host can see it.")
    if activity.taken_down:
        raise CommandRefused("This activity was already taken down.")
    if activity.status == ActivityStatus.CANCELLED:
        raise CommandRefused("This activity is already cancelled, and its photo is deleted.")
    host = users.operator_labels(session, {activity.host_id})[activity.host_id]
    return TakedownImpact(_count(session, activity), host, activity.ended(datetime.now(UTC)))


def preview_takedown(session: Session, reference: str) -> TakedownImpact:
    with session.begin():
        return _takedown(session, reference)


def take_down(
    session: Session,
    confirmed: TakedownImpact,
    hooks: activities.ActivityRsvpHooks,
    request_id: str,
) -> None:
    slug = confirmed.impact.activity.public_slug
    _take_down(session, slug, confirmed, hooks, request_id)
    kick_activity_events(request_id)


def _take_down(
    session: Session,
    slug: str,
    confirmed: TakedownImpact | None,
    hooks: activities.ActivityRsvpHooks,
    request_id: str,
) -> None:
    photo = _take_down_row(session, slug, confirmed, hooks, request_id)
    if photo is not None:
        media.delete_best_effort(MediaKind.COVER, photo)


@retry_on_deadlock
def _take_down_row(
    session: Session,
    slug: str,
    confirmed: TakedownImpact | None,
    hooks: activities.ActivityRsvpHooks,
    request_id: str,
) -> UUID | None:
    """`confirmed` is None for an activity that goes with its host's account."""
    with session.begin():
        current = _takedown(session, slug, lock=True)
        if confirmed is not None and current != confirmed:
            raise ImpactChanged
        found = current.impact
        photo = activities.take_down(session, found.activity.id, hooks, request_id)
        _audit(
            session,
            "activity.take_down",
            "activity",
            found.activity.id,
            request_id,
            seated=found.seated,
            waiting=found.waiting,
            photo=found.activity.has_cover,
            ended=current.ended,
            with_account=confirmed is None,
        )
    return photo


# --- Attendance -----------------------------------------------------------------------------------


def audit_attendance(session: Session, reference: str, request_id: str) -> AttendanceAudit:
    """Read who was recorded as what, by whom and when. Nothing changes but the audit log."""
    with session.begin():
        activity = _activity(session, reference)
        history = checkin.attendance_history(session, activity.id)
        verifiers = {r.verified_by for _, records in history for r in records if r.verified_by}
        names = users.operator_labels(session, {user_id for user_id, _ in history} | verifiers)
        _audit(
            session,
            "attendance.view",
            "activity",
            activity.id,
            request_id,
            people=len(history),
        )
        return AttendanceAudit(
            activity,
            [(names[user_id], records) for user_id, records in history],
            {user_id: names[user_id] for user_id in verifiers},
        )
