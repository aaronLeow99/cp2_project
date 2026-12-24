"""Additional INV-30 tests: all auth routes, refresh reuse, and missed Redis logout signal."""

from __future__ import annotations

import os
import re
from collections.abc import Iterator
from dataclasses import dataclass
from secrets import token_urlsafe
from time import monotonic
from uuid import UUID, uuid4

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from gatherx.core.config import get_settings
from gatherx.core.security import decode_access_session
from gatherx.integrations import realtime
from gatherx.main import app
from gatherx.modules.auth.schemas import TokenPair

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Requires PostgreSQL and Redis",
    ),
]

ORIGIN = "https://gatherx.test"
AUTH = "/api/v1/auth"
TICKETS = "/api/v1/ws-tickets"
ME = "/api/v1/users/me"


@dataclass(frozen=True)
class Account:
    client: TestClient
    credentials: dict[str, str]
    pair: TokenPair
    user_id: UUID
    secret: str

    def login(self) -> TokenPair:
        response = self.client.post(f"{AUTH}/login", json=self.credentials)
        assert response.status_code == 200
        return TokenPair.model_validate(response.json())

    def ticket(self, pair: TokenPair | None = None) -> str:
        tokens = pair or self.pair
        response = self.client.post(
            TICKETS,
            headers=_headers(tokens),
            json={"refresh_token": tokens.refresh_token},
        )
        assert response.status_code == 201
        return str(response.json()["ticket"])


def _headers(pair: TokenPair) -> dict[str, str]:
    return {"Authorization": f"Bearer {pair.access_token}"}


@pytest.fixture
def account(monkeypatch: pytest.MonkeyPatch) -> Iterator[Account]:
    secret = token_urlsafe(48)
    monkeypatch.setenv("JWT_SECRET", secret)
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    get_settings.cache_clear()
    credentials = {"email": f"{uuid4().hex}@example.test", "password": token_urlsafe(24)}
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            assert (
                client.post(
                    f"{AUTH}/register", json={**credentials, "display_name": "Inv30 Hardening"}
                ).status_code
                == 202
            )
            login = client.post(f"{AUTH}/login", json=credentials)
            assert login.status_code == 200
            pair = TokenPair.model_validate(login.json())
            access = decode_access_session(pair.access_token, secret)
            assert access.family_id is not None
            yield Account(client, credentials, pair, access.user_id, secret)
    finally:
        get_settings.cache_clear()


def _walk_api_routes(routes: object, prefix: str = "") -> Iterator[tuple[str, APIRoute]]:
    for route in routes:  # type: ignore[attr-defined]
        if isinstance(route, APIRoute):
            yield prefix + route.path, route
        elif hasattr(route, "original_router"):
            inc_prefix = getattr(getattr(route, "include_context", None), "prefix", "")
            yield from _walk_api_routes(route.original_router.routes, prefix + inc_prefix)


def _dependency_names(dependant: object) -> set[str]:
    names: set[str] = set()
    call = getattr(dependant, "call", None)
    if call is not None:
        names.add(getattr(call, "__name__", ""))
    for sub in getattr(dependant, "dependencies", ()):
        names |= _dependency_names(sub)
    return names


def _materialize_path(template: str) -> str:
    def replace(match: re.Match[str]) -> str:
        name = match.group(1)
        if name == "kind":
            return "avatar"
        if name == "username":
            return "inv30_missing_user"
        if name == "slug":
            return "inv30-missing-slug"
        return str(uuid4())

    return re.sub(r"\{([^}]+)\}", replace, template)


def _all_token_checked_routes() -> list[tuple[str, str]]:
    """Every HTTP route that validates an access token (`require_access`, which `require_user_id`
    uses, `optional_user_id`, or `/api/v1/ws-tickets`)."""
    routes: list[tuple[str, str]] = []
    for full_path, route in _walk_api_routes(app.routes):
        deps = _dependency_names(route.dependant)
        if "require_access" in deps or "optional_user_id" in deps or full_path == TICKETS:
            for method in sorted((route.methods or set()) - {"HEAD", "OPTIONS"}):
                routes.append((method, full_path))
    return sorted(routes)


