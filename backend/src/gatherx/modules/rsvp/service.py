from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import NamedTuple
from uuid import UUID, uuid4

from psycopg.errors import ExclusionViolation
from sqlalchemy import Select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.reminders import STANDARD_REMINDER_OFFSETS, USER_REMINDER_OFFSETS
from gatherx.core.security import InvalidCredentials
from gatherx.core.transactions import retry_on_deadlock
from gatherx.integrations.task_queue import kick_activity_events
from gatherx.modules.activities.exceptions import (
    ActivityCancelled,
    ActivityNotFound,
    CapacityBelowConfirmed,
    CapacityBelowOccupied,
    CapacityBelowWaitlist,
    StaleActivityVersion,
)
from gatherx.modules.activities.schemas import ActivityStatus, RsvpLevel, ViewerRsvp
from gatherx.modules.activities.service import (
    RsvpActivity,
    activity_categories,
    booked_activities,
    category_asks_level,
    check_invite,
    is_activity_owner,
    lock_for_rsvp,
    lock_rsvp_reference,
    record_invite_use,
    require_roster_access,
)
from gatherx.modules.rsvp import repository
from gatherx.modules.rsvp.exceptions import (
    HostCannotLeave,
    IdempotencyConflict,
    IdempotencyLevelConflict,
    InvalidRsvpTransition,
    LevelNotAsked,
    LevelRequired,
    RsvpBlockedByOrganiser,
    RsvpNotFound,
    RsvpTimeConflict,
)
from gatherx.modules.rsvp.models import Rsvp, RsvpRequestReceipt, RsvpStatusHistory
from gatherx.modules.rsvp.schemas import (
    Booking,
    JoinSource,
    PersonalRsvp,
    PersonalRsvpPage,
    ReminderSelection,
    RosterEntry,
    RosterPage,
    RsvpView,
)
from gatherx.modules.rsvp.state_machine import (
    ACTIVE,
    OCCUPIED,
    RsvpEvent,
    RsvpStatus,
    join_status,
    offer_deadline,
    transition,
)
from gatherx.modules.users.service import (
    DELETED_USER,
    get_display_names,
    hold_active_accounts,
    lock_research_consent,
    reminder_defaults,
    require_active_account,
    require_verified_email,
)


def _overlap(error: IntegrityError) -> bool:
    db_error = error.orig
    return (
        isinstance(db_error, ExclusionViolation)
        and db_error.diag.constraint_name == "ex_rsvps_user_time_range"
    )


@contextmanager
def _transaction(session: Session) -> Iterator[None]:
    try:
        with session.begin():
            yield
    except IntegrityError as error:
        if _overlap(error):
            raise RsvpTimeConflict from error
        raise


def _published(activity: RsvpActivity) -> None:
    if activity.status == ActivityStatus.CANCELLED:
        raise ActivityCancelled
    if activity.status != ActivityStatus.PUBLISHED:
        raise ActivityNotFound


def _active(session: Session, user_id: UUID) -> None:
    """A deactivated, deleted or unknown account gets 401 AUTH_REQUIRED (InvalidCredentials).

    An active one stays active until the transaction ends (L1): what is written for it here is
    committed before a deletion starts, so the cleanup finds it."""
    require_active_account(session, user_id, hold=True)


def _check_level(
    session: Session, activity: RsvpActivity, level: RsvpLevel | None, *, host: bool
) -> None:
    """A level is required where the category asks for one and refused where it does not
    (ADR 0026 decision 4; owner, 2026-12-23). The host's own level is not asked (T-W8.04). A
    mismatch with the activity level never blocks anything."""
    asks = category_asks_level(session, activity.category_id)
    if asks and level is None and not host:
        raise LevelRequired
    if level is not None and (not asks or host):
        raise LevelNotAsked


def _replay(
    receipt: RsvpRequestReceipt,
    target: UUID,
    version: int,
    *,
    join_level: tuple[RsvpLevel | None] | None = None,
) -> RsvpView | None:
    """The stored answer for a key already used, or None for a new key.

    `join_level` holds a join's requested level. It is compared before the version: the same key
    with another level is another request (IDEMPOTENCY_CONFLICT, 409) even when the page has
    since read a newer version, so the client reads the saved place (owner, 2026-12-23).
    """
    if receipt.target_id != target:
        raise IdempotencyConflict
    replay = RsvpView.model_validate(receipt.response) if receipt.response is not None else None
    if replay is not None and join_level is not None and replay.level != join_level[0]:
        raise IdempotencyLevelConflict
    if receipt.target_version != version:
        raise IdempotencyConflict
    return replay


@dataclass(frozen=True)
class RsvpHooks:
    """What `rsvp` needs from modules above it; `main` wires them (module layers, D-17)."""

    # Whether this impression was served to this user for this activity (`recommend`).
    impression_belongs: Callable[[Session, UUID, UUID, UUID], bool]


@dataclass(frozen=True)
class JoinAttribution:
    """Where a join came from (T-W3.02, ADR 0014). Kept only with active research consent."""

    source: JoinSource | None
    impression_id: UUID | None
    hooks: RsvpHooks


