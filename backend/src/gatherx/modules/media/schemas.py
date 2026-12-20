from pydantic import BaseModel


class MediaUpload(BaseModel):
    url: str
