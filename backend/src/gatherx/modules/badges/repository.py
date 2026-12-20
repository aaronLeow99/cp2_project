import hashlib
from collections.abc import Sequence
from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, delete, func, literal, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.badges.models import BadgeAttendance, UserBadge


def lock_activity(session: Session, activity_id: UUID) -> None:
    """Serialise the events of one activity until the transaction ends."""
    digest = hashlib.sha256(b"gatherx:badges:" + activity_id.bytes).digest()
    key = int.from_bytes(digest[:8], "big", signed=True)
    session.execute(select(func.pg_advisory_xact_lock(literal(key, BigInteger))))


def ledger_of(session: Session, activity_id: UUID) -> dict[UUID, BadgeAttendance]:
    rows = session.scalars(
        select(BadgeAttendance).where(BadgeAttendance.activity_id == activity_id)
    )
    return {row.rsvp_id: row for row in rows}


def drop_from_ledger(session: Session, rsvp_ids: Sequence[UUID]) -> None:
    session.execute(delete(BadgeAttendance).where(BadgeAttendance.rsvp_id.in_(rsvp_ids)))


def add_to_ledger(session: Session, rows: Sequence[dict[str, object]]) -> None:
    """Insert, or move an existing row to the newer revision."""
    statement = insert(BadgeAttendance).values(list(rows))
    session.execute(
        statement.on_conflict_do_update(
            index_elements=[BadgeAttendance.rsvp_id],
            set_={"revision": statement.excluded.revision},
        )
    )


def counts(
    session: Session, user_ids: Sequence[UUID], category_id: UUID
) -> tuple[dict[UUID, int], dict[UUID, int]]:
    """Per user: verified attendances in all, and in one category."""
    total = {
        row.user_id: row.n
        for row in session.execute(
            select(BadgeAttendance.user_id, func.count().label("n"))
            .where(BadgeAttendance.user_id.in_(user_ids))
            .group_by(BadgeAttendance.user_id)
        )
    }
    in_category = {
        row.user_id: row.n
        for row in session.execute(
            select(BadgeAttendance.user_id, func.count().label("n"))
            .where(
                BadgeAttendance.user_id.in_(user_ids), BadgeAttendance.category_id == category_id
            )
            .group_by(BadgeAttendance.user_id)
        )
    }
    return total, in_category


def award(
    session: Session,
    candidates: Sequence[tuple[UUID, str, UUID | None]],
    *,
    version: str,
    activity_id: UUID,
    at: datetime,
) -> list[tuple[UUID, UUID, str, UUID | None]]:
    """Insert the badges not yet held; returns (badge id, user, code, category) of the new ones."""
    if not candidates:
        return []
    rows = [
        {
            "id": uuid4(),
            "user_id": user_id,
            "badge_code": code,
            "category_id": category_id,
            "catalog_version": version,
            "source_activity_id": activity_id,
            "awarded_at": at,
        }
        for user_id, code, category_id in candidates
    ]
    inserted = session.execute(
        insert(UserBadge)
        .values(rows)
        .on_conflict_do_nothing()
        .returning(UserBadge.id, UserBadge.user_id, UserBadge.badge_code, UserBadge.category_id)
    )
    return [(row.id, row.user_id, row.badge_code, row.category_id) for row in inserted]


def badge_by_id(session: Session, ids: Sequence[UUID]) -> dict[UUID, UserBadge]:
    return {row.id: row for row in session.scalars(select(UserBadge).where(UserBadge.id.in_(ids)))}


def badges_for_user(session: Session, user_id: UUID) -> Sequence[UserBadge]:
    return session.scalars(
        select(UserBadge)
        .where(UserBadge.user_id == user_id)
        .order_by(UserBadge.awarded_at, UserBadge.id)
    ).all()