def _join_attribution(
    session: Session, activity_id: UUID, user_id: UUID, attribution: JoinAttribution | None
) -> tuple[str | None, UUID | None]:
    """The source and impression to store on the join's history row, or nothing.

    Only with active research consent (O1). The consent lock is held until commit, so a
    withdrawal waits for this join and then clears what it stored (`forget_join_sources`). An
    impression is kept only when it was served to this user for this activity; otherwise it is
    dropped and the join still succeeds.
    """
    if attribution is None or attribution.source is None:
        return None, None
    if not lock_research_consent(session, user_id):
        return None, None
    impression = attribution.impression_id if attribution.source == JoinSource.FOR_YOU else None
    if impression is not None and not attribution.hooks.impression_belongs(
        session, user_id, activity_id, impression
    ):
        impression = None
    return attribution.source.value, impression


def forget_join_sources(session: Session, user_id: UUID) -> None:
    """Research consent withdrawn: clear the user's join attribution (O1, T-W3.02).

    Runs in the withdrawal transaction. The impression links also go when `recommend` deletes
    the impressions (ON DELETE SET NULL); clearing them here keeps the result independent of
    the order of the two steps.
    """
    repository.clear_join_attribution(session, user_id)


def _record(
    session: Session,
    rsvp: Rsvp,
    previous: RsvpStatus | None,
    reason: str,
    actor_id: UUID | None,
    request_id: str,
    *,
    source: str | None = None,
    impression_id: UUID | None = None,
) -> None:
    session.flush()
    session.add(
        RsvpStatusHistory(
            id=uuid4(),
            rsvp_id=rsvp.id,
            from_status=previous,
            to_status=rsvp.status,
            reason=reason,
            actor_id=actor_id,
            source=source,
            impression_id=impression_id,
        )
    )
    repository.enqueue_update(session, rsvp, request_id, reason)


def _owned(session: Session, rsvp_id: UUID, user_id: UUID) -> tuple[RsvpActivity, Rsvp]:
    activity_id = repository.owned_activity_id(session, rsvp_id, user_id)
    if activity_id is None:
        raise RsvpNotFound
    activity = lock_for_rsvp(session, activity_id)
    rsvp = session.get_one(Rsvp, rsvp_id, populate_existing=True)
    return activity, rsvp


def _schedule_new_booking(
    session: Session, rsvp: Rsvp, schedule_version: int, now: datetime
) -> None:
    offsets = reminder_defaults(session, rsvp.user_id)
    repository.replace_reminders(session, rsvp.id, offsets)
    repository.schedule_reminders(session, rsvp, schedule_version, now, offsets)


def _change(
    session: Session,
    rsvp: Rsvp,
    event: RsvpEvent,
    now: datetime,
    request_id: str,
    *,
    actor: UUID | None = None,
    offer_until: datetime | None = None,
    reason: str | None = None,
    schedule_version: int | None = None,
) -> RsvpStatus:
    previous = RsvpStatus(rsvp.status)
    deadline = offer_until if event == RsvpEvent.OFFER else rsvp.offer_expires_at
    target = transition(previous, event, now, deadline=deadline)
    if previous == RsvpStatus.OFFERED and event != RsvpEvent.EXPIRE:
        repository.cancel_expiry(session, rsvp)
    if previous == RsvpStatus.CONFIRMED:
        repository.cancel_reminders(session, rsvp)
    rsvp.status = target
    rsvp.version += 1
    rsvp.offer_expires_at = offer_until
    if target in OCCUPIED and rsvp.first_chat_access_at is None:
        rsvp.first_chat_access_at = now
    if target == RsvpStatus.CONFIRMED:
        rsvp.confirmed_at = now
    if target in {RsvpStatus.CANCELLED, RsvpStatus.WITHDRAWN}:
        rsvp.cancelled_at = now
        rsvp.cancellation_reason = reason or (
            "activity_cancelled" if event == RsvpEvent.WITHDRAW else "user_cancelled"
        )
    _record(session, rsvp, previous, reason or event.value, actor, request_id)
    if target == RsvpStatus.CONFIRMED:
        assert schedule_version is not None, "confirming needs the activity schedule_version"
        _schedule_new_booking(session, rsvp, schedule_version, now)
    if offer_until is not None:
        repository.schedule_expiry(session, rsvp, offer_until)
    return previous


def _lock_waitlist(session: Session, activity: RsvpActivity) -> None:
    repository.lock_rsvp_users(
        session,
        (
            row.user_id
            for row in repository.active_rsvps(session, activity.id)
            if row.status == RsvpStatus.WAITLISTED
        ),
    )


