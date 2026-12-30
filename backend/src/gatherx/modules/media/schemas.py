from enum import StrEnum

from pydantic import BaseModel


class MediaKind(StrEnum):
    AVATAR = "avatar"
    BANNER = "banner"
    COVER = "cover"


class MediaUpload(BaseModel):
    url: str
