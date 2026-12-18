from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, StringConstraints, field_validator

MessageKind = Literal["text", "system"]


class SendMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_message_id: UUID
    body: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=1000)]

    @field_validator("body")
    @classmethod
    def plain_text(cls, body: str) -> str:
        if not body.strip() or any(ord(char) < 32 and char not in "\t\n\r" for char in body):
            raise ValueError("A message must contain plain text")
        return body


class ReadChat(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message_id: UUID


class MuteChat(BaseModel):
    model_config = ConfigDict(extra="forbid")

    muted_until: AwareDatetime | None


class Message(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    activity_id: UUID
    user_id: UUID | None
    kind: MessageKind
    client_message_id: UUID | None
    body: str
    system_code: str | None
    system_params: dict[str, str] | None
    created_at: datetime
    # Read from the user's profile when a page is read (never stored), for text messages only.
    # sender_name is null for a system message and for a sender whose account no longer exists.
    sender_name: str | None = None
    sender_is_organiser: bool | None = None


class MessagePage(BaseModel):
    items: list[Message]
    next_cursor: UUID | None
    read_only: bool


class ChatSummary(BaseModel):
    activity_id: UUID
    public_slug: str
    title: str
    last_message: Message | None
    unread_count: int
    last_read_message_id: UUID | None
    joined_at: datetime
    muted_until: datetime | None
    read_only: bool


class ChatPage(BaseModel):
    items: list[ChatSummary]
    next_cursor: str | None