def _promote(
    session: Session,
    activity: RsvpActivity,
    now: datetime,
    request_id: str,
    *,
    fill: bool = False,
) -> None:
    deadline = offer_deadline(now, activity.starts_at)
    seats = activity.max_players - repository.counts(session, activity.id)[0]
    if deadline is None or seats < 1:
        return
    for candidate in repository.active_rsvps(session, activity.id):
        if candidate.status != RsvpStatus.WAITLISTED:
            continue
        try:
            _active(session, candidate.user_id)
        except InvalidCredentials:
            continue
        try:
            with session.begin_nested():
                _change(session, candidate, RsvpEvent.OFFER, now, request_id, offer_until=deadline)
            seats -= 1
            if not fill or seats == 0:
                return
        except IntegrityError as error:
            if not _overlap(error):
                raise


@retry_on_deadlock
def join(
    session: Session,
    activity_id: UUID | str,
    user_id: UUID,
    version: int,
    key: str,
    request_id: str,
    *,
    attribution: JoinAttribution | None = None,
    invite_token: str | None = None,
    level: RsvpLevel | None = None,
) -> RsvpView:
    with _transaction(session):
        activity = lock_rsvp_reference(session, activity_id)
        activity_id = activity.id
        repository.lock_user_joins(session, user_id)
        rsvp = repository.get_by_activity_user(session, activity_id, user_id)
        host = is_activity_owner(session, activity_id, user_id)
        now = datetime.now(UTC)
        restricted = activity.visibility == "invite_only" and not host
        invite_id = None
        if (
            not host
            and activity.status != ActivityStatus.PUBLISHED
            and (activity.status == ActivityStatus.DRAFT or rsvp is None)
        ):
            raise ActivityNotFound
        if restricted and activity.status == ActivityStatus.PUBLISHED:
            if rsvp is not None and rsvp.cancellation_reason == "removed_by_host":
                raise ActivityNotFound
            known = rsvp is not None and (
                rsvp.status in (RsvpStatus.CONFIRMED, RsvpStatus.WAITLISTED)
                or (
                    rsvp.status == RsvpStatus.OFFERED
                    and rsvp.offer_expires_at is not None
                    and rsvp.offer_expires_at > now
                )
            )
            if not known:
                if invite_token is None:
                    raise ActivityNotFound
                invite_id = check_invite(
                    session, activity_id, user_id, invite_token, now, known=False, lock=True
                )
        _active(session, user_id)
        # system_design §15.1: joining needs a verified email (EMAIL_NOT_VERIFIED, 403).
        require_verified_email(session, user_id)
        receipt = repository.claim_receipt(session, user_id, "join", key, activity_id, version)
        replay = _replay(receipt, activity_id, version, join_level=(level,))
        if replay is not None:
            return replay
        _published(activity)
        if activity.version != version:
            raise StaleActivityVersion
        if now >= activity.starts_at:
            raise InvalidRsvpTransition
        _check_level(session, activity, level, host=host)
        occupied, waiting = repository.counts(session, activity_id)
        if rsvp is not None and rsvp.cancellation_reason == "removed_by_host":
            raise RsvpBlockedByOrganiser
        previous = RsvpStatus(rsvp.status) if rsvp is not None else None
        status = join_status(
            previous,
            seats_remaining=activity.max_players - occupied,
            waiting=waiting,
            waitlist_capacity=activity.waitlist_capacity,
        )
        if rsvp is None:
            rsvp = Rsvp(id=uuid4(), activity_id=activity.id, user_id=user_id, version=1)
            session.add(rsvp)
        else:
            rsvp.version += 1
        rsvp.is_organiser = host
        rsvp.status = status
        rsvp.time_range = activity.time_range
        rsvp.queued_at = now
        if status in OCCUPIED and rsvp.first_chat_access_at is None:
            rsvp.first_chat_access_at = now
        rsvp.confirmed_at = now if status == RsvpStatus.CONFIRMED else None
        rsvp.offer_expires_at = rsvp.cancelled_at = None
        rsvp.cancellation_reason = None
        rsvp.invite_id = invite_id
        # A new join replaces the level; waitlist, offer and accept keep it (owner, 2026-12-23).
        rsvp.level = level
        rsvp.level_at = now if level is not None else None
        if invite_id is not None:
            record_invite_use(session, invite_id, user_id)
        source, impression = _join_attribution(session, activity.id, user_id, attribution)
        _record(
            session,
            rsvp,
            previous,
            "join",
            user_id,
            request_id,
            source=source,
            impression_id=impression,
        )
        if status == RsvpStatus.CONFIRMED:
            _schedule_new_booking(session, rsvp, activity.schedule_version, now)
        result = RsvpView.model_validate(rsvp)
        receipt.response = result.model_dump(mode="json")
    # After the commit, so the dispatcher finds the event; the minute scan covers a miss. The same
    # below, wherever this module commits an RSVP change.
    kick_activity_events(request_id)
    return result


