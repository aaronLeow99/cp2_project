from datetime import timedelta
from typing import Annotated, Literal

from pydantic import AfterValidator, Field

ReminderOffset = Literal[30, 60, 180]
USER_REMINDER_OFFSETS: tuple[ReminderOffset, ...] = (30, 60, 180)


def _sorted_unique(offsets: list[ReminderOffset]) -> list[ReminderOffset]:
    if len(offsets) != len(set(offsets)):
        raise ValueError("Reminder offsets must be unique")
    return sorted(offsets)


ReminderOffsets = Annotated[
    list[ReminderOffset], Field(max_length=3), AfterValidator(_sorted_unique)
]

STANDARD_REMINDER_OFFSETS = {
    "t24_standard": timedelta(hours=24),
    "t2_standard": timedelta(hours=2),
}
