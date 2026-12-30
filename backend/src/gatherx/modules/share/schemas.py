from datetime import datetime

from pydantic import BaseModel, ConfigDict


class SharePreview(BaseModel):
    """Public fields only, irrespective of the viewer's account or role (INV-20)."""

    title: str
    unlisted: bool
    starts_at: datetime
    ends_at: datetime
    fee_minor_units: int
    currency: str
    occupied: int
    max_players: int
    category_code: str
    category_name: str
    category_icon: str
    area_name: str | None
    cover_url: str | None = None


class ShareClickRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ref: str | None = None
