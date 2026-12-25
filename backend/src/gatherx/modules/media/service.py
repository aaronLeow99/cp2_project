from uuid import UUID, uuid4

import structlog
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from gatherx.core.security import InvalidCredentials
from gatherx.modules.media import repository
from gatherx.modules.media.exceptions import MediaNotFound, MediaUnavailable
from gatherx.modules.media.images import LIMITS, encode_image
from gatherx.modules.media.models import MediaFile
from gatherx.modules.media.storage import get_storage, storage_key
from gatherx.modules.users import service as users
from gatherx.modules.users.schemas import ProfileMediaKind
from gatherx.outbox.repository import enqueue

DELETE_EVENT = "media.file_deleted"
logger = structlog.get_logger()


def media_url(kind: ProfileMediaKind, file_id: UUID | None) -> str | None:
    return f"/media/{storage_key(kind, file_id)}" if file_id is not None else None


def owner_id(session: Session, kind: ProfileMediaKind, file_id: UUID) -> UUID | None:
    return repository.owner_id(session, kind, file_id)


def read(kind: ProfileMediaKind, file_id: UUID) -> bytes:
    try:
        content = get_storage().read(kind, file_id)
    except OSError as exc:
        raise MediaUnavailable from exc
    if content is None:
        raise MediaNotFound
    return content


def delete_file(kind: ProfileMediaKind, file_id: UUID) -> None:
    get_storage().delete(kind, file_id)


def forget_files(session: Session, user_id: UUID) -> None:
    """Delete a deleted account's files. The row goes last, so a failure is tried again."""
    with session.begin():
        files = repository.owned(session, user_id)
    for kind, file_id in files:
        delete_file(kind, file_id)
        with session.begin():
            repository.remove(session, user_id, kind, file_id)


def _delete_best_effort(kind: ProfileMediaKind, file_id: UUID) -> None:
    try:
        delete_file(kind, file_id)
    except OSError as exc:
        logger.warning("media_cleanup_failed", exception_type=type(exc).__name__)


def change(
    session: Session,
    user_id: UUID,
    kind: ProfileMediaKind,
    request_id: str,
    content: bytes | None,
) -> UUID | None:
    """Change the active reference under the account lock, then remove the former file."""
    file_id = None
    processed = b""
    if content is not None:
        processed = encode_image(content, kind)
        file_id = uuid4()
        try:
            get_storage().write(kind, file_id, processed)
        except OSError as exc:
            raise MediaUnavailable from exc

    try:
        with session.begin():
            if not users.lock_account(session, user_id):
                raise InvalidCredentials
            if file_id is not None:
                width, height = LIMITS[kind].output
                repository.insert(
                    session,
                    MediaFile(
                        id=file_id,
                        owner_id=user_id,
                        kind=kind,
                        path=storage_key(kind, file_id),
                        width=width,
                        height=height,
                        bytes=len(processed),
                    ),
                )
            old = users.set_profile_media(session, user_id, kind, file_id)
            if old is not None and repository.remove(session, user_id, kind, old):
                enqueue(
                    session,
                    event_type=DELETE_EVENT,
                    aggregate_type="media",
                    aggregate_id=old,
                    payload={"kind": kind, "file_id": str(old)},
                    request_id=request_id,
                    key=f"media-file-delete:{old}",
                )
            else:
                old = None
    except Exception:
        if file_id is not None:
            # A connection can drop during COMMIT. Only clean staged bytes after confirming
            # the reference was not committed.
            try:
                with session.begin():
                    unattached = repository.owner_id(session, kind, file_id) is None
            except SQLAlchemyError as exc:
                logger.warning("media_cleanup_unconfirmed", exception_type=type(exc).__name__)
            else:
                if unattached:
                    _delete_best_effort(kind, file_id)
        raise

    if old is not None:
        _delete_best_effort(kind, old)
    return file_id
