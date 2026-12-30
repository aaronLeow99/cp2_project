"""Group polls: storage, results and the lost-seat rule (ADR 0011, T-W4.05).

The caller (`chat.service`) owns the transaction and the activity-row lock. Everything here runs
inside that transaction, so a vote and the counts it changes are read and written together.

A vote counts while its voter holds a live seat that began no later than the vote, or is the host.
For a poll that has not ended this is applied when the poll is read, so an offer that expired is
not counted before the worker has run. When the seat ends the worker deletes the vote
(`drop_votes`). A poll that has ended keeps the votes it has, so its result never changes.
"""

from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, delete, func, or_, select, update
from sqlalchemy.orm import Session

from gatherx.modules.activities import service as activities
from gatherx.modules.chat.models import ChatMessage, ChatPoll, ChatPollOption, ChatPollVote
from gatherx.modules.chat.schemas import Poll, PollOption
from gatherx.modules.rsvp import service as rsvp
from gatherx.outbox.service import enqueue

OPEN_LIMIT = 5
MIN_DEADLINE = timedelta(minutes=5)


@dataclass(frozen=True)
class Standing:
    """Whose votes count in a poll that has not ended."""

    host_id: UUID
    seats: dict[UUID, datetime]

    def counts(self, user_id: UUID, voted_at: datetime) -> bool:
        if user_id == self.host_id:
            return True
        since = self.seats.get(user_id)
        return since is not None and voted_at >= since


def standing(session: Session, activity_id: UUID, host_id: UUID, now: datetime) -> Standing:
    return Standing(host_id, rsvp.gear_seats(session, activity_id, now))


def host_standing(session: Session, activity_id: UUID, now: datetime) -> Standing:
    return standing(
        session, activity_id, activities.organiser_ids(session, {activity_id})[activity_id], now
    )


def _running(now: datetime) -> ColumnElement[bool]:
    return or_(ChatPoll.closes_at.is_(None), ChatPoll.closes_at > now)


def ended(poll: ChatPoll, now: datetime, *, read_only: bool) -> bool:
    return read_only or (poll.closes_at is not None and poll.closes_at <= now)


def open_count(session: Session, activity_id: UUID, now: datetime) -> int:
    return (
        session.scalar(
            select(func.count())
            .select_from(ChatPoll)
            .where(ChatPoll.activity_id == activity_id, _running(now))
        )
        or 0
    )


def insert(
    session: Session,
    activity_id: UUID,
    message_id: UUID,
    labels: list[str],
    closes_at: datetime | None,
) -> None:
    session.add(ChatPoll(message_id=message_id, activity_id=activity_id, closes_at=closes_at))
    session.flush()
    session.add_all(
        ChatPollOption(id=uuid4(), message_id=message_id, position=position, label=label)
        for position, label in enumerate(labels)
    )
    session.flush()


def find(session: Session, activity_id: UUID, message_id: UUID) -> ChatPoll | None:
    return session.scalar(
        select(ChatPoll)
        .join(ChatMessage, ChatMessage.id == ChatPoll.message_id)
        .where(
            ChatPoll.activity_id == activity_id,
            ChatPoll.message_id == message_id,
            ChatMessage.deleted_at.is_(None),
        )
    )


def load(session: Session, message_ids: list[UUID]) -> list[ChatPoll]:
    return list(session.scalars(select(ChatPoll).where(ChatPoll.message_id.in_(message_ids))))


def options_of(session: Session, message_ids: list[UUID]) -> dict[UUID, list[ChatPollOption]]:
    found: dict[UUID, list[ChatPollOption]] = defaultdict(list)
    rows = session.scalars(
        select(ChatPollOption)
        .where(ChatPollOption.message_id.in_(message_ids))
        .order_by(ChatPollOption.message_id, ChatPollOption.position)
    )
    for option in rows:
        found[option.message_id].append(option)
    return found


def same_poll(
    session: Session,
    message: ChatMessage,
    question: str,
    labels: list[str],
    closes_at: datetime | None,
) -> bool:
    """True when `message` is exactly the poll a retry describes."""
    poll = session.get(ChatPoll, message.id)
    if poll is None or message.kind != "poll" or message.body != question:
        return False
    stored = options_of(session, [message.id]).get(message.id, [])
    return poll.closes_at == closes_at and [option.label for option in stored] == labels


def _tallies(
    session: Session, polls: list[ChatPoll], viewer: UUID, group: Standing | None
) -> dict[UUID, tuple[Counter[UUID], UUID | None]]:
    """Per poll: votes per option and the viewer's option. `group` is None once a poll has ended."""
    tallies: dict[UUID, tuple[Counter[UUID], UUID | None]] = {
        poll.message_id: (Counter(), None) for poll in polls
    }
    ids = list(tallies)
    if group is None:
        rows = session.execute(
            select(ChatPollVote.message_id, ChatPollVote.option_id, func.count())
            .where(ChatPollVote.message_id.in_(ids))
            .group_by(ChatPollVote.message_id, ChatPollVote.option_id)
        )
        for message_id, option_id, total in rows:
            tallies[message_id][0][option_id] = total
        mine = session.execute(
            select(ChatPollVote.message_id, ChatPollVote.option_id).where(
                ChatPollVote.message_id.in_(ids), ChatPollVote.user_id == viewer
            )
        )
        for message_id, option_id in mine:
            tallies[message_id] = (tallies[message_id][0], option_id)
        return tallies
    votes = session.execute(
        select(
            ChatPollVote.message_id,
            ChatPollVote.user_id,
            ChatPollVote.option_id,
            ChatPollVote.updated_at,
        ).where(ChatPollVote.message_id.in_(ids))
    )
    for message_id, user_id, option_id, updated_at in votes:
        if not group.counts(user_id, updated_at):
            continue
        counter, mine_id = tallies[message_id]
        counter[option_id] += 1
        tallies[message_id] = (counter, option_id if user_id == viewer else mine_id)
    return tallies


