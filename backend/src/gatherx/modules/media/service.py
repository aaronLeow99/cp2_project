from uuid import UUID, uuid4

import structlog
from redis import Redis
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from gatherx.core.security import InvalidCredentials
from gatherx.modules.media import limits, repository
from gatherx.modules.media.exceptions import MediaNotFound, MediaUnavailable
from gatherx.modules.media.images import LIMITS, encode_image
from gatherx.modules.media.models import MediaFile
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.media.storage import get_storage, storage_key
from gatherx.modules.users import service as users
from gatherx.modules.users.schemas import ProfileMediaKind
from gatherx.outbox.repository import enqueue

DELETE_EVENT = "media.file_deleted"
logger = structlog.get_logger()


def media_url(kind: MediaKind | ProfileMediaKind, file_id: UUID | None) -> str | None:
    return f"/media/{storage_key(MediaKind(kind), file_id)}" if file_id is not None else None


def owner_id(session: Session, kind: MediaKind | ProfileMediaKind, file_id: UUID) -> UUID | None:
    return repository.owner_id(session, MediaKind(kind), file_id)


def read(kind: MediaKind | ProfileMediaKind, file_id: UUID) -> bytes:
    try:
        content = get_storage().read(MediaKind(kind), file_id)
    except OSError as exc:
        raise MediaUnavailable from exc
    if content is None:
        raise MediaNotFound
    return content


def delete_file(kind: MediaKind | ProfileMediaKind, file_id: UUID) -> None:
    get_storage().delete(MediaKind(kind), file_id)


def delete_best_effort(kind: MediaKind | ProfileMediaKind, file_id: UUID) -> None:
    try:
        delete_file(kind, file_id)
    except OSError as exc:
        logger.warning("media_cleanup_failed", exception_type=type(exc).__name__)


def limit_upload(redis: Redis, user_id: UUID) -> None:
    """Rate-limit image uploads in Redis outside any database transaction (INV-06, ADR 0031)."""
    limits.limit_upload(redis, user_id)


def stage_image(kind: MediaKind, content: bytes) -> tuple[UUID, int]:
    """Re-encode an image and stage it under a fresh UUID outside a database transaction."""
    processed = encode_image(content, kind)
    file_id = uuid4()
    try:
        get_storage().write(kind, file_id, processed)
    except OSError as exc:
        raise MediaUnavailable from exc
    return file_id, len(processed)


def insert_file(
    session: Session, owner: UUID, kind: MediaKind, file_id: UUID, byte_size: int
) -> None:
    width, height = LIMITS[kind].output
    repository.insert(
        session,
        MediaFile(
            id=file_id,
            owner_id=owner,
            kind=kind,
            path=storage_key(kind, file_id),
            width=width,
            height=height,
            bytes=byte_size,
        ),
    )


def remove_and_enqueue_delete(
    session: Session, owner: UUID, kind: MediaKind, file_id: UUID, request_id: str
) -> bool:
    if not repository.remove(session, owner, kind, file_id):
        return False
    enqueue(
        session,
        event_type=DELETE_EVENT,
        aggregate_type="media",
        aggregate_id=file_id,
        payload={"kind": kind, "file_id": str(file_id)},
        request_id=request_id,
        key=f"media-file-delete:{file_id}",
    )
    return True


def cleanup_uncommitted(session: Session, kind: MediaKind, file_id: UUID) -> None:
    """Confirm a staged file was not committed before removing its bytes from storage."""
    try:
        with session.begin():
            unattached = repository.owner_id(session, kind, file_id) is None
    except SQLAlchemyError as exc:
        logger.warning("media_cleanup_unconfirmed", exception_type=type(exc).__name__)
    else:
        if unattached:
            delete_best_effort(kind, file_id)


def forget_files(session: Session, user_id: UUID) -> None:
    """Delete a deleted account's files. The row goes last, so a failure is tried again."""
    with session.begin():
        files = repository.owned(session, user_id)
    for kind, file_id in files:
        delete_file(kind, file_id)
        with session.begin():
            repository.remove(session, user_id, kind, file_id)


def change(
    session: Session,
    user_id: UUID,
    kind: ProfileMediaKind,
    request_id: str,
    content: bytes | None,
) -> UUID | None:
    """Change the active reference under the account lock, then remove the former file."""
    media_kind = MediaKind(kind)
    file_id: UUID | None = None
    byte_size = 0
    if content is not None:
        file_id, byte_size = stage_image(media_kind, content)

    try:
        with session.begin():
            if not users.lock_account(session, user_id):
                raise InvalidCredentials
            if file_id is not None:
                insert_file(session, user_id, media_kind, file_id, byte_size)
            old = users.set_profile_media(session, user_id, kind, file_id)
            if old is not None and not remove_and_enqueue_delete(
                session, user_id, media_kind, old, request_id
            ):
                old = None
    except Exception:
        if file_id is not None:
            # A connection can drop during COMMIT. Only clean staged bytes after confirming
            # the reference was not committed.
            cleanup_uncommitted(session, media_kind, file_id)
        raise

    if old is not None:
        delete_best_effort(media_kind, old)
    return file_id
