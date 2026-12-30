"""Deleting an account (ADR 0028).

The request turns the account row into a tombstone and records the cleanup in the same
transaction (INV-06). The worker then runs the steps below. Every step commits on its own and
finds nothing the second time, so the cleanup can stop anywhere and run again.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import structlog
from pydantic import SecretStr
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.core.security import InvalidCredentials
from gatherx.core.transactions import retry_on_deadlock
from gatherx.integrations.task_queue import kick_activity_events
from gatherx.modules.account.exceptions import HostingNotEnded
from gatherx.modules.account.schemas import OpenActivity
from gatherx.modules.activities import service as activities
from gatherx.modules.auth import service as auth
from gatherx.modules.auth.exceptions import WrongPassword
from gatherx.modules.chat import service as chat
from gatherx.modules.gear import service as gear
from gatherx.modules.grouping import service as grouping
from gatherx.modules.media import service as media
from gatherx.modules.notifications import service as notifications
from gatherx.modules.recommend import service as recommend
from gatherx.modules.rsvp import service as rsvp
from gatherx.modules.share import service as share
from gatherx.modules.users import service as users
from gatherx.outbox.service import enqueue

DELETED_EVENT = "account.deleted"
# A request that was let in just before the deletion can still write something. The cleanup is
# finished only by a run that started this long after it.
SETTLED = timedelta(minutes=10)
_RESUME_BATCH = 100
_logger = structlog.get_logger(__name__)


def delete_account(
    session: Session, redis: Redis, user_id: UUID, password: SecretStr, request_id: str
) -> None:
    auth.limit_attempt(redis, "current_password", str(user_id))
    password_hash = auth.verified_password_hash(session, user_id, password)
    auth.clear_attempts(redis, "current_password", str(user_id))
    families = _bury(session, user_id, password_hash, request_id)
    auth.signal_revoked(families, request_id)
    kick_activity_events(request_id)


@retry_on_deadlock
def _bury(session: Session, user_id: UUID, password_hash: str, request_id: str) -> set[UUID]:
    """The deletion itself. It locks the account and no activity (L1).

    Publishing holds the account too, so an activity is either committed and seen here, or
    refused because the account is gone.
    """
    with session.begin():
        if not users.lock_account(session, user_id):
            raise InvalidCredentials
        if not users.allows_session_issue(session, user_id, password_hash):
            raise WrongPassword  # The password changed since it was checked.
        now = datetime.now(UTC)
        hosting = activities.open_hosting(session, user_id, now)
        if hosting:
            raise HostingNotEnded([OpenActivity.model_validate(row) for row in hosting])
        families = auth.revoke_all_sessions(session, user_id, now)
        users.erase_account(session, user_id, now)
        _enqueue_cleanup(session, user_id, request_id, f"{DELETED_EVENT}:{user_id}")
        return families


def _enqueue_cleanup(session: Session, user_id: UUID, request_id: str, key: str) -> None:
    enqueue(
        session,
        event_type=DELETED_EVENT,
        aggregate_type="user",
        aggregate_id=user_id,
        payload={"user_id": str(user_id)},
        request_id=request_id,
        key=key,
    )


def resume(session: Session, now: datetime) -> int:
    """Queue every cleanup that is not finished, at most once in ten minutes for each account.

    This gives the run that finishes a cleanup, and continues one whose attempts ran out."""
    slot = int(now.timestamp() // SETTLED.total_seconds())
    with session.begin():
        user_ids = users.unfinished_deletions(session, now - SETTLED, _RESUME_BATCH)
        for user_id in user_ids:
            _enqueue_cleanup(session, user_id, uuid4().hex, f"{DELETED_EVENT}:{user_id}:{slot}")
    return len(user_ids)


def clean_up(user_id: UUID, request_id: str) -> None:
    """Remove what is left of a deleted account; an unfinished run raises and is tried again."""
    started = datetime.now(UTC)
    with Session(get_engine()) as session:
        with session.begin():
            deleted_at = users.deletion_to_finish(session, user_id)
        if deleted_at is None:
            return
        failure: Exception | None = None
        for step in _STEPS:
            try:
                step(session, user_id, request_id)
            except Exception as error:  # One broken step must not hold the others back.
                session.rollback()
                _logger.warning(
                    "account_cleanup_step_failed",
                    request_id=request_id,
                    step=step.__name__,
                    error_type=type(error).__name__,
                )
                failure = failure or error
        if failure is not None:
            raise failure
        if started >= deleted_at + SETTLED:
            with session.begin():
                users.finish_deletion(session, user_id, datetime.now(UTC))


def _leave_activities(session: Session, user_id: UUID, request_id: str) -> None:
    rsvp.leave_upcoming(session, user_id, request_id)


def _drop_votes(session: Session, user_id: UUID, request_id: str) -> None:
    chat.forget_votes(session, user_id, request_id)


def _forget_research(session: Session, user_id: UUID, _request_id: str) -> None:
    with session.begin():
        users.withdraw_consents(session, user_id)
        forget_research(session, user_id)


def _forget_personal_rows(session: Session, user_id: UUID, _request_id: str) -> None:
    with session.begin():
        # Before the devices: a push notification names the device it was made for.
        notifications.forget_user(session, user_id)
        users.forget_devices(session, user_id, notifications.push_devices())
        gear.forget_user(session, user_id)
        grouping.forget_ratings(session, user_id)
        chat.forget_state(session, user_id)
        rsvp.forget_requests(session, user_id)
        activities.forget_invite_uses(session, user_id)
        auth.forget_tokens(session, user_id)


def _forget_shares(session: Session, user_id: UUID, _request_id: str) -> None:
    with session.begin():
        share.forget_ref(session, user_id)


def _forget_hosting(session: Session, user_id: UUID, _request_id: str) -> None:
    activities.forget_hosting(session, user_id)


def _retire_venues(session: Session, user_id: UUID, _request_id: str) -> None:
    activities.retire_venues(session, user_id, datetime.now(UTC))


def _delete_files(session: Session, user_id: UUID, _request_id: str) -> None:
    media.forget_files(session, user_id)


_STEPS = (
    _leave_activities,
    _drop_votes,
    _forget_research,
    _forget_personal_rows,
    _forget_shares,
    _forget_hosting,
    _retire_venues,
    _delete_files,
)


def forget_research(session: Session, user_id: UUID) -> None:
    """Delete recommendation data (ADR 0014), join attribution (T-W3.02) and snapshots.

    Runs in the transaction that withdraws research consent, for a deletion or on its own."""
    rsvp.forget_join_sources(session, user_id)
    recommend.forget_user(session, user_id)
    notifications.forget_snapshots(session, user_id)
