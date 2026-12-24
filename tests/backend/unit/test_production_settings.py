import smtplib
import ssl
from email.message import EmailMessage
from unittest.mock import ANY, MagicMock, call

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from gatherx import main
from gatherx.core.config import Settings, get_settings
from gatherx.integrations import smtp


def _transport(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> MagicMock:
    monkeypatch.setattr(smtp, "get_settings", lambda: settings)
    connection = MagicMock()
    monkeypatch.setattr(smtplib, "SMTP", connection)
    return connection


def test_production_mail_negotiates_verified_tls_before_login(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        app_env="production",
        smtp_host="relay.example.test",
        smtp_port=587,
        smtp_starttls=True,
        smtp_user="relay-account",
        smtp_password=SecretStr("test-password"),
        mail_from="GatherX <sender@example.test>",
    )
    connection = _transport(monkeypatch, settings)
    message = EmailMessage()
    message.set_content("Mail")

    smtp.send(message)

    connection.assert_called_once_with("relay.example.test", 587, timeout=3)
    relay = connection.return_value.__enter__.return_value
    assert relay.method_calls == [
        call.starttls(context=ANY),
        call.login("relay-account", "test-password"),
        call.send_message(message),
    ]
    context = relay.starttls.call_args.kwargs["context"]
    assert context.check_hostname
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert str(message["From"]) == "GatherX <sender@example.test>"


def test_production_mail_never_logs_in_after_tls_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connection = _transport(
        monkeypatch,
        Settings(
            app_env="production",
            smtp_starttls=True,
            smtp_user="relay-account",
            smtp_password=SecretStr("test-password"),
        ),
    )
    relay = connection.return_value.__enter__.return_value
    relay.starttls.side_effect = smtplib.SMTPNotSupportedError("TLS unavailable")

    with pytest.raises(smtp.MailError, match="SMTPNotSupportedError"):
        smtp.send(EmailMessage())
    relay.login.assert_not_called()
    relay.send_message.assert_not_called()


@pytest.mark.parametrize(
    ("tls", "user", "password"),
    [
        (False, "relay-account", SecretStr("test-password")),
        (True, "relay-account", None),
        (True, "", SecretStr("test-password")),
        (True, "relay-account", SecretStr("")),
        (True, "", SecretStr("")),
        (True, None, None),
    ],
)
def test_production_mail_rejects_insecure_or_incomplete_configuration(
    monkeypatch: pytest.MonkeyPatch,
    tls: bool,
    user: str | None,
    password: SecretStr | None,
) -> None:
    connection = _transport(
        monkeypatch,
        Settings(
            app_env="production",
            smtp_starttls=tls,
            smtp_user=user,
            smtp_password=password,
        ),
    )

    with pytest.raises(smtp.MailError, match="requires STARTTLS and both credentials"):
        smtp.send(EmailMessage())
    connection.assert_not_called()


@pytest.mark.parametrize(
    ("user", "password"),
    [(None, None), ("", SecretStr("")), ("", None), (None, SecretStr(""))],
)
def test_development_mailpit_treats_blank_credentials_as_unset(
    monkeypatch: pytest.MonkeyPatch,
    user: str | None,
    password: SecretStr | None,
) -> None:
    settings = Settings(
        app_env="development",
        smtp_host="127.0.0.1",
        smtp_port=1025,
        smtp_starttls=False,
        smtp_user=user,
        smtp_password=password,
    )
    connection = _transport(monkeypatch, settings)
    message = EmailMessage()

    smtp.send(message)

    connection.assert_called_once_with("127.0.0.1", 1025, timeout=3)
    assert connection.return_value.__enter__.return_value.method_calls == [
        call.send_message(message)
    ]


@pytest.mark.parametrize(
    ("tls", "user", "password"),
    [
        (False, "relay-account", SecretStr("test-password")),
        (True, "relay-account", SecretStr("")),
        (True, "", SecretStr("test-password")),
    ],
)
def test_development_mail_rejects_partial_or_unencrypted_auth(
    monkeypatch: pytest.MonkeyPatch,
    tls: bool,
    user: str,
    password: SecretStr,
) -> None:
    connection = _transport(
        monkeypatch,
        Settings(
            app_env="development",
            smtp_starttls=tls,
            smtp_user=user,
            smtp_password=password,
        ),
    )

    with pytest.raises(smtp.MailError, match="requires STARTTLS and both credentials"):
        smtp.send(EmailMessage())
    connection.assert_not_called()


@pytest.mark.parametrize(("environment", "status"), [("production", 404), ("development", 200)])
def test_public_docs_depend_on_environment(
    monkeypatch: pytest.MonkeyPatch, environment: str, status: int
) -> None:
    monkeypatch.setenv("APP_ENV", environment)
    get_settings.cache_clear()
    try:
        with TestClient(main._create_app()) as client:
            for path in ("/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"):
                assert client.get(path).status_code == status, path
    finally:
        get_settings.cache_clear()
