from datetime import date
from uuid import UUID

from sqlalchemy import Uuid, delete, literal, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.share.models import ShareClick


def increment_activity_click(
    session: Session, target_id: UUID, ref_user_id: UUID, day: date
) -> None:
    session.execute(
        insert(ShareClick)
        .values(
            link_type="activity", target_id=target_id, ref_user_id=ref_user_id, day=day, count=1
        )
        .on_conflict_do_update(
            index_elements=(
                ShareClick.link_type,
                ShareClick.target_id,
                ShareClick.ref_user_id,
                ShareClick.day,
            ),
            set_={"count": ShareClick.count + 1},
        )
    )


def move_clicks(session: Session, ref_user_id: UUID, to: UUID) -> None:
    """Add this person's counts to `to`, for the same link and day, and delete the person's rows.

    One statement: a row is added exactly when it is deleted, with the count it has then. So a
    click at the same moment is not lost and a second run adds nothing."""
    moved = (
        delete(ShareClick)
        .where(ShareClick.ref_user_id == ref_user_id)
        .returning(ShareClick.link_type, ShareClick.target_id, ShareClick.day, ShareClick.count)
        .cte("moved")
    )
    links = (moved.c.link_type, moved.c.target_id, moved.c.day)
    added = insert(ShareClick).from_select(
        ["link_type", "target_id", "day", "ref_user_id", "count"],
        # In key order, so two cleanups of the same links do not deadlock.
        select(*links, literal(to, Uuid), moved.c["count"]).order_by(*links),
    )
    session.execute(
        added.on_conflict_do_update(
            index_elements=(
                ShareClick.link_type,
                ShareClick.target_id,
                ShareClick.ref_user_id,
                ShareClick.day,
            ),
            set_={"count": ShareClick.count + added.excluded["count"]},
        )
    )
