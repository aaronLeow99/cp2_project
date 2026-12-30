"""The email-link key is derived with its own context label, never JWT_SECRET used directly."""

import re
from base64 import urlsafe_b64encode
from hmac import digest
from uuid import UUID, uuid4

from gatherx.modules.auth import service

SECRET = "x" * 48
TOKEN_ID = UUID("00000000-0000-4000-8000-000000000001")


def _b64(raw: bytes) -> str:
    return urlsafe_b64encode(raw).rstrip(b"=").decode()


def test_key_is_hmac_of_the_secret_with_a_dedicated_label() -> None:
    assert service.EMAIL_LINK_KEY_LABEL == b"gatherx:email-link-key:v1"
    key = service._email_link_key(SECRET)
    assert key == digest(SECRET.encode(), b"gatherx:email-link-key:v1", "sha256")
    assert key != SECRET.encode()
    assert len(key) == 32


def test_link_token_is_signed_with_the_derived_key_not_the_secret() -> None:
    token = service._email_link_token(SECRET, TOKEN_ID, "verify_email")
    message = f"verify_email:{TOKEN_ID}".encode()
    derived = digest(service._email_link_key(SECRET), message, "sha256")
    assert token == _b64(derived)
    # Using JWT_SECRET itself as the HMAC key gives a different value.
    assert token != _b64(digest(SECRET.encode(), message, "sha256"))
    assert re.fullmatch(r"[A-Za-z0-9_-]{43}", token)


def test_token_depends_on_purpose_id_and_secret() -> None:
    base = service._email_link_token(SECRET, TOKEN_ID, "verify_email")
    assert base == service._email_link_token(SECRET, TOKEN_ID, "verify_email")
    assert base != service._email_link_token(SECRET, TOKEN_ID, "reset_password")
    assert base != service._email_link_token(SECRET, uuid4(), "verify_email")
    assert base != service._email_link_token("y" * 48, TOKEN_ID, "verify_email")