@retry_on_deadlock
def accept(
    session: Session,
    rsvp_id: UUID,
    user_id: UUID,
    version: int,
    key: str,
    request_id: str,
) -> RsvpView:
    with _transaction(session):
        activity, rsvp = _owned(session, rsvp_id, user_id)
        _active(session, user_id)
        repository.lock_user_joins(session, user_id)
        receipt = repository.claim_receipt(session, user_id, "accept", key, rsvp_id, version)
        replay = _replay(receipt, rsvp_id, version)
        if replay is not None:
            return replay
        _published(activity)
        now = datetime.now(UTC)
        if rsvp.version != version and rsvp.status != RsvpStatus.EXPIRED:
            raise InvalidRsvpTransition
        _change(
            session,
            rsvp,
            RsvpEvent.ACCEPT,
            now,
            request_id,
            actor=user_id,
            schedule_version=activity.schedule_version,
        )
        result = RsvpView.model_validate(rsvp)
        receipt.response = result.model_dump(mode="json")
    kick_activity_events(request_id)
    return result


@retry_on_deadlock
def change_level(session: Session, rsvp_id: UUID, user_id: UUID, level: RsvpLevel) -> RsvpView:
    """The participant's own level, until the activity starts; the host is not told (owner,
    2026-12-23). The activity row lock (`_owned`) orders this with accept, removal and the
    host's edits. The RSVP version is not bumped, so an offer being accepted is not refused."""
    with _transaction(session):
        activity, rsvp = _owned(session, rsvp_id, user_id)
        _active(session, user_id)
        _published(activity)
        now = datetime.now(UTC)
        if now >= activity.starts_at or rsvp.status not in ACTIVE or rsvp.is_organiser:
            raise InvalidRsvpTransition
        if not category_asks_level(session, activity.category_id):
            raise LevelNotAsked
        if rsvp.level != level:
            rsvp.level = level
            rsvp.level_at = now
        return RsvpView.model_validate(rsvp)


def last_levels(session: Session, user_id: UUID) -> dict[UUID, str]:
    """The user's last given level per category, to pre-fill a join (ADR 0026 decision 4)."""
    given = repository.given_levels(session, user_id)
    categories = activity_categories(session, {activity_id for activity_id, _ in given})
    levels: dict[UUID, str] = {}
    for activity_id, level in given:
        levels.setdefault(categories[activity_id], level)
    return levels


@retry_on_deadlock
def cancel(
    session: Session, rsvp_id: UUID, user_id: UUID, version: int, request_id: str
) -> RsvpView:
    with _transaction(session):
        activity, rsvp = _owned(session, rsvp_id, user_id)
        _active(session, user_id)
        if rsvp.is_organiser:
            raise HostCannotLeave
        if rsvp.status == RsvpStatus.CANCELLED:
            return RsvpView.model_validate(rsvp)
        _published(activity)
        if rsvp.version != version:
            raise InvalidRsvpTransition
        _leave(session, activity, rsvp, datetime.now(UTC), request_id)
        result = RsvpView.model_validate(rsvp)
    kick_activity_events(request_id)
    return result


def _leave(
    session: Session, activity: RsvpActivity, rsvp: Rsvp, now: datetime, request_id: str
) -> None:
    promote = rsvp.status in OCCUPIED
    if promote:
        _lock_waitlist(session, activity)
    _change(session, rsvp, RsvpEvent.CANCEL, now, request_id, actor=rsvp.user_id)
    if promote:
        _promote(session, activity, now, request_id)


def upcoming_places(session: Session, user_id: UUID, now: datetime) -> list[UUID]:
    """The activities that have not started where this person has a place, not as the host."""
    ids = set(repository.upcoming_activity_ids(session, user_id, now))
    rows = repository.active_rsvps_of(session, user_id, list(ids))
    return sorted(row.activity_id for row in rows if not row.is_organiser)


def head_count(session: Session, activity_id: UUID) -> tuple[int, int]:
    """How many people besides the host have a place (confirmed or offered), and how many wait."""
    people = [row for row in repository.active_rsvps(session, activity_id) if not row.is_organiser]
    seated = sum(row.status in OCCUPIED for row in people)
    return seated, len(people) - seated


def host_has_booking(session: Session, activity_id: UUID) -> bool:
    return repository.host_has_booking(session, activity_id)


def leave_upcoming(session: Session, user_id: UUID, request_id: str) -> None:
    """Give up the places of a deleted or deactivated account in activities that have not started
    (ADR 0028, T-W8.05).

    One activity per transaction (L1). A place already left is not found again."""
    with session.begin():
        activity_ids = repository.upcoming_activity_ids(session, user_id, datetime.now(UTC))
    for activity_id in activity_ids:
        _leave_upcoming(session, activity_id, user_id, request_id)
    if activity_ids:
        kick_activity_events(request_id)


@retry_on_deadlock
def _leave_upcoming(session: Session, activity_id: UUID, user_id: UUID, request_id: str) -> None:
    with _transaction(session):
        activity = lock_for_rsvp(session, activity_id)
        rsvp = repository.get_by_activity_user(session, activity_id, user_id)
        now = datetime.now(UTC)
        if (
            activity.status == ActivityStatus.PUBLISHED
            and now < activity.starts_at  # started: the booking is history
            and rsvp is not None
            and rsvp.status in ACTIVE
            and not rsvp.is_organiser
        ):
            _leave(session, activity, rsvp, now, request_id)


