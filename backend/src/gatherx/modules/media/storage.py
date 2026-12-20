from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Protocol
from uuid import UUID

from gatherx.core.config import get_settings
from gatherx.modules.users.schemas import ProfileMediaKind


class Storage(Protocol):
    def write(self, kind: ProfileMediaKind, file_id: UUID, content: bytes) -> None: ...
    def read(self, kind: ProfileMediaKind, file_id: UUID) -> bytes | None: ...
    def delete(self, kind: ProfileMediaKind, file_id: UUID) -> None: ...


def storage_key(kind: ProfileMediaKind, file_id: UUID) -> str:
    return f"{kind}/{file_id}.webp"


class LocalStorage:
    def __init__(self, root: Path) -> None:
        self.root = root

    def write(self, kind: ProfileMediaKind, file_id: UUID, content: bytes) -> None:
        destination = self.root / storage_key(kind, file_id)
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary: Path | None = None
        try:
            with NamedTemporaryFile(dir=destination.parent, delete=False) as file:
                temporary = Path(file.name)
                file.write(content)
            temporary.replace(destination)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def read(self, kind: ProfileMediaKind, file_id: UUID) -> bytes | None:
        try:
            return (self.root / storage_key(kind, file_id)).read_bytes()
        except FileNotFoundError:
            return None

    def delete(self, kind: ProfileMediaKind, file_id: UUID) -> None:
        (self.root / storage_key(kind, file_id)).unlink(missing_ok=True)


def get_storage() -> Storage:
    return LocalStorage(get_settings().media_root)
