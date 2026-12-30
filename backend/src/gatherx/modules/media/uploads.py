from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Any

from fastapi import Request
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from gatherx.modules.media.exceptions import InvalidUpload, MediaTooLarge
from gatherx.modules.media.images import LIMITS
from gatherx.modules.media.schemas import MediaKind

# Header and boundary allowance in addition to the file bytes. Also enforced without Content-Length.
_MULTIPART_OVERHEAD = 16 * 1024
UPLOAD_FORM_OPENAPI: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                }
            }
        },
    }
}


async def _bounded_stream(request: Request, limit: int) -> AsyncGenerator[bytes]:
    remaining = limit
    async with aclosing(request.stream()) as stream:
        async for data in stream:
            remaining -= len(data)
            if remaining < 0:
                raise MediaTooLarge
            yield data


async def read_upload(request: Request, kind: MediaKind) -> bytes:
    if (
        request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        != "multipart/form-data"
    ):
        raise InvalidUpload
    limit = LIMITS[kind].bytes
    body_limit = limit + _MULTIPART_OVERHEAD
    length = request.headers.get("content-length")
    if length is not None:
        try:
            size = int(length)
        except ValueError as exc:
            raise InvalidUpload from exc
        if size > body_limit:
            raise MediaTooLarge
    try:
        async with aclosing(_bounded_stream(request, body_limit)) as stream:
            form = await MultiPartParser(request.headers, stream, max_files=1, max_fields=0).parse()
    except MultiPartException as exc:
        raise InvalidUpload from exc
    try:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise InvalidUpload
        content = await file.read(limit + 1)
        if len(content) > limit:
            raise MediaTooLarge
        return content
    finally:
        await form.close()
