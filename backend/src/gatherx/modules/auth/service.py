from base64 import urlsafe_b64encode
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from functools import lru_cache
from hashlib import sha256
from hmac import digest as hmac_digest
from secrets import token_urlsafe
from typing import Literal, cast
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from pwdlib import PasswordHash
from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import AuthUnavailable, InvalidCredentials, issue_access_token
from gatherx.integrations import smtp
from gatherx.modules.auth import repository
from gatherx.modules.auth.exceptions import RateLimited
from gatherx.modules.auth.models import EmailToken, RefreshToken
from gatherx.modules.auth.schemas import Credentials, Registration, TokenPair
from gatherx.modules.users import service as users
from gatherx.outbox.repository import enqueue_email

_PASSWORDS = PasswordHash.recommended()
_REFRESH_LIFETIME = timedelta(days=30)
EmailPurpose = Literal["verify_email", "reset_password"]
EMAIL_LIFETIMES: dict[EmailPurpose, timedelta] = {
    "verify_email": timedelta(hours=24),
    "reset_password": timedelta(hours=1),
}
_EMAIL_PAGES: dict[EmailPurpose, str] = {
    "verify_email": "verify-email",
    "reset_password": "reset-password",
}
_RATE_LIMIT = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
"""


def _digest(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


@lru_cache(maxsize=1)
def _dummy_password_hash() -> str:
    return _PASSWORDS.hash(token_urlsafe(32))


def limit_attempt(redis: Redis, action: Literal["login", "register"], email: str) -> None:
    limit = 10 if action == "login" else 5
    try:
        count = cast(int, redis.eval(_RATE_LIMIT, 1, f"gatherx:auth:{action}:{_digest(email)}", 60))
    except RedisError as exc:
        raise AuthUnavailable from exc
    if count > limit:
        raise RateLimited


def register(session: Session, data: Registration) -> None:
    password_hash = _PASSWORDS.hash(data.password.get_secret_value())
    with session.begin():
        users.create_account(session, data.email, password_hash, data.display_name)


def _issue_pair(
    session: Session, user_id: UUID, family_id: UUID, secret: str, now: datetime
) -> tuple[RefreshToken, TokenPair]:
    raw_token = token_urlsafe(32)
    token = RefreshToken(
        id=uuid4(),
        user_id=user_id,
        family_id=family_id,
        token_hash=_digest(raw_token),
        expires_at=now + _REFRESH_LIFETIME,
    )
    access_token = issue_access_token(user_id, secret, now)
    repository.add_refresh_token(session, token)
    return token, TokenPair(access_token=access_token, refresh_token=raw_token)


def login(session: Session, data: Credentials, secret: str) -> TokenPair:
    with session.begin():
        user = users.read_credentials(session, data.email)
        dummy_hash = _dummy_password_hash()
        digest = user.password_hash if user is not None else dummy_hash
        valid = _PASSWORDS.verify(data.password.get_secret_value(), digest)
        if not valid or user is None or not user.active:
            raise InvalidCredentials
        _, pair = _issue_pair(session, user.id, uuid4(), secret, datetime.now(UTC))
        return pair


def _lock_refresh_session(
    session: Session, raw_token: str
) -> tuple[UUID, bool, RefreshToken] | None:
    token_hash = _digest(raw_token)
    user_id = repository.get_refresh_user_id(session, token_hash)
    if user_id is None:
        return None
    active = users.lock_account(session, user_id)
    if active is None:
        return None
    token = repository.get_refresh_token(session, token_hash)
    return (user_id, active, token) if token is not None else None


def refresh(session: Session, raw_token: str, secret: str) -> TokenPair:
    pair = None
    with session.begin():
        locked = _lock_refresh_session(session, raw_token)
        if locked is None:
            raise InvalidCredentials
        user_id, active, previous = locked
        now = datetime.now(UTC)
        if previous.replaced_by_id is not None:
            repository.revoke_family(session, previous.family_id, now)
        elif previous.revoked_at is None and previous.expires_at > now and active:
            replacement, pair = _issue_pair(session, user_id, previous.family_id, secret, now)
            previous.revoked_at = now
            previous.replaced_by_id = replacement.id

    if pair is None:
        raise InvalidCredentials
    return pair


def logout(session: Session, raw_token: str) -> None:
    with session.begin():
        locked = _lock_refresh_session(session, raw_token)
        if locked is not None:
            _, _, token = locked
            repository.revoke_family(session, token.family_id, datetime.now(UTC))


def _email_link_token(secret: str, token_id: UUID, purpose: str) -> str:
    """The secret in an email link, rebuilt from the token id at send time (never stored).

    The key is derived from the signing key with a fixed label, so it is used for nothing else.
    """
    key = hmac_digest(secret.encode("utf-8"), b"gatherx:email-link-key:v1", "sha256")
    mac = hmac_digest(key, f"{purpose}:{token_id}".encode(), "sha256")
    return urlsafe_b64encode(mac).rstrip(b"=").decode("ascii")


def issue_email_token(
    session: Session,
    user_id: UUID,
    purpose: EmailPurpose,
    secret: str,
    now: datetime,
    request_id: str,
) -> None:
    """Store a new token (hash only), supersede older unused ones, queue its email."""
    repository.expire_email_tokens(session, user_id, purpose, now)
    token_id = uuid4()
    repository.add_email_token(
        session,
        EmailToken(
            id=token_id,
            user_id=user_id,
            purpose=purpose,
            token_hash=_digest(_email_link_token(secret, token_id, purpose)),
            expires_at=now + EMAIL_LIFETIMES[purpose],
        ),
    )
    enqueue_email(session, user_id, token_id, purpose, request_id)


def _email_message(
    recipient: str, purpose: EmailPurpose, token_id: UUID, link: str
) -> EmailMessage:
    settings = get_settings()
    message = EmailMessage()
    message["To"] = recipient
    message["From"] = settings.mail_from
    host = urlsplit(settings.web_origin).hostname or "gatherx.localhost"
    message["Message-ID"] = f"<{token_id}.{purpose}@{host}>"
    if purpose == "verify_email":
        message["Subject"] = "Verify your GatherX email"
        body = (
            "Confirm this email address for your GatherX account:\n\n"
            f"{link}\n\nThe link works once and expires in 24 hours. "
            "If you did not sign up, ignore this email."
        )
    else:
        message["Subject"] = "Reset your GatherX password"
        body = (
            "Choose a new password for your GatherX account:\n\n"
            f"{link}\n\nThe link works once and expires in 1 hour. Resetting signs you out "
            "everywhere. If you did not ask for this, ignore this email."
        )
    message.set_content(body)
    return message


def deliver_email(token_id: UUID, secret: str) -> None:
    """Outbox consumer: send the email for a token that is still usable, outside a transaction."""
    with Session(get_engine()) as session, session.begin():
        token = repository.get_email_token(session, token_id)
        if token is None or token.used_at is not None or token.expires_at <= datetime.now(UTC):
            return
        purpose = cast(EmailPurpose, token.purpose)
        recipient = users.mail_recipient(
            session, token.user_id, unverified_only=purpose == "verify_email"
        )
        if recipient is None:
            return
    raw = _email_link_token(secret, token_id, purpose)
    link = f"{get_settings().web_origin}/{_EMAIL_PAGES[purpose]}#token={raw}"
    smtp.send(_email_message(recipient, purpose, token_id, link))
