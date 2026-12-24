"""SMTP delivery through the configured relay or the local Mailpit inbox."""

import smtplib
import ssl
from email.message import EmailMessage

from gatherx.core.config import get_settings

_TIMEOUT_SECONDS = 3


class MailError(Exception):
    """Delivery failed; the outbox retries with backoff."""


def send(message: EmailMessage) -> None:
    settings = get_settings()
    user = settings.smtp_user
    password = settings.smtp_password
    use_tls = settings.smtp_starttls
    if settings.app_env == "production" or user is not None or password is not None:
        if not use_tls or not user or password is None or not password.get_secret_value():
            raise MailError("SMTP authentication requires STARTTLS and both credentials")
    if message["From"] is None:
        message["From"] = settings.mail_from
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=_TIMEOUT_SECONDS) as smtp:
            if use_tls:
                smtp.starttls(context=ssl.create_default_context())
            if user is not None and password is not None:
                smtp.login(user, password.get_secret_value())
            smtp.send_message(message)
    except (smtplib.SMTPException, OSError) as exc:
        raise MailError(type(exc).__name__) from None
