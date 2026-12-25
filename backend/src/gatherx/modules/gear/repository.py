from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from sqlalchemy import Select, delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.gear.models import GearCheck, GearClaim, GearItem


def items(session: Session, activity_id: UUID) -> Sequence[GearItem]:
    return session.scalars(
        select(GearItem)
        .where(GearItem.activity_id == activity_id)
        .order_by(GearItem.position, GearItem.id)
    ).all()


def item(session: Session, activity_id: UUID, item_id: UUID) -> GearItem | None:
    return session.scalar(
        select(GearItem).where(GearItem.activity_id == activity_id, GearItem.id == item_id)
    )


def checks(session: Session, ids: list[UUID], user_id: UUID) -> dict[UUID, datetime]:
    rows = session.execute(
        select(GearCheck.item_id, GearCheck.checked_at).where(
            GearCheck.item_id.in_(ids), GearCheck.user_id == user_id
        )
    )
    return dict(rows.tuples().all())


def claims(session: Session, ids: list[UUID]) -> Sequence[GearClaim]:
    return session.scalars(select(GearClaim).where(GearClaim.item_id.in_(ids))).all()


def put_check(session: Session, item_id: UUID, user_id: UUID, now: datetime) -> None:
    session.execute(
        insert(GearCheck)
        .values(item_id=item_id, user_id=user_id, checked_at=now)
        .on_conflict_do_update(
            index_elements=[GearCheck.item_id, GearCheck.user_id], set_={"checked_at": now}
        )
    )


def put_claim(session: Session, item: GearItem, user_id: UUID, now: datetime) -> bool:
    return (
        session.scalar(
            insert(GearClaim)
            .values(
                item_id=item.id,
                user_id=user_id,
                claimed_at=now,
                seen_label_version=item.label_version,
            )
            .on_conflict_do_nothing(index_elements=[GearClaim.item_id])
            .returning(GearClaim.item_id)
        )
        is not None
    )


def clear_user(session: Session, activity_id: UUID, user_id: UUID, since: datetime | None) -> None:
    ids = select(GearItem.id).where(GearItem.activity_id == activity_id)
    ticks = delete(GearCheck).where(GearCheck.user_id == user_id, GearCheck.item_id.in_(ids))
    held = delete(GearClaim).where(GearClaim.user_id == user_id, GearClaim.item_id.in_(ids))
    if since is not None:
        ticks = ticks.where(GearCheck.checked_at < since)
        held = held.where(GearClaim.claimed_at < since)
    session.execute(ticks)
    session.execute(held)


def delete_user(session: Session, user_id: UUID) -> None:
    session.execute(delete(GearCheck).where(GearCheck.user_id == user_id))
    session.execute(delete(GearClaim).where(GearClaim.user_id == user_id))


def purge(session: Session, activity_ids: Select[tuple[UUID]]) -> int:
    deleted = session.scalars(
        delete(GearItem).where(GearItem.activity_id.in_(activity_ids)).returning(GearItem.id)
    )
    return len(deleted.all())
