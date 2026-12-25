import hashlib
from collections.abc import Iterable, Sequence
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    ColumnElement,
    Select,
    and_,
    case,
    delete,
    func,
    literal,
    or_,
    select,
    text,
    tuple_,
    update,
)
from sqlalchemy.dialects.postgresql import Range, insert
from sqlalchemy.orm import Session, aliased

from gatherx.core.reminders import STANDARD_REMINDER_OFFSETS, ReminderOffset
from gatherx.modules.rsvp.models import Rsvp, RsvpReminder, RsvpRequestReceipt, RsvpStatusHistory
from gatherx.modules.rsvp.state_machine import ACTIVE, OCCUPIED, RsvpStatus


def historical_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return select(Rsvp.activity_id).where(Rsvp.user_id == user_id)


def removed_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return historical_activities(user_id).where(Rsvp.cancellation_reason == "removed_by_host")


def limited_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return historical_activities(user_id).where(
        or_(
            Rsvp.status == RsvpStatus.WAITLISTED,
            Rsvp.activity_id.in_(venue_member_activities(user_id)),
        )
    )


def _live_seat(now: datetime | ColumnElement[datetime]) -> ColumnElement[bool]:
    return or_(
        Rsvp.status == RsvpStatus.CONFIRMED,
        and_(Rsvp.status == RsvpStatus.OFFERED, Rsvp.offer_expires_at > now),
    )


def chat_access(user_id: UUID, now: datetime) -> Select[tuple[UUID, datetime, bool, bool]]:
    live = _live_seat(now)
    withdrawn_on_cancel = and_(
        Rsvp.cancelled_with_seat,
        Rsvp.status == RsvpStatus.WITHDRAWN,
        Rsvp.cancellation_reason == "activity_cancelled",
    )
    return select(
        Rsvp.activity_id,
        func.coalesce(Rsvp.first_chat_access_at, Rsvp.confirmed_at, Rsvp.queued_at).label(
            "joined_at"
        ),
        live.label("live"),
        withdrawn_on_cancel.label("withdrawn_on_cancel"),
    ).where(Rsvp.user_id == user_id, or_(live, withdrawn_on_cancel))


def seat_held() -> ColumnElement[bool]:
    """The person held or hosted a seat at some point, whatever happened to it afterwards."""
    return or_(
        Rsvp.is_organiser.is_(True),
        Rsvp.confirmed_at.is_not(None),
        Rsvp.status == RsvpStatus.CONFIRMED,
    )


def member_activity_ids(
    session: Session, user_id: UUID, activity_ids: Sequence[UUID], now: datetime
) -> set[UUID]:
    """Where the user is a member: a live seat, or a seat kept read access after a cancellation."""
    if not activity_ids:
        return set()
    withdrawn_on_cancel = and_(
        Rsvp.cancelled_with_seat,
        Rsvp.status == RsvpStatus.WITHDRAWN,
        Rsvp.cancellation_reason == "activity_cancelled",
    )
    return set(
        session.scalars(
            select(Rsvp.activity_id).where(
                Rsvp.user_id == user_id,
                Rsvp.activity_id.in_(activity_ids),
                or_(_live_seat(now), withdrawn_on_cancel),
            )
        )
    )


def shared_activity_users(session: Session, user_id: UUID, others: set[UUID]) -> set[UUID]:
    """Of `others`, those who held or hosted a seat in an activity the user did too."""
    if not others:
        return set()
    mine = aliased(Rsvp)
    return set(
        session.scalars(
            select(Rsvp.user_id)
            .join(mine, mine.activity_id == Rsvp.activity_id)
            .where(
                Rsvp.user_id.in_(others),
                mine.user_id == user_id,
                Rsvp.id != mine.id,
                seat_held(),
                or_(
                    mine.is_organiser.is_(True),
                    mine.confirmed_at.is_not(None),
                    mine.status == RsvpStatus.CONFIRMED,
                ),
            )
            .distinct()
        )
    )


