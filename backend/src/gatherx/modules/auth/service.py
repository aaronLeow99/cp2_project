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
from pydantic import SecretStr
from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import (
    AccessSession,
    AuthUnavailable,
    InvalidCredentials,
    issue_access_token,
)
from gatherx.integrations import realtime, smtp, task_queue
from gatherx.modules.auth import repository
from gatherx.modules.auth.exceptions import InvalidEmailToken, RateLimited, WrongPassword
from gatherx.modules.auth.models import EmailToken, RefreshToken
from gatherx.modules.auth.schemas import (
    Credentials,
    PasswordChange,
    PasswordReset,
    Registration,
    TokenPair,
)
from gatherx.modules.users import service as users
from gatherx.outbox.repository import enqueue_email

_PASSWORDS = PasswordHash.recommended()
_REFRESH_LIFETIME = timedelta(days=30)
_TOKEN_RETENTION = timedelta(days=7)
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


LimitedAction = Literal["login", "register", "resend", "forgot", "current_password"]
# (attempts, window in seconds) per email address or account. Mail-sending actions are the
# strictest.
_LIMITS: dict[LimitedAction, tuple[int, int]] = {
    "login": (10, 60),
    "register": (5, 60),
    "resend": (3, 900),
    "forgot": (3, 900),
    # Changing the password and deleting the account ask for the same secret: one budget.
    "current_password": (5, 900),
}


def _attempts_key(action: LimitedAction, subject: str) -> str:
    return f"gatherx:auth:{action}:{_digest(subject)}"


def limit_attempt(redis: Redis, action: LimitedAction, subject: str) -> None:
    limit, window = _LIMITS[action]
    try:
        count = cast(int, redis.eval(_RATE_LIMIT, 1, _attempts_key(action, subject), window))
    except RedisError as exc:
        raise AuthUnavailable from exc
    if count > limit:
        raise RateLimited


def clear_attempts(redis: Redis, action: LimitedAction, subject: str) -> None:
    """The secret was right: the next mistake starts a new count."""
    try:
        redis.delete(_attempts_key(action, subject))
    except RedisError as exc:
        raise AuthUnavailable from exc


def verified_password_hash(session: Session, user_id: UUID, password: SecretStr) -> str:
    """The stored hash, if this is the account's password. Raises WrongPassword otherwise.

    The hash is for a second look under the account lock: the password may change in between."""
    with session.begin():
        account = users.read_credentials(session, user_id=user_id)
    if account is None:
        raise InvalidCredentials
    if not _PASSWORDS.verify(password.get_secret_value(), account.password_hash):
        raise WrongPassword
    return account.password_hash


def register(session: Session, data: Registration, secret: str, request_id: str) -> None:
    password_hash = _PASSWORDS.hash(data.password.get_secret_value())
    with session.begin():
        user_id = users.create_account(
            session, data.email, password_hash, data.display_name, data.locale
        )
        if user_id is None:
            return
        issue_email_token(session, user_id, "verify_email", secret, datetime.now(UTC), request_id)
    task_queue.kick_email(request_id)


def resend_verification(session: Session, email: str, secret: str, request_id: str) -> None:
    """Same outcome for every address: mail goes only to an active, unverified account."""
    with session.begin():
        account = users.read_credentials(session, email)
        if account is None or not account.active or account.email_verified:
            return
        issue_email_token(
            session, account.id, "verify_email", secret, datetime.now(UTC), request_id
        )
    task_queue.kick_email(request_id)


def forgot_password(session: Session, email: str, secret: str, request_id: str) -> None:
    """Same outcome for every address: a reset link goes only to an active account."""
    with session.begin():
        account = users.read_credentials(session, email)
        if account is None or not account.active:
            return
        issue_email_token(
            session, account.id, "reset_password", secret, datetime.now(UTC), request_id
        )
    task_queue.kick_email(request_id)


def purge_expired_tokens(session: Session, now: datetime) -> int:
    total = 0
    while True:
        with session.begin():
            removed = repository.purge_expired_token_batch(session, now - _TOKEN_RETENTION, 1000)
        if not removed:
            return total
        total += removed


def verify_email(session: Session, raw_token: str) -> None:
    now = datetime.now(UTC)
    with session.begin():
        user_id = repository.consume_email_token(session, _digest(raw_token), "verify_email", now)
        if user_id is None or not users.mark_email_verified(session, user_id, now):
            raise InvalidEmailToken
        repository.expire_email_tokens(session, user_id, "verify_email", now)


def reset_password(session: Session, data: PasswordReset, request_id: str) -> None:
    """Replace the password and revoke all sessions and push devices in one transaction."""
    password_hash = _PASSWORDS.hash(data.password.get_secret_value())
    now = datetime.now(UTC)
    with session.begin():
        token_hash = _digest(data.token.get_secret_value())
        user_id = repository.consume_email_token(session, token_hash, "reset_password", now)
        if user_id is None or not users.set_password_hash(session, user_id, password_hash, now):
            raise InvalidEmailToken
        users.revoke_other_devices(session, user_id, now, keep=None)
        repository.expire_email_tokens(session, user_id, "reset_password", now)
        families = revoke_all_sessions(session, user_id, now)
    signal_revoked(families, request_id)


def change_password(
    session: Session, access: AccessSession, data: PasswordChange, request_id: str
) -> None:
    """Replace the password, keep this login and end every other one at once (INV-30)."""
    if access.family_id is None:
        # A token issued before logins were tracked cannot say which one to keep. Refreshing
        # gives the client one that can.
        raise InvalidCredentials
    verified = verified_password_hash(session, access.user_id, data.current_password)
    password_hash = _PASSWORDS.hash(data.new_password.get_secret_value())
    now = datetime.now(UTC)
    with session.begin():
        # Locks the account. Another request may have changed the password since the check.
        if not users.allows_session_issue(session, access.user_id, verified):
            raise WrongPassword
        users.set_password_hash(session, access.user_id, password_hash, now)
        users.revoke_other_devices(session, access.user_id, now, keep=data.device_id)
        repository.expire_email_tokens(session, access.user_id, "reset_password", now)
        families = revoke_all_sessions(session, access.user_id, now, keep=access.family_id)
    signal_revoked(families, request_id)


