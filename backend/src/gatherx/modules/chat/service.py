from datetime import UTC, datetime, timedelta
from uuid import NAMESPACE_URL, UUID, uuid5, uuid7

from redis import Redis
from sqlalchemy import Row, Select
from sqlalchemy.orm import Session

from gatherx.integrations.task_queue import kick_activity_events
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import ActivityNotFound, ActivityPermissionDenied
from gatherx.modules.chat import limits, polls, repository
from gatherx.modules.chat.exceptions import (
    ChatNotAllowed,
    ChatReadOnly,
    InvalidChat,
    InvalidPollDeadline,
    PollClosed,
    PollLimitReached,
)
from gatherx.modules.chat.models import ChatMessage
from gatherx.modules.chat.schemas import (
    ChatPage,
    CreatePoll,
    Message,
    MessagePage,
    Poll,
    SendMessage,
)
from gatherx.modules.rsvp import service as rsvp
from gatherx.modules.users import service as users
from gatherx.outbox.service import enqueue

_RETENTION = timedelta(days=30)
_WRITE_GRACE = timedelta(days=7)
# The notices other modules ask for through the outbox. `cancelled` is recorded by the
# cancellation transaction itself. There is no join or leave notice (owner, T-W4.03).
NOTICE_CODES = frozenset(
    {"time_changed", "venue_changed", "level_changed", "gear_renamed", "teams_confirmed"}
)
_MEMBER_KINDS = ("text", "poll")


def _now() -> datetime:
    return datetime.now(UTC)


def _rooms(user_id: UUID, now: datetime) -> Select[tuple[UUID, str, str, datetime, datetime, str]]:
    return activities.chat_activities(user_id, rsvp.chat_access(user_id, now), now - _RETENTION)


def _enter(
    session: Session, activity_id: UUID, user_id: UUID, *, write: bool
) -> tuple[datetime, Row[tuple[UUID, str, str, datetime, datetime, str]]]:
    anchor = activities.chat_anchor(session, activity_id, write=write)
    now = _now()
    if anchor is None or anchor <= now - _RETENTION:
        raise ActivityNotFound
    rooms = _rooms(user_id, now)
    room = session.execute(rooms.where(repository.room_scope(rooms, activity_id))).one_or_none()
    if room is None:
        try:
            activities.require_roster_access(
                session,
                activity_id,
                user_id,
                rsvp.limited_activities(user_id),
                rsvp.historical_activities(user_id),
            )
        except ActivityPermissionDenied as error:
            raise ChatNotAllowed from error
        raise ChatNotAllowed
    return now, room


def _read_only(room: Row[tuple[UUID, str, str, datetime, datetime, str]], now: datetime) -> bool:
    return bool(room.status == "cancelled" or room.ends_at <= now - _WRITE_GRACE)


def _access(
    session: Session, activity_id: UUID, user_id: UUID, *, write: bool
) -> tuple[datetime, bool]:
    now, room = _enter(session, activity_id, user_id, write=write)
    return now, _read_only(room, now)


def _with_senders(session: Session, messages: list[Message]) -> list[Message]:
    """Name each member's sender and mark the host: two queries for any page size."""
    texts = [message for message in messages if message.kind in _MEMBER_KINDS]
    if not texts:
        return messages
    names = users.get_display_names(session, {m.user_id for m in texts if m.user_id})
    hosts = activities.organiser_ids(session, {m.activity_id for m in texts})
    return [
        message.model_copy(
            update={
                "sender_name": names.get(message.user_id) if message.user_id else None,
                "sender_is_organiser": message.user_id is not None
                and hosts.get(message.activity_id) == message.user_id,
            }
        )
        if message.kind in _MEMBER_KINDS
        else message
        for message in messages
    ]


def _with_polls(
    session: Session,
    messages: list[Message],
    activity_id: UUID,
    viewer: UUID,
    now: datetime,
    read_only: bool,
) -> list[Message]:
    """Attach each poll's result for the viewer: a fixed number of queries for any page size."""
    ids = [message.id for message in messages if message.kind == "poll"]
    if not ids:
        return messages
    views = polls.build(
        session,
        polls.load(session, ids),
        viewer,
        now,
        read_only=read_only,
        group=lambda: polls.host_standing(session, activity_id, now),
    )
    return [message.model_copy(update={"poll": views.get(message.id)}) for message in messages]