def bookings(
    session: Session,
    user_id: UUID,
    *,
    among: Select[tuple[UUID]] | None,
    hosted_or_in: Select[tuple[UUID]] | None,
    after: tuple[datetime, UUID] | None,
    limit: int | None,
) -> list[Rsvp]:
    """The user's RSVPs, newest activity first; keyset on (start, id)."""
    start = func.lower(Rsvp.time_range)
    query = select(Rsvp).where(Rsvp.user_id == user_id).order_by(start.desc(), Rsvp.id.desc())
    if among is not None:
        query = query.where(Rsvp.activity_id.in_(among))
    if hosted_or_in is not None:
        query = query.where(
            or_(
                Rsvp.is_organiser.is_(True),
                and_(Rsvp.status == RsvpStatus.CONFIRMED, Rsvp.id.in_(hosted_or_in)),
            )
        )
    if after is not None:
        query = query.where(tuple_(start, Rsvp.id) < tuple_(literal(after[0]), literal(after[1])))
    if limit is not None:
        query = query.limit(limit)
    return list(session.scalars(query))


def upcoming_activity_ids(session: Session, user_id: UUID, now: datetime) -> list[UUID]:
    return list(
        session.scalars(
            joined_activities(user_id)
            .where(func.lower(Rsvp.time_range) > now)
            .order_by(Rsvp.activity_id)
        )
    )


def delete_requests(session: Session, user_id: UUID) -> None:
    mine = select(Rsvp.id).where(Rsvp.user_id == user_id)
    session.execute(delete(RsvpReminder).where(RsvpReminder.rsvp_id.in_(mine)))
    session.execute(delete(RsvpRequestReceipt).where(RsvpRequestReceipt.user_id == user_id))


def socket_seats(user_ids: set[UUID], now: datetime) -> Select[tuple[UUID, UUID, datetime | None]]:
    return select(
        Rsvp.user_id,
        Rsvp.activity_id,
        case((Rsvp.status == RsvpStatus.OFFERED, Rsvp.offer_expires_at)).label("offer_until"),
    ).where(Rsvp.user_id.in_(user_ids), _live_seat(now))


def gear_seats(session: Session, activity_id: UUID, now: datetime) -> dict[UUID, datetime]:
    seats = session.execute(
        select(Rsvp.user_id, Rsvp.queued_at).where(
            Rsvp.activity_id == activity_id,
            _live_seat(now),
        )
    )
    return {user_id: queued_at for user_id, queued_at in seats}


def confirmed_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return select(Rsvp.activity_id).where(
        Rsvp.user_id == user_id, Rsvp.status == RsvpStatus.CONFIRMED
    )


def booking_ids(activity_id: UUID) -> Select[tuple[UUID]]:
    return select(Rsvp.id).where(Rsvp.activity_id == activity_id)


def has_confirmed_participant(session: Session, activity_id: UUID) -> bool:
    confirmed = select(Rsvp.id).where(
        Rsvp.activity_id == activity_id,
        Rsvp.is_organiser.is_(False),
        or_(
            Rsvp.status == RsvpStatus.CONFIRMED,
            Rsvp.confirmed_at.is_not(None),
            select(RsvpStatusHistory.id)
            .where(
                RsvpStatusHistory.rsvp_id == Rsvp.id,
                RsvpStatusHistory.to_status == RsvpStatus.CONFIRMED,
            )
            .exists(),
        ),
    )
    return bool(session.scalar(select(confirmed.exists())))


def confirmed_people(session: Session, activity_id: UUID) -> list[tuple[UUID, bool]]:
    rows = session.execute(
        select(Rsvp.user_id, Rsvp.is_organiser).where(
            Rsvp.activity_id == activity_id, Rsvp.status == RsvpStatus.CONFIRMED
        )
    )
    return [(user_id, is_organiser) for user_id, is_organiser in rows]


def _seat_start() -> ColumnElement[datetime]:
    return func.coalesce(Rsvp.confirmed_at, Rsvp.queued_at)


def team_seats(
    session: Session, activity_id: UUID
) -> list[tuple[UUID, UUID, str | None, bool, datetime]]:
    rows = session.execute(
        select(Rsvp.id, Rsvp.user_id, Rsvp.level, Rsvp.is_organiser, _seat_start()).where(
            Rsvp.activity_id == activity_id, Rsvp.status == RsvpStatus.CONFIRMED
        )
    )
    return list(rows.tuples())


def seat_starts() -> Select[tuple[UUID, UUID, datetime]]:
    return select(
        Rsvp.activity_id,
        Rsvp.user_id,
        _seat_start().label("since"),
    ).where(Rsvp.status == RsvpStatus.CONFIRMED)


