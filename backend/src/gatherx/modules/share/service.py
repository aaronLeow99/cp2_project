from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.modules.activities.service import public_for_share
from gatherx.modules.rsvp.service import seat_counts
from gatherx.modules.share import repository
from gatherx.modules.share.schemas import SharePreview
from gatherx.modules.users.service import is_active_account

_NO_REF = UUID(int=0)


def preview(session: Session, slug: str) -> SharePreview | None:
    with session.begin():
        activity = public_for_share(session, slug, datetime.now(UTC))
        if activity is None:
            return None
        occupied, _ = seat_counts(session, [activity.id])[activity.id]
        return SharePreview(
            title=activity.title,
            unlisted=activity.unlisted,
            starts_at=activity.starts_at,
            ends_at=activity.ends_at,
            fee_minor_units=activity.fee_minor_units,
            currency=activity.currency,
            occupied=occupied,
            max_players=activity.max_players,
            category_code=activity.category_code,
            category_name=activity.category_name,
            category_icon=activity.category_icon,
            area_name=activity.area_name,
        )


def count_click(session: Session, slug: str, ref: str | None) -> None:
    now = datetime.now(UTC)
    try:
        ref_id = UUID(ref) if ref and len(ref) <= 36 else _NO_REF
    except ValueError:
        ref_id = _NO_REF
    with session.begin():
        activity = public_for_share(session, slug, now)
        if activity is None:
            return
        if ref_id != _NO_REF and not is_active_account(session, ref_id):
            ref_id = _NO_REF
        repository.increment_activity_click(session, activity.id, ref_id, now.date())


def forget_ref(session: Session, user_id: UUID) -> None:
    """Keep the clicks on the links a deleted account shared, without its id (ADR 0028)."""
    repository.move_clicks(session, user_id, _NO_REF)
