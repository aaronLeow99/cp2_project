from datetime import datetime
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from gatherx.modules.auth.models import EmailToken, RefreshToken


def get_refresh_user_id(session: Session, token_hash: str) -> UUID | None:
    return session.scalar(select(RefreshToken.user_id).where(RefreshToken.token_hash == token_hash))


def get_refresh_token(session: Session, token_hash: str) -> RefreshToken | None:
    return session.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))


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


def revoke_user_sessions(session: Session, user_id: UUID, now: datetime) -> None:
    session.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