def revoke_all_sessions(
    session: Session, user_id: UUID, now: datetime, *, keep: UUID | None = None
) -> set[UUID]:
    """Revoke credentials, except the login `keep`, in the caller's account transaction."""
    users.disable_legacy_access(session, user_id)
    return repository.revoke_user_sessions(session, user_id, now, keep=keep)


def deactivate_account(session: Session, user_id: UUID, request_id: str) -> bool:
    """Disable an active account and revoke sessions and push registrations."""
    with session.begin():
        now = datetime.now(UTC)
        if not users.disable_account(session, user_id, now):
            return False
        families = revoke_all_sessions(session, user_id, now)
    signal_revoked(families, request_id)
    return True


def forget_tokens(session: Session, user_id: UUID) -> None:
    """Delete the tokens of a deleted account. They stopped working when it was deleted."""
    repository.delete_email_tokens(session, user_id)
    repository.delete_refresh_tokens(session, user_id)


def signal_revoked(families: set[UUID], request_id: str) -> None:
    """Close the open sockets of these logins, after the transaction that ended them."""
    for family in families:
        realtime.signal_logout(family, request_id)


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
    access_token = issue_access_token(user_id, secret, now, family_id=family_id)
    repository.add_refresh_token(session, token)
    return token, TokenPair(access_token=access_token, refresh_token=raw_token)


def login_limit_key(session: Session, data: Credentials) -> str:
    """Rate-limit key: the account when the identifier resolves, so alternating email and
    username shares one budget; otherwise what was typed."""
    with session.begin():
        account = users.read_credentials(session, data.email, username=data.username)
    if account is not None:
        return f"account:{account.id}"
    return f"email:{data.email}" if data.email is not None else f"username:{data.username}"


def login(session: Session, data: Credentials, secret: str) -> TokenPair:
    with session.begin():
        user = users.read_credentials(session, data.email, username=data.username)
    digest = user.password_hash if user is not None else _dummy_password_hash()
    if not _PASSWORDS.verify(data.password.get_secret_value(), digest) or user is None:
        raise InvalidCredentials
    with session.begin():
        if not users.allows_session_issue(session, user.id, digest):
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


def refresh(session: Session, raw_token: str, secret: str, request_id: str) -> TokenPair:
    pair = None
    revoked_family = None
    with session.begin():
        locked = _lock_refresh_session(session, raw_token)
        if locked is None:
            raise InvalidCredentials
        user_id, active, previous = locked
        now = datetime.now(UTC)
        if previous.replaced_by_id is not None:
            revoked_family = previous.family_id
            repository.revoke_family(session, revoked_family, now)
            users.disable_legacy_access(session, user_id)
        elif previous.revoked_at is None and previous.expires_at > now and active:
            replacement, pair = _issue_pair(session, user_id, previous.family_id, secret, now)
            previous.revoked_at = now
            previous.replaced_by_id = replacement.id

    if revoked_family is not None:
        realtime.signal_logout(revoked_family, request_id)
    if pair is None:
        raise InvalidCredentials
    return pair


def logout(session: Session, raw_token: str) -> UUID | None:
    with session.begin():
        locked = _lock_refresh_session(session, raw_token)
        if locked is None:
            return None
        user_id, _, token = locked
        family_id = token.family_id
        repository.revoke_family(session, family_id, datetime.now(UTC))
        users.disable_legacy_access(session, user_id)
        return family_id


def live_websocket_families(
    session: Session, families: set[UUID], now: datetime
) -> dict[UUID, datetime]:
    return repository.live_families(session, families, users.active_account_ids(), now)


def require_access_session(session: Session, access: AccessSession) -> None:
    if access.family_id is None:
        # A pre-deploy token cannot identify its session. On the first revocation
        # refuse the account's remaining unbound tokens and let live sessions refresh.
        allowed = users.permits_legacy_access(session, access.user_id)
    else:
        allowed = access.family_id in repository.live_families(
            session, {access.family_id}, users.active_account_ids(access.user_id), datetime.now(UTC)
        )
    if not allowed:
        raise InvalidCredentials


def websocket_family(session: Session, access: AccessSession, refresh_token: str) -> UUID:
    token = repository.get_refresh_token(session, _digest(refresh_token))
    if (
        token is None
        or token.user_id != access.user_id
        or (access.family_id is not None and token.family_id != access.family_id)
        or token.revoked_at is not None
        or token.expires_at <= datetime.now(UTC)
    ):
        raise InvalidCredentials
    require_access_session(session, access)
    return token.family_id


# Context label for the email-link key: domain separation from the JWT signing use of the secret.
EMAIL_LINK_KEY_LABEL = b"gatherx:email-link-key:v1"


def _email_link_key(secret: str) -> bytes:
    """A key only for email links, derived as HMAC-SHA256(secret, label); the secret is never
    used directly to sign a link."""
    return hmac_digest(secret.encode("utf-8"), EMAIL_LINK_KEY_LABEL, "sha256")


def _email_link_token(secret: str, token_id: UUID, purpose: str) -> str:
    """The secret in an email link, rebuilt from the token id at send time (never stored)."""
    mac = hmac_digest(_email_link_key(secret), f"{purpose}:{token_id}".encode(), "sha256")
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
