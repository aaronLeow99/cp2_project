"""Plain SMTP delivery to the configured host (Mailpit in development and CI).

No authentication, TLS or relay: production SMTP is chosen in T-W8.06. Messages are never logged.
"""

import smtplib
from email.message import EmailMessage

from gatherx.core.config import get_settings

_TIMEOUT_SECONDS = 3


class MailError(Exception):
    """Delivery failed; the outbox retries with backoff."""


def send(message: EmailMessage) -> None:
    settings = get_settings()
    if message["From"] is None:
        message["From"] = settings.mail_from
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=_TIMEOUT_SECONDS) as smtp:
            smtp.send_message(message)
    except (smtplib.SMTPException, OSError) as exc:
        raise MailError(type(exc).__name__) from None