def finished_bookings(
    people: Select[tuple[UUID]], since: datetime, until: datetime
) -> Select[tuple[UUID, UUID]]:
    ended_at = func.upper(Rsvp.time_range)
    return select(Rsvp.id, Rsvp.user_id).where(
        Rsvp.user_id.in_(people),
        Rsvp.is_organiser.is_(False),
        Rsvp.cancellation_reason.is_distinct_from("removed_by_host"),
        ended_at > since,
        ended_at <= until,
    )


def venue_member_activities(user_id: UUID) -> Select[tuple[UUID]]:
    """Access ends at the offer deadline, independently of the expiry worker."""
    return select(Rsvp.activity_id).where(
        Rsvp.user_id == user_id,
        _live_seat(func.now()),
    )


def join_lock_key(user_id: UUID) -> int:
    """The advisory-lock key of one user's joins: a signed 64-bit integer.

    Namespaced by the prefix so no other advisory lock can share it. Every server version must
    derive the same key, or they stop queuing each other's joins: a test pins it.
    """
    digest = hashlib.sha256(b"gatherx:rsvp-join:" + user_id.bytes).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def lock_user_joins(session: Session, user_id: UUID) -> None:
    """Hold this user's RSVP advisory lock until the transaction ends (L1)."""
    session.execute(select(func.pg_advisory_xact_lock(literal(join_lock_key(user_id), BigInteger))))


def lock_rsvp_users(session: Session, user_ids: Iterable[UUID]) -> None:
    """Acquire user locks in ascending advisory key order after the activity row lock."""
    for user_id in sorted(set(user_ids), key=join_lock_key):
        lock_user_joins(session, user_id)


def get_by_activity_user(session: Session, activity_id: UUID, user_id: UUID) -> Rsvp | None:
    return session.scalar(
        select(Rsvp).where(Rsvp.activity_id == activity_id, Rsvp.user_id == user_id)
    )


def owned_activity_id(session: Session, rsvp_id: UUID, user_id: UUID) -> UUID | None:
    return session.scalar(
        select(Rsvp.activity_id).where(Rsvp.id == rsvp_id, Rsvp.user_id == user_id)
    )


def counts(session: Session, activity_id: UUID) -> tuple[int, int]:
    occupied, waiting = session.execute(
        select(
            func.count().filter(Rsvp.status.in_(OCCUPIED)),
            func.count().filter(Rsvp.status == RsvpStatus.WAITLISTED),
        )
        .select_from(Rsvp)
        .where(Rsvp.activity_id == activity_id)
    ).one()
    return int(occupied), int(waiting)


def occupied_counts() -> Select[tuple[UUID, int]]:
    """The seat totals used by the roster and by public availability filters."""
    return (
        select(Rsvp.activity_id, func.count().label("occupied"))
        .where(Rsvp.status.in_(OCCUPIED))
        .group_by(Rsvp.activity_id)
    )


def recommendation_counts() -> Select[tuple[UUID, int, int]]:
    return (
        select(
            Rsvp.activity_id,
            func.count().filter(Rsvp.status.in_(OCCUPIED)).label("occupied"),
            func.count().filter(Rsvp.status == RsvpStatus.WAITLISTED).label("waiting"),
        )
        .where(Rsvp.status.in_(ACTIVE))
        .group_by(Rsvp.activity_id)
    )


def joined_activities(user_id: UUID) -> Select[tuple[UUID]]:
    return historical_activities(user_id).where(Rsvp.status.in_(ACTIVE))


def conflict_times(user_id: UUID, now: datetime) -> Select[tuple[Range[datetime]]]:
    return select(Rsvp.time_range).where(
        Rsvp.user_id == user_id, _live_seat(now), func.upper(Rsvp.time_range) > now
    )


def recommendation_history(
    session: Session, user_id: UUID, limit: int
) -> list[tuple[UUID, datetime]]:
    """The user's confirmed bookings, latest first, without hosting (RQ1 replay `bookings`)."""
    start = func.lower(Rsvp.time_range)
    rows = session.execute(
        select(Rsvp.activity_id, start)
        .where(
            Rsvp.user_id == user_id,
            ~Rsvp.is_organiser,
            Rsvp.status == RsvpStatus.CONFIRMED,
        )
        .order_by(start.desc(), Rsvp.activity_id)
        .limit(limit)
    ).tuples()
    return list(rows)