def list_chats(session: Session, user_id: UUID, limit: int, cursor: str | None) -> ChatPage:
    now = _now()
    boundary: tuple[datetime, UUID] | None = None
    if cursor is not None:
        try:
            cursor_time, activity_id = cursor.split("/")
            parsed_time = datetime.fromisoformat(cursor_time)
            if parsed_time.tzinfo is None:
                raise ValueError("The cursor requires an aware timestamp")
            boundary = parsed_time, UUID(activity_id)
        except ValueError as error:
            raise InvalidChat from error
    with session.begin():
        items = repository.summaries(
            session, _rooms(user_id, now), user_id, now - _WRITE_GRACE, limit + 1, boundary
        )
        previews = _with_senders(
            session, [item.last_message for item in items if item.last_message]
        )
        by_id = {message.id: message for message in previews}
        items = [
            item.model_copy(update={"last_message": by_id[item.last_message.id]})
            if item.last_message
            else item
            for item in items
        ]
    next_cursor = None
    if len(items) > limit:
        last = items[limit - 1]
        timestamp = last.last_message.created_at if last.last_message else last.joined_at
        next_cursor = f"{timestamp.isoformat()}/{last.activity_id}"
    return ChatPage(items=items[:limit], next_cursor=next_cursor)


def history(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    limit: int,
    before: UUID | None,
    after: UUID | None,
) -> MessagePage:
    with session.begin():
        now, read_only = _access(session, activity_id, user_id, write=False)
        if before and after:
            raise InvalidChat
        cursor_id = before or after
        cursor = repository.locate(session, activity_id, cursor_id) if cursor_id else None
        if cursor_id and cursor is None:
            raise InvalidChat
        rows = repository.history(
            session, activity_id, cursor, limit + 1, forward=after is not None
        )
        next_cursor = rows[limit - 1].id if len(rows) > limit else None
        items = _with_senders(session, [Message.model_validate(row) for row in rows[:limit]])
        items = _with_polls(session, items, activity_id, user_id, now, read_only)
        if after is None:
            items.reverse()
        return MessagePage(items=items, next_cursor=next_cursor, read_only=read_only)


def _replay(
    session: Session, activity_id: UUID, user_id: UUID, data: SendMessage
) -> Message | None:
    existing = repository.find_sent(session, user_id, data.client_message_id)
    if existing is None:
        return None
    if (
        existing.kind != "text"
        or existing.activity_id != activity_id
        or existing.body != data.body
        or existing.deleted_at
    ):
        raise InvalidChat
    return _with_senders(session, [Message.model_validate(existing)])[0]


def send(
    session: Session,
    redis: Redis,
    activity_id: UUID,
    user_id: UUID,
    data: SendMessage,
    request_id: str,
) -> Message:
    with session.begin():
        _, read_only = _access(session, activity_id, user_id, write=False)
        if read_only:
            raise ChatReadOnly
        existing = _replay(session, activity_id, user_id, data)
        if existing is not None:
            return existing
    limits.reserve(redis, user_id, activity_id, data.client_message_id)
    with session.begin():
        now, read_only = _access(session, activity_id, user_id, write=True)
        if read_only:
            raise ChatReadOnly
        row = repository.insert_text(
            session, activity_id, user_id, data.client_message_id, data.body, uuid7(), now
        )
        if row is None:
            existing = _replay(session, activity_id, user_id, data)
            if existing is None:
                raise InvalidChat
            return existing
        enqueue(
            session,
            event_type="chat.message_created",
            aggregate_type="chat_message",
            aggregate_id=row.id,
            payload={"activity_id": str(activity_id), "message_id": str(row.id)},
            request_id=request_id,
            key=f"{row.id}:chat.message_created",
        )
        message = _with_senders(session, [Message.model_validate(row)])[0]
    kick_activity_events(request_id)
    return message


def _poll_message(
    session: Session, message: ChatMessage, viewer: UUID, now: datetime, read_only: bool
) -> Message:
    shown = _with_senders(session, [Message.model_validate(message)])
    return _with_polls(session, shown, message.activity_id, viewer, now, read_only)[0]


def _replay_poll(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    data: CreatePoll,
    now: datetime,
    read_only: bool,
) -> Message | None:
    existing = repository.find_sent(session, user_id, data.client_message_id)
    if existing is None:
        return None
    if (
        existing.activity_id != activity_id
        or existing.deleted_at
        or not polls.same_poll(session, existing, data.question, data.options, data.closes_at)
    ):
        raise InvalidChat
    return _poll_message(session, existing, user_id, now, read_only)