def build(
    session: Session,
    polls: list[ChatPoll],
    viewer: UUID,
    now: datetime,
    *,
    read_only: bool,
    group: Callable[[], Standing],
) -> dict[UUID, Poll]:
    """Result of each poll for one viewer, in a fixed number of queries."""
    if not polls:
        return {}
    options = options_of(session, [poll.message_id for poll in polls])
    done = [poll for poll in polls if ended(poll, now, read_only=read_only)]
    running = [poll for poll in polls if poll not in done]
    tallies = _tallies(session, done, viewer, None) if done else {}
    if running:
        tallies |= _tallies(session, running, viewer, group())
    result: dict[UUID, Poll] = {}
    for poll in polls:
        counter, mine = tallies[poll.message_id]
        result[poll.message_id] = Poll(
            options=[
                PollOption(id=option.id, label=option.label, votes=counter[option.id])
                for option in options[poll.message_id]
            ],
            voters=sum(counter.values()),
            closes_at=poll.closes_at,
            closed=poll in done,
            my_option_id=mine,
            revision=poll.revision,
        )
    return result


def cast(
    session: Session, poll: ChatPoll, user_id: UUID, option_id: UUID, now: datetime, group: Standing
) -> bool:
    """Create or change the vote. False when the counts did not change."""
    vote = session.get(ChatPollVote, (poll.message_id, user_id))
    if vote is None:
        session.add(
            ChatPollVote(
                message_id=poll.message_id,
                user_id=user_id,
                option_id=option_id,
                voted_at=now,
                updated_at=now,
            )
        )
        session.flush()
        return True
    counted = group.counts(user_id, vote.updated_at)
    if counted and vote.option_id == option_id:
        return False
    if not counted:
        # A vote left over from an earlier seat: this is a new vote.
        vote.voted_at = now
    vote.option_id = option_id
    vote.updated_at = now
    session.flush()
    return True


def withdraw(session: Session, poll: ChatPoll, user_id: UUID, group: Standing) -> bool:
    """Delete the vote. False when the counts did not change."""
    vote = session.get(ChatPollVote, (poll.message_id, user_id))
    if vote is None:
        return False
    counted = group.counts(user_id, vote.updated_at)
    session.delete(vote)
    session.flush()
    return counted


def drop_votes(
    session: Session, activity_id: UUID, user_id: UUID, since: datetime | None, now: datetime
) -> list[UUID]:
    """Delete a member's votes from polls that have not ended; `since` is their current seat.

    A vote made in the current seat stays, so a delayed run after a rejoin deletes nothing new.
    Returns the polls that lost a vote.
    """
    running = select(ChatPoll.message_id).where(ChatPoll.activity_id == activity_id, _running(now))
    stmt = delete(ChatPollVote).where(
        ChatPollVote.user_id == user_id, ChatPollVote.message_id.in_(running)
    )
    if since is not None:
        stmt = stmt.where(ChatPollVote.updated_at < since)
    return sorted(session.scalars(stmt.returning(ChatPollVote.message_id)))


def running_votes(session: Session, user_id: UUID, now: datetime) -> list[UUID]:
    """The activities where the user has a vote in a poll whose deadline has not passed."""
    return list(
        session.scalars(
            select(ChatPoll.activity_id)
            .join(ChatPollVote, ChatPollVote.message_id == ChatPoll.message_id)
            .where(ChatPollVote.user_id == user_id, _running(now))
            .distinct()
            .order_by(ChatPoll.activity_id)
        )
    )


def announce(
    session: Session,
    activity_id: UUID,
    message_id: UUID,
    group: Standing,
    request_id: str,
) -> int:
    """Count the change: raise the revision and queue `chat.poll_updated` with counts only."""
    revision = session.scalar(
        update(ChatPoll)
        .where(ChatPoll.message_id == message_id)
        .values(revision=ChatPoll.revision + 1)
        .returning(ChatPoll.revision)
    )
    assert revision is not None
    counter = _tallies(session, [session.get_one(ChatPoll, message_id)], UUID(int=0), group)[
        message_id
    ][0]
    options = options_of(session, [message_id])[message_id]
    enqueue(
        session,
        event_type="chat.poll_updated",
        aggregate_type="chat_message",
        aggregate_id=message_id,
        payload={
            "activity_id": str(activity_id),
            "message_id": str(message_id),
            "revision": revision,
            "voters": sum(counter.values()),
            "options": [{"id": str(option.id), "votes": counter[option.id]} for option in options],
        },
        request_id=request_id,
        key=f"{message_id}:chat.poll_updated:{revision}",
    )
    return revision
