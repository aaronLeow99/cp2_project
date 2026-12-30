from hashlib import sha256
from hmac import compare_digest, digest
from secrets import token_urlsafe

from fastapi import Request, Response
from starlette.requests import HTTPConnection

from gatherx.core.config import get_settings
from gatherx.core.errors import ApiError

ACCESS_COOKIE = "__Host-gatherx-access"
REFRESH_COOKIE = "__Host-gatherx-refresh"
CSRF_COOKIE = "__Host-gatherx-csrf"
CLIENT_HEADER = "X-GatherX-Client"
CSRF_HEADER = "X-CSRF-Token"
_REFRESH_SECONDS = 30 * 24 * 60 * 60


class BrowserRequestDenied(ApiError):
    status = 403
    code = "PERMISSION_DENIED"
    message = "Browser request verification failed"


def check_origin(request: HTTPConnection, *, required: bool = True) -> None:
    origin = request.headers.get("origin")
    if origin is None and not required:
        return
    if origin != get_settings().web_origin:
        raise BrowserRequestDenied


def _csrf_signature(nonce: str, refresh_token: str, secret: str) -> str:
    binding = sha256(refresh_token.encode()).hexdigest()
    message = f"gatherx:csrf:{nonce}:{binding}".encode()
    return digest(secret.encode(), message, "sha256").hex()


def require_csrf(request: Request, secret: str) -> None:
    check_origin(request)
    cookie = request.cookies.get(CSRF_COOKIE, "")
    supplied = request.headers.get(CSRF_HEADER, "")
    if not supplied or not compare_digest(cookie.encode(), supplied.encode()):
        raise BrowserRequestDenied
    nonce, _, signature = cookie.partition(".")
    refresh = request.cookies.get(REFRESH_COOKIE, "")
    if not nonce or not compare_digest(
        signature.encode(), _csrf_signature(nonce, refresh, secret).encode()
    ):
        raise BrowserRequestDenied


def set_csrf(response: Response, refresh_token: str, secret: str) -> None:
    nonce = token_urlsafe(24)
    signature = _csrf_signature(nonce, refresh_token, secret)
    response.set_cookie(
        CSRF_COOKIE, f"{nonce}.{signature}", max_age=_REFRESH_SECONDS, secure=True, samesite="lax"
    )


def set_session(
    response: Response, access_token: str, refresh_token: str, expires_in: int, secret: str
) -> None:
    response.set_cookie(
        ACCESS_COOKIE, access_token, max_age=expires_in, secure=True, httponly=True, samesite="lax"
    )
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        max_age=_REFRESH_SECONDS,
        secure=True,
        httponly=True,
        samesite="lax",
    )
    set_csrf(response, refresh_token, secret)


def clear_session(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, secure=True, httponly=True, samesite="lax")
    response.delete_cookie(REFRESH_COOKIE, secure=True, httponly=True, samesite="lax")
    response.delete_cookie(CSRF_COOKIE, secure=True, samesite="lax")