def forget_requests(session: Session, user_id: UUID) -> None:
    """Delete the reminder choices and the idempotency receipts of a deleted account."""
    repository.delete_requests(session, user_id)


@retry_on_deadlock
def remove_by_host(
    session: Session, activity_id: UUID, rsvp_id: UUID, host_id: UUID, version: int, request_id: str
) -> RsvpView:
    with _transaction(session):
        activity = lock_for_rsvp(session, activity_id)
        require_roster_access(
            session,
            activity_id,
            host_id,
            limited_activities(host_id),
            historical_activities(host_id),
        )
        rsvp = session.get(Rsvp, rsvp_id, populate_existing=True)
        if rsvp is None or rsvp.activity_id != activity_id:
            raise RsvpNotFound
        if rsvp.is_organiser or rsvp.user_id == host_id:
            raise HostCannotLeave
        _published(activity)
        now = datetime.now(UTC)
        if now >= activity.starts_at or rsvp.version != version:
            raise InvalidRsvpTransition
        promote = rsvp.status in OCCUPIED
        if promote:
            _lock_waitlist(session, activity)
        _change(
            session,
            rsvp,
            RsvpEvent.WITHDRAW,
            now,
            request_id,
            actor=host_id,
            reason="removed_by_host",
        )
        if promote:
            _promote(session, activity, now, request_id)
        result = RsvpView.model_validate(rsvp)
    kick_activity_events(request_id)
    return result


@retry_on_deadlock
def expire(
    session: Session,
    activity_id: UUID,
    rsvp_id: UUID,
    offer_version: int,
    request_id: str,
) -> None:
    with _transaction(session):
        activity = lock_for_rsvp(session, activity_id)
        rsvp = session.get(Rsvp, rsvp_id, populate_existing=True)
        if (
            activity.status != ActivityStatus.PUBLISHED
            or rsvp is None
            or rsvp.activity_id != activity_id
            or rsvp.status != RsvpStatus.OFFERED
            or rsvp.version != offer_version
        ):
            return
        now = datetime.now(UTC)
        _lock_waitlist(session, activity)
        _change(session, rsvp, RsvpEvent.EXPIRE, now, request_id)
        _promote(session, activity, now, request_id)
    kick_activity_events(request_id)


def _reschedule(
    session: Session,
    row: Rsvp,
    activity: RsvpActivity,
    actor: UUID,
    request_id: str,
    now: datetime,
    offsets: Sequence[int],
) -> None:
    status = RsvpStatus(row.status)
    if status not in ACTIVE:
        row.time_range = activity.time_range
        return
    if status in OCCUPIED:
        try:
            with session.begin_nested():
                row.time_range = activity.time_range
                session.flush()
        except IntegrityError as error:
            if not _overlap(error):
                raise
            _change(
                session,
                row,
                RsvpEvent.WITHDRAW,
                now,
                request_id,
                actor=actor,
                reason="time_changed",
            )
            row.time_range = activity.time_range
            return
    row.time_range = activity.time_range
    deadline = row.offer_expires_at
    if status == RsvpStatus.CONFIRMED:
        repository.cancel_reminders(session, row)
    if status == RsvpStatus.OFFERED and deadline is not None:
        repository.cancel_expiry(session, row)
        deadline = min(deadline, activity.starts_at - timedelta(minutes=15))
        row.offer_expires_at = deadline
        if deadline <= now:
            _change(
                session, row, RsvpEvent.EXPIRE, now, request_id, actor=actor, reason="time_changed"
            )
            return
    row.version += 1
    session.flush()
    repository.enqueue_update(session, row, request_id, "time_changed")
    if status == RsvpStatus.CONFIRMED:
        repository.schedule_reminders(session, row, activity.schedule_version, now, offsets)
    if status == RsvpStatus.OFFERED and deadline is not None:
        repository.schedule_expiry(session, row, deadline)


def _release_gone(session: Session, rows: Sequence[Rsvp], request_id: str, now: datetime) -> None:
    """Give up the places of deleted or deactivated accounts in an activity that had started and
    now has not (ADR 0028). While it had started their places were history, so no cleanup left
    them, and none would come back for them.

    The accounts are held until the commit (L1), so a deletion or deactivation either has been
    seen here or waits, and then finds the activity not started."""
    places = [row for row in rows if row.status in ACTIVE and not row.is_organiser]
    active = hold_active_accounts(session, {row.user_id for row in places})
    for row in places:
        if row.user_id not in active:
            _change(session, row, RsvpEvent.CANCEL, now, request_id, actor=row.user_id)


