from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

MAX_GEAR = 30
MAX_SHARED_GEAR = 20
GearKind = Literal["personal", "shared"]
# Match JavaScript String.trim used by the shared form schema.
_LABEL_SPACE = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004"
    "\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)


def _label(value: object) -> object:
    if isinstance(value, str):
        value = value.strip(_LABEL_SPACE)
        if any(ord(char) < 32 or ord(char) == 127 for char in value):
            raise ValueError("Use a single line of plain text")
    return value


GearLabel = Annotated[str, Field(min_length=1, max_length=60), BeforeValidator(_label)]


class GearItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: GearKind
    label: GearLabel


def valid_checklist(items: list[GearItemInput]) -> bool:
    return (
        len(items) <= MAX_GEAR
        and sum(item.kind == "shared" for item in items) <= MAX_SHARED_GEAR
        and len({item.label.lower() for item in items}) == len(items)
    )