def test_inv30_every_authenticated_route_rejects_revoked_token(account: Account) -> None:
    """INV-30: traverse every HTTP route accepting an access token and assert 401 after logout."""
    routes = _all_token_checked_routes()
    # Guard against FastAPI route-walking regressions silently testing 0 routes.
    assert len(routes) >= 65, f"Unexpectedly few token-checked routes: {len(routes)}"

    assert (
        account.client.post(
            f"{AUTH}/logout", json={"refresh_token": account.pair.refresh_token}
        ).status_code
        == 204
    )

    revoked_headers = _headers(account.pair)
    failures: list[tuple[str, str, int, str]] = []
    for method, template in routes:
        path = _materialize_path(template)
        kwargs: dict[str, object] = {"headers": revoked_headers}
        if template == TICKETS:
            kwargs["json"] = {"refresh_token": account.pair.refresh_token}
        elif (
            template in ("/api/v1/users/me/avatar", "/api/v1/users/me/banner") and method == "POST"
        ):
            kwargs["files"] = {"file": ("empty.png", b"not-reached", "image/png")}
        response = account.client.request(method, path, **kwargs)  # type: ignore[arg-type]
        if (
            response.status_code != 401
            or response.json().get("error", {}).get("code") != "AUTH_REQUIRED"
        ):
            failures.append((method, template, response.status_code, response.text[:200]))

    assert failures == [], f"Routes did not immediately reject revoked token with 401: {failures}"


def test_inv30_refresh_token_reuse_revokes_access_token_and_closes_socket(
    account: Account,
) -> None:
    """INV-30: replaying a rotated refresh token revokes the family's access tokens and socket."""
    client = account.client
    independent = account.login()
    old = account.pair

    rotated_resp = client.post(f"{AUTH}/refresh", json={"refresh_token": old.refresh_token})
    assert rotated_resp.status_code == 200
    rotated = TokenPair.model_validate(rotated_resp.json())

    ticket = account.ticket(rotated)
    with client.websocket_connect(f"/ws/me?ticket={ticket}") as socket:
        socket.send_text("ping")
        assert socket.receive_json() == {"type": "pong"}

        # Replay the already-rotated refresh token -> family revoked immediately.
        reused = client.post(f"{AUTH}/refresh", json={"refresh_token": old.refresh_token})
        assert reused.status_code == 401

        with pytest.raises(WebSocketDisconnect) as caught:
            socket.receive_json()
        assert caught.value.code == 1008

    for headers in (_headers(old), _headers(rotated)):
        denied = client.get(ME, headers=headers)
        assert denied.status_code == 401
        assert denied.json()["error"]["code"] == "AUTH_REQUIRED"
    assert (
        client.post(f"{AUTH}/refresh", json={"refresh_token": rotated.refresh_token}).status_code
        == 401
    )
    assert client.get(ME, headers=_headers(independent)).status_code == 200


def test_inv30_missed_redis_signal_disconnects_socket_on_idle_recheck(
    account: Account, monkeypatch: pytest.MonkeyPatch
) -> None:
    """INV-30: if the Redis logout signal is lost, `/ws/me` still closes on the 5s idle recheck."""
    client = account.client
    ticket = account.ticket()

    # Simulate a dropped Redis control publish so only the Hub's 5-second idle DB recheck runs.
    monkeypatch.setattr(realtime, "signal_logout", lambda *_args, **_kwargs: None)

    with client.websocket_connect(f"/ws/me?ticket={ticket}") as socket:
        socket.send_text("ping")
        assert socket.receive_json() == {"type": "pong"}

        started = monotonic()
        assert (
            client.post(
                f"{AUTH}/logout", json={"refresh_token": account.pair.refresh_token}
            ).status_code
            == 204
        )
        # Do not send any frames; wait for the Hub's periodic 5s idle session recheck to close.
        with pytest.raises(WebSocketDisconnect) as caught:
            socket.receive_json()
        elapsed = monotonic() - started
        assert caught.value.code == 1008
        assert elapsed < 12.0, f"Idle recheck took too long: {elapsed:.2f}s"
