from typing import Annotated, Literal, cast
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field, TypeAdapter, ValidationError

from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.rsvp.schemas import RsvpStatus


class _Envelope(BaseModel):
    event_id: UUID
    event_version: Annotated[int, Field(strict=True, ge=1, le=1)]
    activity_id: UUID
    occurred_at: AwareDatetime


class _ActivityPayload(BaseModel):
    activity_id: UUID
    version: Annotated[int, Field(strict=True, ge=1)]
    status: ActivityStatus


class _RsvpPayload(BaseModel):
    activity_id: UUID
    user_id: UUID
    rsvp_id: UUID
    version: Annotated[int, Field(strict=True, ge=1)]
    status: RsvpStatus
    reason: str


class ActivityUpdated(_Envelope):
    event_type: Literal["activity.updated"]
    payload: _ActivityPayload


class ActivityCancelled(_Envelope):
    event_type: Literal["activity.cancelled"]
    payload: _ActivityPayload


class RsvpUpdated(_Envelope):
    event_type: Literal["rsvp.updated"]
    payload: _RsvpPayload


class _ChatPayload(BaseModel):
    activity_id: UUID
    message_id: UUID


class ChatMessageCreated(_Envelope):
    event_type: Literal["chat.message_created"]
    payload: _ChatPayload


class _PollOptionVotes(BaseModel):
    id: UUID
    votes: Annotated[int, Field(strict=True, ge=0)]


class _PollPayload(BaseModel):
    """Counts only (ADR 0011): never who voted. A client ignores a revision older than its own."""

    activity_id: UUID
    message_id: UUID
    revision: Annotated[int, Field(strict=True, ge=1)]
    voters: Annotated[int, Field(strict=True, ge=0)]
    options: list[_PollOptionVotes]


class ChatPollUpdated(_Envelope):
    event_type: Literal["chat.poll_updated"]
    payload: _PollPayload


class _NotificationPayload(BaseModel):
    """Which row and whose: never its content. The client reads the list again (T-W5.02)."""

    activity_id: UUID
    notification_id: UUID
    user_id: UUID


class NotificationCreated(_Envelope):
    event_type: Literal["notification.created"]
    payload: _NotificationPayload


_notification_event = TypeAdapter(NotificationCreated)


def parse_notification_event(raw: object, activity_id: UUID) -> NotificationCreated | None:
    if not isinstance(raw, (str, bytes)):
        return None
    try:
        event = _notification_event.validate_json(raw)
    except ValidationError:
        return None
    if event.activity_id != activity_id or event.payload.activity_id != activity_id:
        return None
    return event


class WebSocketTicket(BaseModel):
    ticket: str
    expires_in: Literal[30] = 30


ActivityEvent = ActivityUpdated | ActivityCancelled | RsvpUpdated
ChatEvent = ChatMessageCreated | ChatPollUpdated
_DiscriminatedEvent = Annotated[ActivityEvent, Field(discriminator="event_type")]
# Pydantic consumes the discriminator metadata at runtime. The cast only narrows the
# constructor's static type to the union its validators return.
_event = TypeAdapter(cast(type[ActivityEvent], _DiscriminatedEvent))


def parse_activity_event(raw: object, activity_id: UUID) -> ActivityEvent | None:
    if not isinstance(raw, (str, bytes)):
        return None
    try:
        event = _event.validate_json(raw)
    except ValidationError:
        return None
    if event.activity_id != activity_id or event.payload.activity_id != activity_id:
        return None
    if isinstance(event, ActivityCancelled) and event.payload.status != ActivityStatus.CANCELLED:
        return None
    if isinstance(event, ActivityUpdated) and event.payload.status == ActivityStatus.CANCELLED:
        return None
    return event


_DiscriminatedChat = Annotated[ChatEvent, Field(discriminator="event_type")]
_chat_event = TypeAdapter(cast(type[ChatEvent], _DiscriminatedChat))


def parse_chat_event(raw: object, activity_id: UUID) -> ChatEvent | None:
    if not isinstance(raw, (str, bytes)):
        return None
    try:
        event = _chat_event.validate_json(raw)
    except ValidationError:
        return None
    if event.activity_id != activity_id or event.payload.activity_id != activity_id:
        return None
    return event