def change_activity(
    session: Session,
    previous: RsvpActivity,
    proposed: RsvpActivity,
    actor: UUID,
    request_id: str,
    now: datetime,
) -> None:
    rows = repository.all_rsvps(session, previous.id)
    confirmed = sum(row.status == RsvpStatus.CONFIRMED for row in rows)
    occupied = sum(row.status in OCCUPIED for row in rows)
    waiting = sum(row.status == RsvpStatus.WAITLISTED for row in rows)
    if proposed.max_players < confirmed:
        raise CapacityBelowConfirmed
    if proposed.max_players < occupied:
        raise CapacityBelowOccupied
    if proposed.waitlist_capacity < waiting:
        raise CapacityBelowWaitlist
    time_changed = previous.time_range != proposed.time_range
    promote = proposed.status == ActivityStatus.PUBLISHED and (
        time_changed or proposed.max_players > previous.max_players
    )
    if time_changed or promote:
        locked_statuses = ACTIVE if time_changed else {RsvpStatus.WAITLISTED}
        repository.lock_rsvp_users(
            session, (row.user_id for row in rows if row.status in locked_statuses)
        )
    if (
        time_changed
        and proposed.status == ActivityStatus.PUBLISHED
        and previous.starts_at <= now < proposed.starts_at
    ):
        # The promotion below fills what this frees.
        _release_gone(session, rows, request_id, now)
    schedule_changed = time_changed or proposed.schedule_version != previous.schedule_version
    reminders = (
        repository.selected_reminders(
            session, [row.id for row in rows if row.status == RsvpStatus.CONFIRMED]
        )
        if schedule_changed
        else {}
    )
    if time_changed:
        for row in rows:
            _reschedule(session, row, proposed, actor, request_id, now, reminders.get(row.id, ()))
    elif schedule_changed:
        # Venue change: same time and RSVP versions, reminders move to the new schedule key.
        for row in rows:
            if row.status == RsvpStatus.CONFIRMED:
                repository.cancel_reminders(session, row)
                repository.schedule_reminders(
                    session, row, proposed.schedule_version, now, reminders.get(row.id, ())
                )
            if row.status in ACTIVE:
                # Tells the person (T-W5.01); the RSVP itself is unchanged.
                repository.enqueue_update(
                    session,
                    row,
                    request_id,
                    "venue_changed",
                    schedule_version=proposed.schedule_version,
                )
    if promote:
        _promote(session, proposed, now, request_id, fill=True)


def withdraw_active(
    session: Session,
    activity_id: UUID,
    actor_id: UUID | None,
    request_id: str,
    now: datetime,
) -> None:
    """Withdraw RSVPs using the caller's transaction and activity row lock."""
    held = repository.gear_seats(session, activity_id, now)
    for rsvp in repository.active_rsvps(session, activity_id):
        rsvp.cancelled_with_seat = rsvp.user_id in held
        _change(session, rsvp, RsvpEvent.WITHDRAW, now, request_id, actor=actor_id)


def purge_expired_receipts(session: Session, now: datetime) -> int:
    total = 0
    cutoff = now - timedelta(days=7)
    while True:
        with session.begin():
            removed = repository.purge_receipt_batch(session, cutoff, 1000)
        if not removed:
            return total
        total += removed


@retry_on_deadlock
def set_reminders(
    session: Session, rsvp_id: UUID, user_id: UUID, selection: ReminderSelection
) -> ReminderSelection:
    with _transaction(session):
        activity, rsvp = _owned(session, rsvp_id, user_id)
        _active(session, user_id)
        _published(activity)
        now = datetime.now(UTC)
        if rsvp.status != RsvpStatus.CONFIRMED or now >= activity.starts_at:
            raise InvalidRsvpTransition
        repository.replace_reminders(session, rsvp.id, selection.offsets)
        repository.reschedule_user_reminders(
            session, rsvp, activity.schedule_version, now, selection.offsets
        )
    return selection


def reminder_recipient(
    session: Session,
    activity_id: UUID,
    rsvp_id: UUID,
    version: int,
    kind: str,
    schedule_version: int,
    *,
    offset_minutes: int | None = None,
) -> UUID | None:
    """The user a reminder is still right for, or None: it is stale and must not be sent.

    Stale means the activity is no longer published or has not reached the reminder window, the
    schedule it was made for changed (time or venue), or the booking is no longer confirmed.
    """
    offset = STANDARD_REMINDER_OFFSETS.get(kind)
    if (
        kind == "user_reminder"
        and offset_minutes is not None
        and offset_minutes in USER_REMINDER_OFFSETS
    ):
        offset = timedelta(minutes=offset_minutes)
    if offset is None:
        return None
    activity = lock_for_rsvp(session, activity_id)
    now = datetime.now(UTC)
    if (
        activity.status != ActivityStatus.PUBLISHED
        or activity.schedule_version != schedule_version
        or not activity.starts_at - offset <= now < activity.starts_at
    ):
        return None
    rsvp = session.get(Rsvp, rsvp_id, populate_existing=True)
    if (
        rsvp is None
        or rsvp.activity_id != activity_id
        or rsvp.version != version
        or rsvp.status != RsvpStatus.CONFIRMED
    ):
        return None
    if kind == "user_reminder" and (
        offset_minutes is None or not repository.has_reminder(session, rsvp_id, offset_minutes)
    ):
        return None
    return rsvp.user_id


class OpenOffer(NamedTuple):
    version: int
    expires_at: datetime


