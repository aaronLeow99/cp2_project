from datetime import datetime
from uuid import UUID

from sqlalchemy import Select, delete, select, update
from sqlalchemy.orm import Session, aliased

from gatherx.modules.auth.models import EmailToken, RefreshToken


def purge_expired_token_batch(session: Session, cutoff: datetime, limit: int) -> int:
    email_ids = (
        select(EmailToken.id)
        .where(EmailToken.expires_at <= cutoff)
        .order_by(EmailToken.expires_at, EmailToken.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    email_count = len(
        session.scalars(
            delete(EmailToken).where(EmailToken.id.in_(email_ids)).returning(EmailToken.id)
        ).all()
    )

    # A replacement can be removed after the rows pointing at it have gone.
    older = aliased(RefreshToken)
    referenced = select(older.id).where(older.replaced_by_id == RefreshToken.id).exists()
    refresh_ids = (
        select(RefreshToken.id)
        .where(RefreshToken.expires_at <= cutoff, ~referenced)
        .order_by(RefreshToken.expires_at, RefreshToken.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    refresh_count = len(
        session.scalars(
            delete(RefreshToken).where(RefreshToken.id.in_(refresh_ids)).returning(RefreshToken.id)
        ).all()
    )
    return email_count + refresh_count


def get_refresh_user_id(session: Session, token_hash: str) -> UUID | None:
    return session.scalar(select(RefreshToken.user_id).where(RefreshToken.token_hash == token_hash))


def get_refresh_token(session: Session, token_hash: str) -> RefreshToken | None:
    return session.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))


def live_families(
    session: Session, families: set[UUID], active_users: Select[tuple[UUID]], now: datetime
) -> dict[UUID, datetime]:
    rows = session.execute(
        select(RefreshToken.family_id, RefreshToken.expires_at).where(
            RefreshToken.family_id.in_(families),
            RefreshToken.user_id.in_(active_users),
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
    )
    return {family_id: expires_at for family_id, expires_at in rows}


def add_refresh_token(session: Session, token: RefreshToken) -> None:
    session.add(token)
    session.flush()


def revoke_family(session: Session, family_id: UUID, now: datetime) -> None:
    session.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )


def add_email_token(session: Session, token: EmailToken) -> None:
    session.add(token)
    session.flush()


def get_email_token(session: Session, token_id: UUID) -> EmailToken | None:
    return session.get(EmailToken, token_id)


def expire_email_tokens(session: Session, user_id: UUID, purpose: str, now: datetime) -> None:
    """End every unused, unexpired token of this purpose for the user."""
    session.execute(
        update(EmailToken)
        .where(
            EmailToken.user_id == user_id,
            EmailToken.purpose == purpose,
            EmailToken.used_at.is_(None),
            EmailToken.expires_at > now,
        )
        .values(expires_at=now)
    )


def consume_email_token(
    session: Session, token_hash: str, purpose: str, now: datetime
) -> UUID | None:
    """Mark a usable token used and return its user; None if unknown, used or expired.

    One UPDATE: a concurrent second use waits for the row lock and then matches nothing.
    """
    return session.scalar(
        update(EmailToken)
        .where(
            EmailToken.token_hash == token_hash,
            EmailToken.purpose == purpose,
            EmailToken.used_at.is_(None),
            EmailToken.expires_at > now,
        )
        .values(used_at=now)
        .returning(EmailToken.user_id)
    )


def delete_email_tokens(session: Session, user_id: UUID) -> None:
    session.execute(delete(EmailToken).where(EmailToken.user_id == user_id))


def delete_refresh_tokens(session: Session, user_id: UUID) -> None:
    session.execute(delete(RefreshToken).where(RefreshToken.user_id == user_id))


def revoke_user_sessions(
    session: Session, user_id: UUID, now: datetime, *, keep: UUID | None = None
) -> set[UUID]:
    """End the user's logins, except the family `keep`, and return the families that ended."""
    query = update(RefreshToken).where(
        RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)
    )
    if keep is not None:
        query = query.where(RefreshToken.family_id != keep)
    return set(session.scalars(query.values(revoked_at=now).returning(RefreshToken.family_id)))
