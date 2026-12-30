import unicodedata
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

MessageKind = Literal["text", "system", "poll"]
QUESTION_MAX = 200
OPTION_MAX = 80
OPTIONS_MIN = 2
OPTIONS_MAX = 6


def _plain_text(value: str) -> str:
    """Literal text: not blank, and no control characters other than tab and line breaks."""
    if not value.strip() or any(ord(char) < 32 and char not in "\t\n\r" for char in value):
        raise ValueError("A message must contain plain text")
    return value


class SendMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_message_id: UUID
    body: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=1000)]

    @field_validator("body")
    @classmethod
    def plain_text(cls, body: str) -> str:
        return _plain_text(body)


class CreatePoll(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_message_id: UUID
    question: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=QUESTION_MAX)]
    options: Annotated[
        list[Annotated[str, StringConstraints(strict=True, min_length=1, max_length=OPTION_MAX)]],
        Field(min_length=OPTIONS_MIN, max_length=OPTIONS_MAX),
    ]
    closes_at: AwareDatetime | None = None

    @field_validator("question")
    @classmethod
    def plain_question(cls, question: str) -> str:
        return _plain_text(question)

    @field_validator("options")
    @classmethod
    def distinct_plain_options(cls, options: list[str]) -> list[str]:
        for option in options:
            _plain_text(option)
        folded = {unicodedata.normalize("NFKC", option).strip().casefold() for option in options}
        if len(folded) != len(options):
            raise ValueError("Poll options must be different")
        return options


class CastVote(BaseModel):
    model_config = ConfigDict(extra="forbid")

    option_id: UUID


class ReadChat(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message_id: UUID


class MuteChat(BaseModel):
    model_config = ConfigDict(extra="forbid")

    muted_until: AwareDatetime | None


class PollOption(BaseModel):
    id: UUID
    label: str
    votes: int


class Poll(BaseModel):
    """Counts only: never who voted for what. `closed` is decided by the server clock."""

    options: list[PollOption]
    voters: int
    closes_at: datetime | None
    closed: bool
    my_option_id: UUID | None
    # Goes up by 1 whenever the counts change; a client ignores an event older than its own.
    revision: int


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
    # Set on a poll message (message pages and the reply that creates it); null otherwise.
    poll: Poll | None = None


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
