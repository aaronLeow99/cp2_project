from datetime import datetime
from uuid import UUID

from sqlalchemy import ColumnElement, Select, delete, func, literal, or_, select, true, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, aliased

from gatherx.modules.activities import service as activities
from gatherx.modules.chat.models import ChatMessage, ChatUserState
from gatherx.modules.chat.schemas import ChatSummary, Message

# Member text, polls and only these system notices count as unread and show in the chat list
# (order and preview); the others (a gear rename) stay in the timeline.
UNREAD_SYSTEM_CODES = (
    "cancelled",
    "time_changed",
    "venue_changed",
    "level_changed",
    "teams_confirmed",
)


def _listed() -> ColumnElement[bool]:
    return or_(
        ChatMessage.kind.in_(("text", "poll")), ChatMessage.system_code.in_(UNREAD_SYSTEM_CODES)
    )


def locate(
    session: Session, activity_id: UUID, message_id: UUID, *, include_deleted: bool = False
) -> ChatMessage | None:
    stmt = select(ChatMessage).where(
        ChatMessage.activity_id == activity_id, ChatMessage.id == message_id
    )
    if not include_deleted:
        stmt = stmt.where(ChatMessage.deleted_at.is_(None))
    return session.scalar(stmt)


def history(
    session: Session, activity_id: UUID, cursor: ChatMessage | None, limit: int, *, forward: bool
) -> list[ChatMessage]:
    stmt = select(ChatMessage).where(
        ChatMessage.activity_id == activity_id, ChatMessage.deleted_at.is_(None)
    )
    if cursor is not None:
        position = tuple_(ChatMessage.created_at, ChatMessage.id)
        boundary = tuple_(literal(cursor.created_at), literal(cursor.id))
        stmt = stmt.where(position > boundary if forward else position < boundary)
    order = (
        (ChatMessage.created_at, ChatMessage.id)
        if forward
        else (ChatMessage.created_at.desc(), ChatMessage.id.desc())
    )
    return list(session.scalars(stmt.order_by(*order).limit(limit)))


def find_sent(session: Session, user_id: UUID, key: UUID) -> ChatMessage | None:
    return session.scalar(
        select(ChatMessage).where(
            ChatMessage.user_id == user_id, ChatMessage.client_message_id == key
        )
    )


def insert_text(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    key: UUID,
    body: str,
    message_id: UUID,
    now: datetime,
) -> ChatMessage | None:
    return session.scalar(
        insert(ChatMessage)
        .values(
            id=message_id,
            activity_id=activity_id,
            user_id=user_id,
            client_message_id=key,
            kind="text",
            body=body,
            created_at=now,
        )
        .on_conflict_do_nothing(constraint="uq_chat_messages_client")
        .returning(ChatMessage)
    )


def insert_poll(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    key: UUID,
    question: str,
    message_id: UUID,
    now: datetime,
) -> ChatMessage | None:
    return session.scalar(
        insert(ChatMessage)
        .values(
            id=message_id,
            activity_id=activity_id,
            user_id=user_id,
            client_message_id=key,
            kind="poll",
            body=question,
            created_at=now,
        )
        .on_conflict_do_nothing(constraint="uq_chat_messages_client")
        .returning(ChatMessage)
    )


def insert_system(
    session: Session,
    message_id: UUID,
    activity_id: UUID,
    code: str,
    params: dict[str, str] | None,
    created_at: datetime,
) -> ChatMessage | None:
    """Insert a system notice once: the same `message_id` again is a no-op."""
    return session.scalar(
        insert(ChatMessage)
        .values(
            id=message_id,
            activity_id=activity_id,
            user_id=None,
            kind="system",
            body="",
            system_code=code,
            system_params=params,
            created_at=created_at,
        )
        .on_conflict_do_nothing(index_elements=[ChatMessage.id])
        .returning(ChatMessage)
    )