def recommendation_peer_counts(
    session: Session, history_ids: Sequence[UUID], activity_ids: Sequence[UUID]
) -> dict[UUID, int]:
    """Per activity, its participants who also hold a seat in one of `history_ids`."""
    if not history_ids or not activity_ids:
        return {}
    peers = select(Rsvp.user_id).where(
        Rsvp.activity_id.in_(history_ids), Rsvp.status == RsvpStatus.CONFIRMED
    )
    rows = session.execute(
        select(Rsvp.activity_id, func.count())
        .where(
            Rsvp.activity_id.in_(activity_ids),
            Rsvp.user_id.in_(peers),
            Rsvp.status == RsvpStatus.CONFIRMED,
            ~Rsvp.is_organiser,
        )
        .group_by(Rsvp.activity_id)
    ).tuples()
    return {activity_id: int(count) for activity_id, count in rows}


def counts_for(session: Session, activity_ids: Sequence[UUID]) -> dict[UUID, tuple[int, int]]:
    """(occupied, waitlisted) for each id given, zero when an activity has no RSVPs."""
    found: dict[UUID, tuple[int, int]] = {activity_id: (0, 0) for activity_id in activity_ids}
    if not activity_ids:
        return found
    rows = session.execute(
        select(
            Rsvp.activity_id,
            func.count().filter(Rsvp.status.in_(OCCUPIED)),
            func.count().filter(Rsvp.status == RsvpStatus.WAITLISTED),
        )
        .where(Rsvp.activity_id.in_(activity_ids))
        .group_by(Rsvp.activity_id)
    ).tuples()
    for activity_id, occupied, waiting in rows:
        found[activity_id] = (int(occupied), int(waiting))
    return found


def confirmed_activity_ids(session: Session, user_id: UUID, ids: Sequence[UUID]) -> set[UUID]:
    return (
        set(
            session.scalars(
                select(Rsvp.activity_id).where(
                    Rsvp.user_id == user_id,
                    Rsvp.activity_id.in_(ids),
                    Rsvp.status == RsvpStatus.CONFIRMED,
                )
            )
        )
        if ids
        else set()
    )


def occupied_activity_ids(
    session: Session, user_id: UUID, activity_ids: Sequence[UUID]
) -> set[UUID]:
    if not activity_ids:
        return set()
    return set(
        session.scalars(venue_member_activities(user_id).where(Rsvp.activity_id.in_(activity_ids)))
    )


def active_rsvps(session: Session, activity_id: UUID) -> list[Rsvp]:
    return list(
        session.scalars(
            select(Rsvp)
            .where(
                Rsvp.activity_id == activity_id,
                Rsvp.status.in_(ACTIVE),
            )
            .order_by(Rsvp.queued_at, Rsvp.id)
        )
    )


def all_rsvps(session: Session, activity_id: UUID) -> list[Rsvp]:
    return list(session.scalars(select(Rsvp).where(Rsvp.activity_id == activity_id)))


def find_by_ids(session: Session, ids: set[UUID]) -> list[Rsvp]:
    return list(session.scalars(select(Rsvp).where(Rsvp.id.in_(ids)))) if ids else []


def page(
    session: Session,
    *,
    activity_id: UUID | None = None,
    user_id: UUID | None = None,
    cursor: UUID | None = None,
    limit: int,
    upcoming_after: datetime | None = None,
) -> list[Rsvp]:
    """By id; with `upcoming_after`, only active RSVPs starting later, soonest first."""
    if upcoming_after is not None:
        start = func.lower(Rsvp.time_range)
        query = (
            select(Rsvp)
            .where(Rsvp.status.in_(ACTIVE), start > upcoming_after)
            .order_by(start, Rsvp.id)
            .limit(limit + 1)
        )
        if user_id is not None:
            query = query.where(Rsvp.user_id == user_id)
        if activity_id is not None:
            query = query.where(Rsvp.activity_id == activity_id)
        if cursor is not None:
            last = select(func.lower(Rsvp.time_range), Rsvp.id).where(Rsvp.id == cursor)
            query = query.where(tuple_(start, Rsvp.id) > last.scalar_subquery())
        return list(session.scalars(query))
    query = select(Rsvp).order_by(Rsvp.id).limit(limit + 1)
    if activity_id is not None:
        query = query.where(Rsvp.activity_id == activity_id)
    if user_id is not None:
        query = query.where(Rsvp.user_id == user_id)
    if cursor is not None:
        query = query.where(Rsvp.id > cursor)
    return list(session.scalars(query))


