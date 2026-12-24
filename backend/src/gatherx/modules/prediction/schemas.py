from typing import Literal

from pydantic import BaseModel


class ActivityRisk(BaseModel):
    """The whole activity only: never a person, a percentage or a reason (INV-13)."""

    # Null says nothing: neither that enough people will come nor why there is no warning.
    warning: Literal["may_fall_short"] | None