def open_offer(session: Session, rsvp_id: UUID, user_id: UUID) -> OpenOffer | None:
    """This user's offer if it is open now, with the version to accept it at (T-W5.02), else None.

    A message about an offer is right while this is not None, whatever version the RSVP had when
    the message was made: a time change raises the version and keeps the offer. One past its
    deadline is not open, even before the worker marks it expired.
    """
    rsvp = session.get(Rsvp, rsvp_id, populate_existing=True)
    if (
        rsvp is None
        or rsvp.user_id != user_id
        or rsvp.status != RsvpStatus.OFFERED
        or rsvp.offer_expires_at is None
        or rsvp.offer_expires_at <= datetime.now(UTC)
    ):
        return None
    return OpenOffer(rsvp.version, rsvp.offer_expires_at)


def viewer_rsvps(
    session: Session, user_id: UUID, activity_ids: Sequence[UUID]
) -> dict[UUID, ViewerRsvp]:
    """The user's active RSVP per activity, for `ActivityView.viewer` (T-W3.02).

    A waitlisted RSVP carries its queue position, computed now (owner, 2026-12-17).
    """
    rsvps = repository.active_rsvps_of(session, user_id, activity_ids)
    positions = repository.waitlist_positions(
        session, [rsvp.id for rsvp in rsvps if rsvp.status == RsvpStatus.WAITLISTED]
    )
    return {
        rsvp.activity_id: ViewerRsvp.model_validate(rsvp, from_attributes=True).model_copy(
            update={"position": positions.get(rsvp.id)}
        )
        for rsvp in rsvps
    }


def seat_counts(session: Session, activity_ids: Sequence[UUID]) -> dict[UUID, tuple[int, int]]:
    """Seats taken (confirmed and offered) and waitlisted, per activity, in one query."""
    return repository.counts_for(session, activity_ids)


def occupied_counts() -> Select[tuple[UUID, int]]:
    return repository.occupied_counts()


def member_activities(session: Session, user_id: UUID, activity_ids: Sequence[UUID]) -> set[UUID]:
    """Of these activities, where the user is a member (T-W6.01)."""
    return repository.member_activity_ids(session, user_id, activity_ids, datetime.now(UTC))


def shared_activity_users(session: Session, user_id: UUID, others: set[UUID]) -> set[UUID]:
    """Of `others`, who held or hosted a seat in an activity the user did too (T-W6.01)."""
    return repository.shared_activity_users(session, user_id, others)


def user_bookings(
    session: Session,
    user_id: UUID,
    *,
    among: Select[tuple[UUID]] | None = None,
    hosted_or_in: Select[tuple[UUID]] | None = None,
    after: tuple[datetime, UUID] | None = None,
    limit: int | None = None,
) -> list[Booking]:
    """A person's RSVPs for a profile: `among` limits the activities, `hosted_or_in` keeps the
    host seats and the bookings it selects, `after` and `limit` page newest first by (start, id)."""
    rows = repository.bookings(
        session, user_id, among=among, hosted_or_in=hosted_or_in, after=after, limit=limit
    )
    return [_booking(row) for row in rows]


def _booking(row: Rsvp) -> Booking:
    assert row.time_range.lower is not None and row.time_range.upper is not None
    return Booking(
        id=row.id,
        activity_id=row.activity_id,
        status=RsvpStatus(row.status),
        is_organiser=row.is_organiser,
        cancellation_reason=row.cancellation_reason,
        confirmed_at=row.confirmed_at,
        cancelled_at=row.cancelled_at,
        starts_at=row.time_range.lower,
        ends_at=row.time_range.upper,
    )


def limited_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return repository.limited_activities(user_id)


def removed_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return repository.removed_activities(user_id)


def historical_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return repository.historical_activities(user_id)


def confirmed_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return repository.confirmed_activities(user_id)


def booking_ids(activity_id: UUID) -> Select[tuple[UUID]]:
    return repository.booking_ids(activity_id)


def has_confirmed_participant(session: Session, activity_id: UUID) -> bool:
    return repository.has_confirmed_participant(session, activity_id)


def confirmed_people(session: Session, activity_id: UUID) -> tuple[list[UUID], bool]:
    """The confirmed participants, and whether the host has a seat too."""
    rows = repository.confirmed_people(session, activity_id)
    return [user_id for user_id, host in rows if not host], any(host for _, host in rows)


@dataclass(frozen=True)
class TeamSeat:
    """A confirmed seat, for forming teams. The level goes to nobody but the host (INV-29)."""

    rsvp_id: UUID
    user_id: UUID
    level: str | None
    is_organiser: bool
    since: datetime  # coming back starts a new seat with the same RSVP id


def team_seats(session: Session, activity_id: UUID) -> list[TeamSeat]:
    return [TeamSeat(*row) for row in repository.team_seats(session, activity_id)]


def seat_starts() -> Select[tuple[UUID, UUID, datetime]]:
    """(activity, person, since when) of every confirmed seat. Coming back starts a new one."""
    return repository.seat_starts()


def finished_bookings(
    people: Select[tuple[UUID]], *, since: datetime, until: datetime
) -> Select[tuple[UUID, UUID]]:
    """A subquery of (booking, person) for these people's activities that ended in the period.

    Without host seats (INV-26) and without bookings the host removed.
    """
    return repository.finished_bookings(people, since, until)


