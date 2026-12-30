"""The warning to a host that too few people may come (T-W8.02, ADR 0029).

It is computed when the host opens the page. Nothing is stored or logged.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.ml.stats.shortfall import may_fall_short
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import ActivityNotFound
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.checkin import service as checkin
from gatherx.modules.prediction.schemas import ActivityRisk
from gatherx.modules.rsvp import service as rsvps
from gatherx.modules.users import service as users

# When the warning can show, before the start.
WARNING_WINDOW = timedelta(hours=24)
# The records and the average use the confirmed outcomes of this period.
HISTORY = timedelta(days=365)
# The average counts from this many outcomes of this many people.
MIN_OUTCOMES = 30
MIN_PEOPLE = 10
# With fewer participants besides the host, a warning would point to one person (INV-13).
MIN_PARTICIPANTS = 5


def activity_risk(session: Session, activity_id: UUID, user_id: UUID) -> ActivityRisk:
    with session.begin():
        # The creator only, whoever else may see the roster later (D-12).
        if not activities.is_activity_owner(session, activity_id, user_id):
            raise ActivityNotFound
        short = _may_fall_short(session, activity_id, datetime.now(UTC))
    return ActivityRisk(warning="may_fall_short" if short else None)


def _may_fall_short(session: Session, activity_id: UUID, now: datetime) -> bool:
    activity = activities.read_for_rsvp(session, activity_id)
    if (
        activity.status != ActivityStatus.PUBLISHED
        or not activity.starts_at - WARNING_WINDOW <= now < activity.starts_at
    ):
        return False
    participants, host_plays = rsvps.confirmed_people(session, activity_id)
    # The host's own seat counts as certain.
    needed = activity.min_players - host_plays
    # With too few bookings the page already says how many people are missing.
    if len(participants) < max(MIN_PARTICIPANTS, needed):
        return False
    records = checkin.confirmed_outcomes(
        session,
        rsvps.finished_bookings(users.active_account_ids(), since=now - HISTORY, until=now),
    )
    attended = sum(record[0] for record in records.values())
    no_shows = sum(record[1] for record in records.values())
    outcomes = attended + no_shows
    if outcomes < MIN_OUTCOMES or len(records) < MIN_PEOPLE or not attended or not no_shows:
        return False
    return may_fall_short(
        [records.get(user_id, (0, 0)) for user_id in participants], needed, no_shows / outcomes
    )
