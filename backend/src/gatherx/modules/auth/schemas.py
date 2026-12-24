import re
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    model_validator,
)

from gatherx.modules.users.schemas import Locale

NewPassword = Annotated[SecretStr, Field(min_length=12, max_length=128)]


def _normalise_email(value: str) -> str:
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


Email = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=254), AfterValidator(_normalise_email)
]


class EmailAddress(BaseModel):
    email: Email


class Credentials(BaseModel):
    """Sign in with exactly one of `email` or `username` (T-W1.06); Android sends `email`.

    A username is only looked up (trimmed, lowercased), never format-checked, so a malformed one
    answers the same 401 as a wrong one.
    """

    email: Email | None = None
    username: (
        Annotated[
            str,
            StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=64),
        ]
        | None
    ) = None
    password: Annotated[SecretStr, Field(min_length=1, max_length=128)]

    @model_validator(mode="after")
    def one_identifier(self) -> Self:
        if (self.email is None) == (self.username is None):
            raise ValueError("Send exactly one of email or username")
        return self


class Registration(EmailAddress):
    password: NewPassword
    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
    ]
    # The language of the page the person signed up in; the first emails use it.
    locale: Locale | None = None


class RegistrationAccepted(BaseModel):
    status: Literal["accepted"] = "accepted"


class EmailLinkToken(BaseModel):
    """The secret from a verification or reset link (sent in the body, never in a URL)."""

    token: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class PasswordReset(EmailLinkToken):
    password: NewPassword


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: Annotated[SecretStr, Field(min_length=1, max_length=128)]
    new_password: NewPassword
    device_id: UUID | None = Field(
        default=None,
        description="This device's push registration. Push stops on every other device.",
    )


class RefreshRequest(BaseModel):
    refresh_token: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: Literal[900] = 900