def venue_member_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return repository.venue_member_activities(user_id)


def reserve_host_seat(
    session: Session, activity: RsvpActivity, host: UUID, now: datetime, request_id: str
) -> None:
    repository.lock_user_joins(session, host)
    seat = Rsvp(
        id=uuid4(),
        activity_id=activity.id,
        user_id=host,
        version=1,
        status=RsvpStatus.CONFIRMED,
        is_organiser=True,
        confirmed_at=now,
        first_chat_access_at=now,
        queued_at=now,
        time_range=activity.time_range,
    )
    session.add(seat)
    try:
        _record(session, seat, None, "host_plays", host, request_id)
    except IntegrityError as error:
        if _overlap(error):
            raise RsvpTimeConflict from error
        raise
    _schedule_new_booking(session, seat, activity.schedule_version, now)


def seated_in(session: Session, user_id: UUID, activity_ids: Sequence[UUID]) -> set[UUID]:
    """The activities, of those given, where the user holds a confirmed or offered seat."""
    return repository.occupied_activity_ids(session, user_id, activity_ids)


recommendation_counts = repository.recommendation_counts
joined_activities = repository.joined_activities
conflict_times = repository.conflict_times
recommendation_history = repository.recommendation_history
recommendation_peer_counts = repository.recommendation_peer_counts


def chat_access(user_id: UUID, now: datetime) -> Select[tuple[UUID, datetime, bool, bool]]:
    return repository.chat_access(user_id, now)


def socket_seats(user_ids: set[UUID], now: datetime) -> Select[tuple[UUID, UUID, datetime | None]]:
    return repository.socket_seats(user_ids, now)


def gear_seats(session: Session, activity_id: UUID, now: datetime) -> dict[UUID, datetime]:
    return repository.gear_seats(session, activity_id, now)


def has_activity_seat(session: Session, activity_id: UUID, user_id: UUID) -> bool:
    return bool(seated_in(session, user_id, [activity_id]))


@dataclass(frozen=True)
class AttendanceBooking:
    id: UUID
    user_id: UUID


def attendance_bookings(
    session: Session,
    activity_id: UUID,
    *,
    cursor: UUID | None = None,
    limit: int | None = None,
    cutoff: datetime | None = None,
) -> list[AttendanceBooking]:
    return [
        AttendanceBooking(rsvp_id, user_id)
        for rsvp_id, user_id in repository.attendance_bookings(
            session, activity_id, cutoff, cursor, limit
        )
    ]


def update_attendance_cache(session: Session, labels: dict[UUID, str]) -> None:
    for row in repository.find_by_ids(session, set(labels)):
        row.attendance_status = labels[row.id]


def my_rsvps(
    session: Session,
    user_id: UUID,
    activity_id: UUID | None,
    cursor: UUID | None,
    limit: int,
    upcoming: bool = False,
) -> PersonalRsvpPage:
    """`upcoming`: only confirmed, offered and waitlisted RSVPs not yet started, soonest first."""
    with session.begin():
        require_active_account(session, user_id)
        rows = repository.page(
            session,
            user_id=user_id,
            activity_id=activity_id,
            cursor=cursor,
            limit=limit,
            upcoming_after=datetime.now(UTC) if upcoming else None,
        )
        next_cursor = rows[limit - 1].id if len(rows) > limit else None
        rows = rows[:limit]
        details = booked_activities(session, {row.activity_id for row in rows})
        reminders = repository.selected_reminders(session, [row.id for row in rows])
        items = []
        for row in rows:
            title, starts = details[row.activity_id]
            items.append(
                PersonalRsvp(
                    **RsvpView.model_validate(row).model_dump(),
                    activity_title=title,
                    activity_starts_at=starts,
                    reminder_offsets=reminders.get(row.id, []),
                )
            )
        return PersonalRsvpPage(items=items, next_cursor=next_cursor)


def roster(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    cursor: UUID | None,
    limit: int,
) -> RosterPage:
    with session.begin():
        require_roster_access(
            session,
            activity_id,
            user_id,
            limited_activities(user_id),
            historical_activities(user_id),
        )
        rows = repository.page(session, activity_id=activity_id, cursor=cursor, limit=limit)
        next_cursor = rows[limit - 1].id if len(rows) > limit else None
        rows = rows[:limit]
        names = get_display_names(session, {row.user_id for row in rows})
        # A member's level: only the host and the member themselves see it (INV-29).
        host = is_activity_owner(session, activity_id, user_id)
        views = [(row, RsvpView.model_validate(row)) for row in rows]
        items = [
            RosterEntry(
                **view.model_dump(exclude={"level"}),
                level=view.level if host or row.user_id == user_id else None,
                display_name=names[row.user_id] or DELETED_USER,
                is_deleted=names[row.user_id] is None,
                is_organiser=row.is_organiser,
            )
            for row, view in views
        ]
        return RosterPage(items=items, next_cursor=next_cursor)