def _check_deadline(closes_at: datetime | None, now: datetime, ends_at: datetime) -> None:
    if closes_at is not None and not (
        now + polls.MIN_DEADLINE <= closes_at <= ends_at + _WRITE_GRACE
    ):
        raise InvalidPollDeadline


def create_poll(
    session: Session,
    redis: Redis,
    activity_id: UUID,
    user_id: UUID,
    data: CreatePoll,
    request_id: str,
) -> Message:
    """Start a poll: access and limits as for text, at most five polls open at once."""
    with session.begin():
        now, room = _enter(session, activity_id, user_id, write=False)
        read_only = _read_only(room, now)
        if read_only:
            raise ChatReadOnly
        existing = _replay_poll(session, activity_id, user_id, data, now, read_only)
        if existing is not None:
            return existing
    limits.reserve(redis, user_id, activity_id, data.client_message_id)
    with session.begin():
        now, room = _enter(session, activity_id, user_id, write=True)
        read_only = _read_only(room, now)
        if read_only:
            raise ChatReadOnly
        existing = _replay_poll(session, activity_id, user_id, data, now, read_only)
        if existing is not None:
            return existing
        _check_deadline(data.closes_at, now, room.ends_at)
        if polls.open_count(session, activity_id, now) >= polls.OPEN_LIMIT:
            raise PollLimitReached
        row = repository.insert_poll(
            session, activity_id, user_id, data.client_message_id, data.question, uuid7(), now
        )
        if row is None:
            existing = _replay_poll(session, activity_id, user_id, data, now, read_only)
            if existing is None:
                raise InvalidChat
            return existing
        polls.insert(session, activity_id, row.id, data.options, data.closes_at)
        _announce(session, row, request_id)
        message = _poll_message(session, row, user_id, now, read_only)
    kick_activity_events(request_id)
    return message


def _ballot(
    session: Session,
    activity_id: UUID,
    message_id: UUID,
    user_id: UUID,
    option_id: UUID | None,
    request_id: str,
) -> Poll:
    """Cast (an option) or withdraw (None) the member's one vote, then report the result."""
    with session.begin():
        now, room = _enter(session, activity_id, user_id, write=True)
        if _read_only(room, now):
            raise ChatReadOnly
        poll = polls.find(session, activity_id, message_id)
        if poll is None:
            raise InvalidChat
        if polls.ended(poll, now, read_only=False):
            raise PollClosed
        group = polls.host_standing(session, activity_id, now)
        if option_id is None:
            changed = polls.withdraw(session, poll, user_id, group)
        else:
            if option_id not in {o.id for o in polls.options_of(session, [message_id])[message_id]}:
                raise InvalidChat
            changed = polls.cast(session, poll, user_id, option_id, now, group)
        if changed:
            polls.announce(session, activity_id, message_id, group, request_id)
            session.refresh(poll)
        result = polls.build(session, [poll], user_id, now, read_only=False, group=lambda: group)[
            message_id
        ]
    if changed:
        kick_activity_events(request_id)
    return result


def cast_vote(
    session: Session,
    activity_id: UUID,
    message_id: UUID,
    user_id: UUID,
    option_id: UUID,
    request_id: str,
) -> Poll:
    return _ballot(session, activity_id, message_id, user_id, option_id, request_id)


def withdraw_vote(
    session: Session, activity_id: UUID, message_id: UUID, user_id: UUID, request_id: str
) -> Poll:
    return _ballot(session, activity_id, message_id, user_id, None, request_id)


def drop_votes_after_rsvp_change(
    session: Session, activity_id: UUID, user_id: UUID, request_id: str
) -> None:
    """A member whose seat ended loses their votes in polls that have not ended (ADR 0011).

    Called by the outbox consumer of `rsvp.updated` for cancelled, withdrawn and expired RSVPs.
    Safe to repeat: a second run finds no vote to delete, so it changes no revision.
    """
    with session.begin():
        activity = activities.gear_activity(session, activity_id, write=True)
        now = _now()
        if (
            activity is None
            or user_id == activity.host_id
            or activity.status == "cancelled"
            or activity.ends_at <= now - _WRITE_GRACE
        ):
            return
        group = polls.standing(session, activity_id, activity.host_id, now)
        for message_id in polls.drop_votes(
            session, activity_id, user_id, group.seats.get(user_id), now
        ):
            polls.announce(session, activity_id, message_id, group, request_id)


