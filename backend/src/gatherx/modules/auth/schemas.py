import re
from typing import Annotated, Literal

from pydantic import BaseModel, Field, SecretStr, StringConstraints, field_validator

NewPassword = Annotated[SecretStr, Field(min_length=12, max_length=128)]


class EmailAddress(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]

    @field_validator("email")
    @classmethod
    def normalise_email(cls, value: str) -> str:
        dot_atom = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
        label = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
        local, separator, domain = value.partition("@")
        if (
            not separator
            or not re.fullmatch(rf"{dot_atom}(?:\.{dot_atom})*", local)
            or len(local) > 64
            or not re.fullmatch(rf"(?:{label}\.)+{label}", domain)
        ):
            raise ValueError("Invalid email address")
        return value.lower()


class Credentials(EmailAddress):
    password: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class Registration(Credentials):
    password: NewPassword
    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
    ]


class RegistrationAccepted(BaseModel):
    status: Literal["accepted"] = "accepted"


class EmailLinkToken(BaseModel):
    """The secret from a verification or reset link (sent in the body, never in a URL)."""

    token: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class PasswordReset(EmailLinkToken):
    password: NewPassword


class RefreshRequest(BaseModel):
    refresh_token: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: Literal[900] = 900