def attendance_bookings(
    session: Session,
    activity_id: UUID,
    cutoff: datetime | None,
    cursor: UUID | None,
    limit: int | None,
) -> list[tuple[UUID, UUID]]:
    query = (
        select(Rsvp.id, Rsvp.user_id)
        .where(
            Rsvp.activity_id == activity_id,
            Rsvp.is_organiser.is_(False),
            Rsvp.cancellation_reason.is_distinct_from("removed_by_host"),
        )
        .order_by(Rsvp.id)
    )
    if cutoff is not None:
        query = query.where(
            or_(
                and_(
                    Rsvp.status == RsvpStatus.CONFIRMED,
                    or_(Rsvp.confirmed_at.is_(None), Rsvp.confirmed_at <= cutoff),
                ),
                and_(
                    Rsvp.status.in_((RsvpStatus.CANCELLED, RsvpStatus.WITHDRAWN)),
                    Rsvp.confirmed_at <= cutoff,
                    Rsvp.cancelled_at > cutoff,
                ),
            )
        )
    if cursor is not None:
        query = query.where(Rsvp.id > cursor)
    if limit is not None:
        query = query.limit(limit + 1)
    return [(rsvp_id, user_id) for rsvp_id, user_id in session.execute(query)]


def purge_receipt_batch(session: Session, cutoff: datetime, limit: int) -> int:
    receipt = RsvpRequestReceipt
    keys = (
        select(receipt.user_id, receipt.operation, receipt.key)
        .where(receipt.created_at < cutoff)
        .order_by(receipt.created_at, receipt.user_id, receipt.operation, receipt.key)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    removed = session.scalars(
        delete(receipt)
        .where(tuple_(receipt.user_id, receipt.operation, receipt.key).in_(keys))
        .returning(receipt.key)
    )
    return len(removed.all())


def claim_receipt(
    session: Session,
    user_id: UUID,
    operation: str,
    key: str,
    target: UUID,
    version: int,
) -> RsvpRequestReceipt:
    receipt = session.scalar(
        insert(RsvpRequestReceipt)
        .values(
            user_id=user_id,
            operation=operation,
            key=key,
            target_id=target,
            target_version=version,
        )
        .on_conflict_do_nothing(index_elements=["user_id", "operation", "key"])
        .returning(RsvpRequestReceipt)
    )
    return (
        receipt
        if receipt is not None
        else session.get_one(RsvpRequestReceipt, (user_id, operation, key))
    )


def schedule_expiry(session: Session, rsvp: Rsvp, deadline: datetime) -> None:
    session.execute(
        text("""
        INSERT INTO scheduled_tasks (id, kind, activity_id, rsvp_id, due_at, idempotency_key)
        VALUES (:id, 'offer_expiry', :activity_id, :rsvp_id, :due_at, :key)
    """),
        {
            "id": uuid4(),
            "activity_id": rsvp.activity_id,
            "rsvp_id": rsvp.id,
            "due_at": deadline,
            "key": f"{rsvp.id}:offer_expiry:{rsvp.version}",
        },
    )


def cancel_expiry(session: Session, rsvp: Rsvp) -> None:
    session.execute(
        text("""
        UPDATE scheduled_tasks SET status = 'cancelled'
        WHERE idempotency_key = :key AND status IN ('pending', 'retry_pending')
    """),
        {"key": f"{rsvp.id}:offer_expiry:{rsvp.version}"},
    )


def selected_reminders(
    session: Session, rsvp_ids: Sequence[UUID]
) -> dict[UUID, list[ReminderOffset]]:
    by_rsvp: dict[UUID, list[ReminderOffset]] = {}
    if rsvp_ids:
        for rsvp_id, offset in session.execute(
            select(RsvpReminder.rsvp_id, RsvpReminder.offset_minutes)
            .where(RsvpReminder.rsvp_id.in_(rsvp_ids))
            .order_by(RsvpReminder.offset_minutes)
        ):
            by_rsvp.setdefault(rsvp_id, []).append(offset)
    return by_rsvp


def replace_reminders(session: Session, rsvp_id: UUID, offsets: Sequence[int]) -> None:
    session.execute(
        delete(RsvpReminder).where(
            RsvpReminder.rsvp_id == rsvp_id, RsvpReminder.offset_minutes.not_in(offsets)
        )
    )
    if offsets:
        session.execute(
            insert(RsvpReminder)
            .values([{"rsvp_id": rsvp_id, "offset_minutes": offset} for offset in offsets])
            .on_conflict_do_nothing()
        )


def has_reminder(session: Session, rsvp_id: UUID, offset_minutes: int) -> bool:
    return session.get(RsvpReminder, (rsvp_id, offset_minutes)) is not None


def _user_jobs(offsets: Sequence[int]) -> list[tuple[str, str, timedelta]]:
    return [
        ("user_reminder", f"user_reminder:{offset}", timedelta(minutes=offset))
        for offset in offsets
    ]


def schedule_reminders(
    session: Session,
    rsvp: Rsvp,
    schedule_version: int,
    now: datetime,
    offsets: Sequence[int] = (),
) -> None:
    _schedule_reminders(
        session,
        rsvp,
        schedule_version,
        now,
        [(kind, kind, offset) for kind, offset in STANDARD_REMINDER_OFFSETS.items()]
        + _user_jobs(offsets),
    )


def reschedule_user_reminders(
    session: Session,
    rsvp: Rsvp,
    schedule_version: int,
    now: datetime,
    offsets: Sequence[int],
) -> None:
    choices = _user_jobs(offsets)
    session.execute(
        text("""
        UPDATE scheduled_tasks SET status = 'cancelled'
        WHERE rsvp_id = :rsvp_id AND kind = 'user_reminder'
            AND status IN ('pending', 'retry_pending') AND NOT (idempotency_key = ANY(:keys))
    """),
        {
            "rsvp_id": rsvp.id,
            "keys": [f"{rsvp.id}:{key}:{schedule_version}" for _, key, _ in choices],
        },
    )
    _schedule_reminders(session, rsvp, schedule_version, now, choices)


def _schedule_reminders(
    session: Session,
    rsvp: Rsvp,
    schedule_version: int,
    now: datetime,
    reminders: Sequence[tuple[str, str, timedelta]],
) -> None:
    """Upsert reminders for a confirmed RSVP (keys: system_design §10.2).

    A key hit revives a cancelled task (same id, counters cleared) and moves a pending or
    retry_pending one; processing, succeeded and failed tasks are left alone, so a reminder
    that was already sent for this schedule is never sent twice.
    """
    starts = rsvp.time_range.lower
    assert starts is not None
    jobs = [
        {
            "id": uuid4(),
            "kind": kind,
            "activity_id": rsvp.activity_id,
            "rsvp_id": rsvp.id,
            "rsvp_version": rsvp.version,
            "due_at": starts - offset,
            "key": f"{rsvp.id}:{key}:{schedule_version}",
        }
        for kind, key, offset in reminders
        if starts - offset >= now
    ]
    if jobs:
        session.execute(
            text("""
            INSERT INTO scheduled_tasks
                (id, kind, activity_id, rsvp_id, rsvp_version, due_at, idempotency_key)
            VALUES (:id, :kind, :activity_id, :rsvp_id, :rsvp_version, :due_at, :key)
            ON CONFLICT (idempotency_key) DO UPDATE SET
                status = CASE WHEN scheduled_tasks.status = 'cancelled'
                    THEN 'pending' ELSE scheduled_tasks.status END,
                attempts = CASE WHEN scheduled_tasks.status = 'cancelled'
                    THEN 0 ELSE scheduled_tasks.attempts END,
                last_error = CASE WHEN scheduled_tasks.status = 'cancelled'
                    THEN NULL ELSE scheduled_tasks.last_error END,
                locked_until = CASE WHEN scheduled_tasks.status = 'cancelled'
                    THEN NULL ELSE scheduled_tasks.locked_until END,
                next_attempt_at = CASE WHEN scheduled_tasks.status = 'cancelled'
                    THEN NULL ELSE scheduled_tasks.next_attempt_at END,
                processed_at = CASE WHEN scheduled_tasks.status = 'cancelled'
                    THEN NULL ELSE scheduled_tasks.processed_at END,
                due_at = EXCLUDED.due_at,
                rsvp_version = EXCLUDED.rsvp_version
            WHERE scheduled_tasks.status IN ('cancelled', 'pending', 'retry_pending')
        """),
            jobs,
        )


def cancel_reminders(session: Session, rsvp: Rsvp) -> None:
    session.execute(
        text("""
        UPDATE scheduled_tasks SET status = 'cancelled'
        WHERE rsvp_id = :rsvp_id AND kind = ANY(:kinds)
            AND status IN ('pending', 'retry_pending')
    """),
        {"rsvp_id": rsvp.id, "kinds": [*STANDARD_REMINDER_OFFSETS, "user_reminder"]},
    )


def enqueue_update(
    session: Session,
    rsvp: Rsvp,
    correlation_id: str,
    reason: str,
    *,
    schedule_version: int | None = None,
) -> None:
    key = f"{rsvp.id}:rsvp.updated:{rsvp.version}"
    if reason == "venue_changed":
        # A venue change keeps the RSVP version, so the schedule version keeps the events apart.
        assert schedule_version is not None
        key += f":venue_changed:{schedule_version}"
    session.execute(
        text("""
        INSERT INTO outbox_events
            (id, event_type, event_version, aggregate_type, aggregate_id, payload, correlation_id,
             idempotency_key)
        VALUES (:id, 'rsvp.updated', 1, 'rsvp', :rsvp_id,
            jsonb_build_object('activity_id', CAST(:activity_id AS uuid),
                'rsvp_id', CAST(:rsvp_id AS uuid), 'user_id', CAST(:user_id AS uuid),
                'status', CAST(:status AS text), 'version', CAST(:version AS integer),
                'reason', CAST(:reason AS text)),
            :correlation_id, :key)
    """),
        {
            "id": uuid4(),
            "activity_id": rsvp.activity_id,
            "rsvp_id": rsvp.id,
            "user_id": rsvp.user_id,
            "status": rsvp.status,
            "version": rsvp.version,
            "reason": reason,
            "correlation_id": correlation_id,
            "key": key,
        },
    )


def clear_join_attribution(session: Session, user_id: UUID) -> None:
    """Remove join sources and impression links from the user's RSVP history (O1)."""
    session.execute(
        update(RsvpStatusHistory)
        .where(
            RsvpStatusHistory.rsvp_id.in_(select(Rsvp.id).where(Rsvp.user_id == user_id)),
            or_(
                RsvpStatusHistory.source.is_not(None),
                RsvpStatusHistory.impression_id.is_not(None),
            ),
        )
        .values(source=None, impression_id=None)
        .execution_options(synchronize_session=False)
    )


def waitlist_positions(session: Session, rsvp_ids: Sequence[UUID]) -> dict[UUID, int]:
    """Each waitlisted RSVP's place in its queue, 1 first, in offer order (queued_at, id).

    Computed when read, so it moves up as soon as someone ahead leaves or is offered a place.
    """
    if not rsvp_ids:
        return {}
    ahead = aliased(Rsvp)
    rows = session.execute(
        select(Rsvp.id, func.count(ahead.id) + 1)
        .select_from(Rsvp)
        .outerjoin(
            ahead,
            and_(
                ahead.activity_id == Rsvp.activity_id,
                ahead.status == RsvpStatus.WAITLISTED,
                tuple_(ahead.queued_at, ahead.id) < tuple_(Rsvp.queued_at, Rsvp.id),
            ),
        )
        .where(Rsvp.id.in_(rsvp_ids), Rsvp.status == RsvpStatus.WAITLISTED)
        .group_by(Rsvp.id)
    )
    return {rsvp_id: int(position) for rsvp_id, position in rows.tuples()}


def given_levels(session: Session, user_id: UUID) -> list[tuple[UUID, str]]:
    """The user's given levels as (activity id, level), newest first."""
    rows = session.execute(
        select(Rsvp.activity_id, Rsvp.level)
        .where(Rsvp.user_id == user_id, Rsvp.level.is_not(None), Rsvp.level_at.is_not(None))
        .order_by(Rsvp.level_at.desc(), Rsvp.id.desc())
    )
    return [(activity_id, level) for activity_id, level in rows.tuples() if level is not None]


def active_rsvps_of(session: Session, user_id: UUID, activity_ids: Sequence[UUID]) -> list[Rsvp]:
    """The user's waitlisted, offered and confirmed RSVPs among these activities."""
    if not activity_ids:
        return []
    return list(
        session.scalars(
            select(Rsvp).where(
                Rsvp.user_id == user_id,
                Rsvp.activity_id.in_(activity_ids),
                Rsvp.status.in_(ACTIVE),
            )
        )
    )