def forget_votes(session: Session, user_id: UUID, request_id: str) -> None:
    """Delete a deleted account's votes in polls that have not ended (ADR 0028, decision 6).

    Its seat does not matter: an activity that has started keeps the seat, and the host votes
    without one. One activity per transaction; a second run finds no vote and announces nothing."""
    with session.begin():
        activity_ids = polls.running_votes(session, user_id, _now())
    for activity_id in activity_ids:
        with session.begin():
            activity = activities.gear_activity(session, activity_id, write=True)
            now = _now()
            if (
                activity is None
                or activity.status == "cancelled"
                or activity.ends_at <= now - _WRITE_GRACE
            ):
                continue  # The chat is read-only, so its polls have ended.
            group = polls.standing(session, activity_id, activity.host_id, now)
            for message_id in polls.drop_votes(session, activity_id, user_id, None, now):
                polls.announce(session, activity_id, message_id, group, request_id)


def forget_state(session: Session, user_id: UUID) -> None:
    """Delete a deleted account's unread and mute state."""
    repository.delete_state(session, user_id)


def read_through(session: Session, activity_id: UUID, user_id: UUID, message_id: UUID) -> None:
    with session.begin():
        _access(session, activity_id, user_id, write=False)
        target = repository.locate(session, activity_id, message_id)
        if target is None:
            raise InvalidChat
        state = repository.state(session, activity_id, user_id)
        previous_id = state.last_read_message_id
        previous = (
            repository.locate(session, activity_id, previous_id, include_deleted=True)
            if previous_id
            else None
        )
        if previous is None or (target.created_at, target.id) > (previous.created_at, previous.id):
            state.last_read_message_id = target.id


def mute(session: Session, activity_id: UUID, user_id: UUID, muted_until: datetime | None) -> None:
    with session.begin():
        now, _ = _access(session, activity_id, user_id, write=False)
        if muted_until is not None and muted_until <= now:
            raise InvalidChat
        repository.state(session, activity_id, user_id).muted_until = muted_until


def _announce(session: Session, message: ChatMessage, request_id: str) -> None:
    enqueue(
        session,
        event_type="chat.message_created",
        aggregate_type="chat_message",
        aggregate_id=message.id,
        payload={"activity_id": str(message.activity_id), "message_id": str(message.id)},
        request_id=request_id,
        key=f"{message.id}:chat.message_created",
    )


def record_cancellation(
    session: Session, activity_id: UUID, now: datetime, request_id: str
) -> None:
    """Called only by the activity cancellation transaction after the state transition.

    The notice is generic. The reason lives on the activity alone and is read from the activity
    detail under its own authorisation (ADR 0020, amended in T-W4.03).
    """
    message = ChatMessage(
        id=uuid7(),
        activity_id=activity_id,
        kind="system",
        body="",
        system_code="cancelled",
        system_params=None,
        created_at=now,
    )
    session.add(message)
    _announce(session, message, request_id)


def compose_notice(
    session: Session,
    key: str,
    activity_id: UUID,
    code: str,
    params: dict[str, str] | None,
    request_id: str,
) -> None:
    """Post one system notice for an outbox event. Idempotent: `key` fixes the message ID.

    The notice takes the time it is written to the chat, as a member's message does: the same
    chat lock first, then the clock, so one the worker posts late is still the newest message
    and unread (ADR 0020, amended 2026-12-23).
    """
    if code not in NOTICE_CODES:
        raise ValueError("Unknown chat notice")
    with session.begin():
        # A late notice for a cancelled, purged or missing chat is dropped, not an error: the
        # purge must stay final and the cancellation transaction wrote its own notice.
        now = activities.lock_chat_for_notice(session, activity_id, _now)
        if now is None:
            return
        message = repository.insert_system(
            session,
            uuid5(NAMESPACE_URL, f"gatherx:chat-notice:{key}"),
            activity_id,
            code,
            params or None,
            now,
        )
        if message is not None:
            _announce(session, message, request_id)


def purge_expired(session: Session, now: datetime, batch_size: int = 200) -> int:
    with session.begin():
        return repository.purge(session, now - _RETENTION, batch_size)
