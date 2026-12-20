from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.modules.badges import catalogue, repository
from gatherx.modules.badges.schemas import AttendanceVerified, BadgeAwarded, EarnedBadge
from gatherx.outbox.repository import enqueue


def apply_verified(
    session: Session, event: AttendanceVerified, *, notify: bool, request_id: str
) -> int:
    """Reconcile the activity's ledger with the verified list and award the badges reached.

    Runs in the caller's transaction and is safe to repeat: the ledger is set to the list, a badge
    is inserted once whatever the number of events, and a badge is never taken back. `notify`
    queues one `badge.awarded` per badge really inserted; the backfill passes False (no notice
    for a badge earned before badges existed). Returns the number of badges awarded.
    """
    repository.lock_activity(session, event.activity_id)
    ledger = repository.ledger_of(session, event.activity_id)
    if ledger and max(row.revision for row in ledger.values()) > event.revision:
        return 0  # a newer verification was already applied; this one arrived late
    attended = {item.rsvp_id: item.user_id for item in event.attended}
    gone = [rsvp_id for rsvp_id in ledger if rsvp_id not in attended]
    if gone:
        repository.drop_from_ledger(session, gone)
    if attended:
        repository.add_to_ledger(
            session,
            [
                {
                    "rsvp_id": rsvp_id,
                    "user_id": user_id,
                    "activity_id": event.activity_id,
                    "category_id": event.category_id,
                    "verified_at": event.verified_at,
                    "revision": event.revision,
                }
                for rsvp_id, user_id in attended.items()
            ],
        )
    users = sorted(set(attended.values()))
    if not users:
        return 0
    total, in_category = repository.counts(session, users, event.category_id)
    candidates: list[tuple[UUID, str, UUID | None]] = []
    for user_id in users:
        candidates += [(user_id, code, None) for code in catalogue.total_codes(total[user_id])]
        candidates += [
            (user_id, code, event.category_id)
            for code in catalogue.category_codes(in_category.get(user_id, 0))
        ]
    awarded = repository.award(
        session,
        candidates,
        version=catalogue.CATALOGUE_VERSION,
        activity_id=event.activity_id,
        at=event.verified_at,
    )
    if notify:
        booking = {user_id: rsvp_id for rsvp_id, user_id in attended.items()}
        for badge_id, user_id, _code, _category in awarded:
            enqueue(
                session,
                event_type="badge.awarded",
                aggregate_type="user",
                aggregate_id=user_id,
                payload=BadgeAwarded(
                    user_id=user_id,
                    badge_id=badge_id,
                    activity_id=event.activity_id,
                    rsvp_id=booking[user_id],
                ).model_dump(mode="json"),
                request_id=request_id,
                key=f"badge-awarded:{badge_id}",
            )
    return len(awarded)


def earned(session: Session, badge_ids: list[UUID]) -> dict[UUID, EarnedBadge]:
    """The code and category of each badge given, in one query (for a notice)."""
    if not badge_ids:
        return {}
    return {
        badge_id: EarnedBadge.model_validate(row)
        for badge_id, row in repository.badge_by_id(session, badge_ids).items()
    }


def earned_for_user(session: Session, user_id: UUID) -> list[EarnedBadge]:
    return [EarnedBadge.model_validate(row) for row in repository.badges_for_user(session, user_id)]
