from uuid import UUID

from pydantic import BaseModel, ConfigDict, PositiveInt

from gatherx.core.gear import GearKind, GearLabel


class GearRename(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: GearLabel


class GearSeen(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label_version: PositiveInt


class GearItemView(BaseModel):
    id: UUID
    kind: GearKind
    label: str
    label_version: int
    checked: bool
    claimant_name: str | None
    claimed_by_me: bool
    modified: bool


class GearList(BaseModel):
    items: list[GearItemView]
    can_manage: bool
    can_use: bool
