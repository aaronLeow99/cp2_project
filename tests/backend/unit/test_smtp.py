import smtplib
from email.message import EmailMessage
from types import TracebackType
from typing import Self

import pytest

from gatherx.core.config import get_settings
from gatherx.integrations import smtp


class FakeSmtp:
    """Records what the adapter does. It has no login or starttls: calling either would fail."""

    sessions: list["FakeSmtp"] = []
    fail: Exception | None = None

    def __init__(self, host: str, port: int, timeout: float) -> None:
        if FakeSmtp.fail is not None:
            raise FakeSmtp.fail
        self.address = (host, port, timeout)
        self.messages: list[EmailMessage] = []
        FakeSmtp.sessions.append(self)

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        return None

    def send_message(self, message: EmailMessage) -> None:
        self.messages.append(message)


@pytest.fixture(autouse=True)
def fake_smtp(monkeypatch: pytest.MonkeyPatch) -> None:
    FakeSmtp.sessions = []
    FakeSmtp.fail = None
    monkeypatch.setattr(smtplib, "SMTP", FakeSmtp)


def _message() -> EmailMessage:
    message = EmailMessage()
    message["To"] = "someone@example.com"
    message["Subject"] = "Hello"
    message.set_content("Body")
    return message


def test_sends_to_the_configured_capture_host_without_auth_or_tls() -> None:
    smtp.send(_message())
    [session] = FakeSmtp.sessions
    settings = get_settings()
    assert session.address == (settings.smtp_host, settings.smtp_port, 3)
    [sent] = session.messages
    assert sent["From"] == settings.mail_from


def test_defaults_point_at_local_mailpit() -> None:
    defaults = type(get_settings()).model_fields
    assert defaults["smtp_host"].default == "127.0.0.1"
    assert defaults["smtp_port"].default == 1025


@pytest.mark.parametrize(
    "error", [ConnectionRefusedError(), TimeoutError(), smtplib.SMTPServerDisconnected("x")]
)
def test_failures_become_retryable_mail_errors(error: Exception) -> None:
    FakeSmtp.fail = error
    with pytest.raises(smtp.MailError) as raised:
        smtp.send(_message())
    assert str(raised.value) == type(error).__name__
