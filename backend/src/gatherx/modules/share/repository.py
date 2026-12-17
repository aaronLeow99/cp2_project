from datetime import date
from uuid import UUID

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
