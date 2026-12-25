from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from gatherx.modules.media.models import MediaFile
from gatherx.modules.users.schemas import ProfileMediaKind


def insert(session: Session, file: MediaFile) -> None:
    session.add(file)
    session.flush()


def owner_id(session: Session, kind: ProfileMediaKind, file_id: UUID) -> UUID | None:
    return session.scalar(
        select(MediaFile.owner_id).where(MediaFile.id == file_id, MediaFile.kind == kind)
    )


def owned(session: Session, owner: UUID) -> list[tuple[ProfileMediaKind, UUID]]:
    rows = session.execute(
        select(MediaFile.kind, MediaFile.id).where(MediaFile.owner_id == owner)
    ).tuples()
    return [(ProfileMediaKind(kind), file_id) for kind, file_id in rows]


def remove(session: Session, owner: UUID, kind: ProfileMediaKind, file_id: UUID) -> bool:
    return (
        session.scalar(
            delete(MediaFile)
            .where(MediaFile.id == file_id, MediaFile.owner_id == owner, MediaFile.kind == kind)
            .returning(MediaFile.id)
        )
        is not None
    )