def state(session: Session, activity_id: UUID, user_id: UUID) -> ChatUserState:
    session.execute(
        insert(ChatUserState)
        .values(activity_id=activity_id, user_id=user_id)
        .on_conflict_do_nothing(index_elements=[ChatUserState.activity_id, ChatUserState.user_id])
    )
    return session.scalars(
        select(ChatUserState)
        .where(ChatUserState.activity_id == activity_id, ChatUserState.user_id == user_id)
        .with_for_update()
    ).one()


def summaries(
    session: Session,
    rooms: Select[tuple[UUID, str, str, datetime, datetime, str]],
    user_id: UUID,
    read_only_since: datetime,
    limit: int,
    cursor: tuple[datetime, UUID] | None,
) -> list[ChatSummary]:
    room = rooms.subquery()
    last = aliased(
        ChatMessage,
        select(ChatMessage)
        .where(
            ChatMessage.activity_id == room.c.activity_id,
            ChatMessage.deleted_at.is_(None),
            _listed(),
        )
        .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
        .limit(1)
        .correlate(room)
        .lateral(),
    )
    marker = aliased(ChatMessage)
    unread = (
        select(func.count())
        .select_from(ChatMessage)
        .where(
            ChatMessage.activity_id == room.c.activity_id,
            ChatMessage.deleted_at.is_(None),
            ChatMessage.user_id.is_distinct_from(user_id),
            _listed(),
            ChatMessage.created_at > room.c.joined_at,
            or_(
                marker.id.is_(None),
                tuple_(ChatMessage.created_at, ChatMessage.id)
                > tuple_(marker.created_at, marker.id),
            ),
        )
        .correlate(room, marker)
        .scalar_subquery()
    )
    order = func.coalesce(last.created_at, room.c.joined_at)
    stmt = (
        select(
            room.c.activity_id,
            room.c.public_slug,
            room.c.title,
            last,
            unread,
            ChatUserState.last_read_message_id,
            room.c.joined_at,
            ChatUserState.muted_until,
            or_(room.c.status == "cancelled", room.c.ends_at <= read_only_since),
        )
        .select_from(room)
        .outerjoin(last, true())
        .outerjoin(
            ChatUserState,
            (ChatUserState.activity_id == room.c.activity_id) & (ChatUserState.user_id == user_id),
        )
        .outerjoin(marker, marker.id == ChatUserState.last_read_message_id)
    )
    if cursor is not None:
        timestamp, activity_id = cursor
        stmt = stmt.where(
            tuple_(order, room.c.activity_id) < tuple_(literal(timestamp), literal(activity_id))
        )
    rows = session.execute(stmt.order_by(order.desc(), room.c.activity_id.desc()).limit(limit))
    return [
        ChatSummary(
            activity_id=activity_id,
            public_slug=slug,
            title=title,
            last_message=Message.model_validate(message) if message else None,
            unread_count=count,
            last_read_message_id=read_id,
            joined_at=joined,
            muted_until=muted,
            read_only=read_only,
        )
        for activity_id, slug, title, message, count, read_id, joined, muted, read_only in rows
    ]


def room_scope(
    rooms: Select[tuple[UUID, str, str, datetime, datetime, str]], activity_id: UUID
) -> ColumnElement[bool]:
    return rooms.selected_columns.activity_id == activity_id


def delete_state(session: Session, user_id: UUID) -> None:
    session.execute(delete(ChatUserState).where(ChatUserState.user_id == user_id))


def purge(session: Session, cutoff: datetime, limit: int) -> int:
    expired = activities.finished_activities(cutoff)
    candidates = expired.where(
        or_(
            select(ChatMessage.id)
            .where(ChatMessage.activity_id == expired.selected_columns.id)
            .exists(),
            select(ChatUserState.activity_id)
            .where(ChatUserState.activity_id == expired.selected_columns.id)
            .exists(),
        )
    )
    ids = list(
        session.scalars(
            candidates.order_by(expired.selected_columns.id)
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
    )
    if ids:
        session.execute(delete(ChatUserState).where(ChatUserState.activity_id.in_(ids)))
        session.execute(delete(ChatMessage).where(ChatMessage.activity_id.in_(ids)))
    return len(ids)
