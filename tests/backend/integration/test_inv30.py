import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from threading import Barrier
from time import monotonic, sleep
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session
from starlette.websockets import WebSocketDisconnect

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.redis_client import get_redis
from gatherx.core.security import decode_access_session, issue_access_token
from gatherx.core.web_session import (
    ACCESS_COOKIE,
    CLIENT_HEADER,
    CSRF_COOKIE,
    CSRF_HEADER,
)
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.auth import service as auth
from gatherx.modules.auth.exceptions import WrongPassword
from gatherx.modules.auth.models import EmailToken
from gatherx.modules.auth.schemas import PasswordChange, TokenPair
from gatherx.modules.regions.models import Region
from gatherx.modules.users import service as users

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
    return {"Authorization": "Bearer " + pair.access_token}


@pytest.fixture
def account(monkeypatch: pytest.MonkeyPatch) -> Iterator[Account]:
    secret = token_urlsafe(48)
    monkeypatch.setenv("JWT_SECRET", secret)
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    get_settings.cache_clear()
    credentials = {
        "email": f"{uuid4().hex}@example.test",
        "password": token_urlsafe(24),
    }
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            assert (
                client.post(
                    f"{AUTH}/register", json={**credentials, "display_name": "Inv30"}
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


def test_inv30_revoked_family_rejects_rotation_and_preserves_other_logins(
    account: Account,
) -> None:
    client = account.client
    independent = account.login()
    old = account.pair
    rotated_response = client.post(f"{AUTH}/refresh", json={"refresh_token": old.refresh_token})
    assert rotated_response.status_code == 200
    rotated = TokenPair.model_validate(rotated_response.json())
    legacy = issue_access_token(account.user_id, account.secret, datetime.now(UTC))
    legacy_headers = {"Authorization": "Bearer " + legacy}
    assert client.get(ME, headers=legacy_headers).status_code == 200
    assert client.get(ME, headers=_headers(old)).status_code == 200

    assert (
        client.post(f"{AUTH}/logout", json={"refresh_token": old.refresh_token}).status_code == 204
    )

    for headers in (_headers(old), _headers(rotated), legacy_headers):
        denied = client.get(ME, headers=headers)
        assert denied.status_code == 401
        assert denied.json()["error"]["code"] == "AUTH_REQUIRED"
    assert client.get(ME, headers=_headers(independent)).status_code == 200
    assert (
        client.post(f"{AUTH}/refresh", json={"refresh_token": rotated.refresh_token}).status_code
        == 401
    )


def _revoke(account: Account, reason: str) -> None:
    client = account.client
    tokens = account.pair
    match reason:
        case "disabled":
            with Session(get_engine()) as session:
                assert auth.deactivate_account(session, account.user_id, "inv30-disabled")
                assert users.delivery_registrations(session, account.user_id) == []
        case "reset":
            second = account.login()
            with Session(get_engine()) as session, session.begin():
                auth.issue_email_token(
                    session,
                    account.user_id,
                    "reset_password",
                    account.secret,
                    datetime.now(UTC),
                    "inv30-reset",
                )
                token_id = session.scalars(
                    select(EmailToken.id).where(
                        EmailToken.user_id == account.user_id,
                        EmailToken.purpose == "reset_password",
                    )
                ).one()
            reset_link = auth._email_link_token(account.secret, token_id, "reset_password")
            assert (
                client.post(
                    f"{AUTH}/reset-password",
                    json={"token": reset_link, "password": token_urlsafe(24)},
                ).status_code
                == 204
            )
            assert client.get(ME, headers=_headers(second)).status_code == 401
        case "deleted":
            with Session(get_engine()) as session, session.begin():
                # What the account hosts has ended: open hosting would refuse the deletion.
                past = Range(datetime.now(UTC) - timedelta(hours=2), datetime.now(UTC))
                session.execute(
                    update(Activity)
                    .where(Activity.organiser_id == account.user_id)
                    .values(time_range=past)
                )
            body = {"password": account.credentials["password"]}
            deleted = client.request("DELETE", ME, headers=_headers(tokens), json=body)
            assert deleted.status_code == 204
            with Session(get_engine()) as session:
                assert users.delivery_registrations(session, account.user_id) == []
        case "logout":
            assert (
                client.post(
                    f"{AUTH}/logout", json={"refresh_token": tokens.refresh_token}
                ).status_code
                == 204
            )


@pytest.mark.parametrize("reason", ["disabled", "reset", "logout", "deleted"])
def test_inv30_rest_rejects_old_auth_at_each_entry(account: Account, reason: str) -> None:
    client = account.client
    tokens = account.pair
    session_headers = _headers(tokens)
    activity, seat, message = uuid4(), uuid4(), uuid4()
    root = f"/api/v1/activities/{activity}"
    endpoints = [
        ("GET", ME, None),
        ("GET", "/api/v1/chats", None),
        ("GET", f"{root}/messages", None),
        (
            "POST",
            f"{root}/messages",
            {"body": "Hello", "client_message_id": str(message)},
        ),
        ("POST", f"{root}/chat/read", {"message_id": str(message)}),
        ("PUT", f"{root}/chat/mute", {"muted_until": None}),
        (
            "POST",
            f"{root}/polls",
            {
                "client_message_id": str(message),
                "question": "When?",
                "options": ["A", "B"],
            },
        ),
        ("PUT", f"{root}/polls/{message}/vote", {"option_id": str(uuid4())}),
        ("DELETE", f"{root}/polls/{message}/vote", None),
        ("POST", f"{root}/rsvps/{seat}/remove", {"version": 1}),
        ("GET", f"{root}/rsvps", None),
        ("GET", "/api/v1/users/any_name", None),
        ("POST", "/api/v1/devices", {"expo_token": f"ExpoPushToken[{uuid4().hex}]"}),
        ("POST", TICKETS, {"refresh_token": tokens.refresh_token}),
    ]
    for method, path, body in endpoints:
        response = client.request(method, path, headers=session_headers, json=body)
        assert response.status_code not in (401, 422), (method, path, response.json())

    _revoke(account, reason)

    for method, path, body in endpoints:
        response = client.request(method, path, headers=session_headers, json=body)
        assert response.status_code == 401, (method, path, response.json())
        assert response.json()["error"]["code"] == "AUTH_REQUIRED"
    assert (
        client.post(f"{AUTH}/refresh", json={"refresh_token": tokens.refresh_token}).status_code
        == 401
    )


def _rejected_socket(client: TestClient, path: str, headers: dict[str, str] | None = None) -> None:
    with (
        pytest.raises(WebSocketDisconnect) as caught,
        client.websocket_connect(path, headers=dict(headers or {})),
    ):
        pytest.fail("Invalid credentials connected")
    assert caught.value.code == 1008


def test_inv30_native_tickets_require_same_login_and_are_single_use(
    account: Account,
) -> None:
    client = account.client
    other = account.login()
    assert (
        client.post(
            TICKETS,
            headers=_headers(account.pair),
            json={"refresh_token": other.refresh_token},
        ).status_code
        == 401
    )
    ticket = account.ticket()
    path = f"/ws/me?ticket={ticket}"
    with client.websocket_connect(path) as socket:
        socket.send_text("ping")
        assert socket.receive_json() == {"type": "pong"}
        _rejected_socket(client, path)
        _revoke(account, "logout")
        with pytest.raises(WebSocketDisconnect) as caught:
            socket.receive_json()
        assert caught.value.code == 1008

    expired = account.ticket(other)
    key = "gatherx:ws:ticket:" + sha256(expired.encode("ascii")).hexdigest()
    assert get_redis().pexpire(key, 0)
    _rejected_socket(client, f"/ws/me?ticket={expired}")


def test_inv30_browser_ticket_keeps_origin_and_cookie_checks(account: Account) -> None:
    client = account.client
    browser = {CLIENT_HEADER: "web", "Origin": ORIGIN}
    assert client.get(f"{AUTH}/csrf", headers=browser).status_code == 204
    browser[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert (
        client.post(f"{AUTH}/login", headers=browser, json=account.credentials).status_code == 204
    )
    browser[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    response = client.post(TICKETS, headers=browser)
    assert response.status_code == 201
    path = "wss://gatherx.test/ws/me?ticket=" + response.json()["ticket"]
    _rejected_socket(client, path)
    _rejected_socket(client, path, {"Origin": "https://other.test"})
    _rejected_socket(client, path.replace("gatherx.test", "other.test"), {"Origin": ORIGIN})
    prior = client.cookies[ACCESS_COOKIE]
    with client.websocket_connect(path, headers={"Origin": ORIGIN}) as socket:
        socket.send_text("ping")
        assert socket.receive_json() == {"type": "pong"}
        assert client.post(f"{AUTH}/logout", headers=browser).status_code == 204
        with pytest.raises(WebSocketDisconnect) as caught:
            socket.receive_json()
        assert caught.value.code == 1008

    client.cookies.set(ACCESS_COOKIE, prior)
    assert client.get(ME).status_code == 401


def _hosted_activity(account: Account) -> UUID:
    activity_id, venue_id = uuid4(), uuid4()
    now = datetime.now(UTC)
    with Session(get_engine()) as session, session.begin():
        area = session.scalars(select(Region.id).where(Region.code == "my-kl-city-centre")).one()
        category = session.scalars(
            select(Category.id).where(Category.code == "social-meetups")
        ).one()
        session.add(
            Venue(
                id=venue_id,
                name="Socket venue",
                address="Socket venue address",
                area_id=area,
                created_by=account.user_id,
                location="SRID=4326;POINT(0 0)",
            )
        )
        session.flush()
        session.add(
            Activity(
                id=activity_id,
                organiser_id=account.user_id,
                category_id=category,
                venue_id=venue_id,
                title="Socket fixture",
                description="",
                min_players=1,
                max_players=5,
                waitlist_capacity=2,
                fee_minor_units=0,
                status="published",
                time_range=Range(now + timedelta(hours=1), now + timedelta(hours=2)),
            )
        )
    return activity_id


@pytest.mark.parametrize("reason", ["disabled", "logout", "reset", "deleted"])
def test_inv30_both_live_sockets_close_and_pending_ticket_is_rejected(
    account: Account,
    reason: str,
) -> None:
    client = account.client
    active = account.ticket()
    pending = account.ticket()
    legacy = f"/ws/activities/{_hosted_activity(account)}"
    headers = _headers(account.pair)
    with (
        client.websocket_connect(legacy, headers=headers) as old_socket,
        client.websocket_connect(f"/ws/me?ticket={active}") as new_socket,
    ):
        _revoke(account, reason)
        for socket in (old_socket, new_socket):
            with pytest.raises(WebSocketDisconnect) as caught:
                socket.receive_json()
            assert caught.value.code == 1008
    _rejected_socket(client, f"/ws/me?ticket={pending}")
    _rejected_socket(client, legacy, headers)


def _error(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def _change_password(
    account: Account, new: str, *, current: str | None = None, **extra: str
) -> Response:
    current = current if current is not None else account.credentials["password"]
    response: Response = account.client.post(
        f"{AUTH}/change-password",
        headers=_headers(account.pair),
        json={"current_password": current, "new_password": new, **extra},
    )
    return response


def _register_push(account: Account, pair: TokenPair) -> str:
    response = account.client.post(
        "/api/v1/devices",
        headers=_headers(pair),
        json={"expo_token": f"ExpoPushToken[{uuid4().hex}]"},
    )
    assert response.status_code == 200
    return str(response.json()["id"])


def test_inv30_password_change_keeps_this_login_and_ends_every_other_one(
    account: Account,
) -> None:
    client, here, other = account.client, account.pair, account.login()
    legacy = issue_access_token(account.user_id, account.secret, datetime.now(UTC))
    pending = account.ticket(other)
    this_device = _register_push(account, here)
    _register_push(account, other)
    new = token_urlsafe(24)

    with (
        client.websocket_connect(f"/ws/me?ticket={account.ticket(here)}") as kept_socket,
        client.websocket_connect(f"/ws/me?ticket={account.ticket(other)}") as ended_socket,
    ):
        assert _change_password(account, new, device_id=this_device).status_code == 204
        with pytest.raises(WebSocketDisconnect) as caught:
            ended_socket.receive_json()
        assert caught.value.code == 1008
        kept_socket.send_text("ping")
        assert kept_socket.receive_json() == {"type": "pong"}
        # Close from this side and let the server finish: TestClient would otherwise cancel the
        # socket's task on the way out (see test_rsvp_levels.py).
        kept_socket.close()
        deadline = monotonic() + 5
        while app.state.websocket_hub.peers:
            assert monotonic() < deadline, "the /ws/me socket must close"
            sleep(0.02)

    _rejected_socket(client, f"/ws/me?ticket={pending}")
    for headers in (_headers(other), {"Authorization": f"Bearer {legacy}"}):
        assert _error(client.get(ME, headers=headers)) == (401, "AUTH_REQUIRED")
    ended = client.post(f"{AUTH}/refresh", json={"refresh_token": other.refresh_token})
    assert _error(ended) == (401, "AUTH_REQUIRED")
    with Session(get_engine()) as session:
        registered = users.delivery_registrations(session, account.user_id)
    assert [str(device) for device, _ in registered] == [this_device]

    assert client.get(ME, headers=_headers(here)).status_code == 200
    kept = client.post(f"{AUTH}/refresh", json={"refresh_token": here.refresh_token})
    assert kept.status_code == 200
    assert client.post(f"{AUTH}/login", json=account.credentials).status_code == 401
    assert (
        client.post(f"{AUTH}/login", json={**account.credentials, "password": new}).status_code
        == 200
    )


def test_password_change_stops_push_everywhere_without_a_device_and_ends_a_reset_link(
    account: Account,
) -> None:
    _register_push(account, account.pair)
    with Session(get_engine()) as session, session.begin():
        now = datetime.now(UTC)
        auth.issue_email_token(
            session,
            account.user_id,
            "reset_password",
            account.secret,
            now,
            "change-reset",
        )
        token_id = session.scalars(
            select(EmailToken.id).where(
                EmailToken.user_id == account.user_id,
                EmailToken.purpose == "reset_password",
            )
        ).one()

    assert _change_password(account, token_urlsafe(24)).status_code == 204

    with Session(get_engine()) as session:
        assert users.delivery_registrations(session, account.user_id) == []
    link = auth._email_link_token(account.secret, token_id, "reset_password")
    late = account.client.post(
        f"{AUTH}/reset-password", json={"token": link, "password": token_urlsafe(24)}
    )
    assert _error(late) == (422, "VALIDATION_FAILED")


def test_password_reset_revokes_all_push_devices_and_sessions(account: Account) -> None:
    client, here, other = account.client, account.pair, account.login()
    _register_push(account, here)
    _register_push(account, other)
    bystander_creds = {
        "email": f"{uuid4().hex}@example.test",
        "password": token_urlsafe(24),
    }
    assert (
        client.post(
            f"{AUTH}/register", json={**bystander_creds, "display_name": "Bystander"}
        ).status_code
        == 202
    )
    bystander_login = client.post(f"{AUTH}/login", json=bystander_creds)
    assert bystander_login.status_code == 200
    bystander_pair = TokenPair.model_validate(bystander_login.json())
    bystander_id = decode_access_session(bystander_pair.access_token, account.secret).user_id
    bystander_device = _register_push(account, bystander_pair)

    with Session(get_engine()) as session, session.begin():
        auth.issue_email_token(
            session,
            account.user_id,
            "reset_password",
            account.secret,
            datetime.now(UTC),
            "reset-devices",
        )
        token_id = session.scalars(
            select(EmailToken.id).where(
                EmailToken.user_id == account.user_id,
                EmailToken.purpose == "reset_password",
            )
        ).one()

    new_password = token_urlsafe(24)
    link = auth._email_link_token(account.secret, token_id, "reset_password")
    reset = client.post(f"{AUTH}/reset-password", json={"token": link, "password": new_password})
    assert reset.status_code == 204

    with Session(get_engine()) as session:
        assert users.delivery_registrations(session, account.user_id) == []
        assert [
            str(device) for device, _ in users.delivery_registrations(session, bystander_id)
        ] == [bystander_device]
    for pair in (here, other):
        assert _error(client.get(ME, headers=_headers(pair))) == (401, "AUTH_REQUIRED")
    assert (
        client.post(
            f"{AUTH}/login", json={**account.credentials, "password": new_password}
        ).status_code
        == 200
    )


def test_a_wrong_current_password_changes_nothing_and_five_attempts_are_the_limit(
    account: Account,
) -> None:
    other = account.login()
    new = token_urlsafe(24)
    # A request that is not valid never reaches the password check, so it is not an attempt.
    assert _error(_change_password(account, "too short")) == (422, "VALIDATION_FAILED")
    for _ in range(5):
        assert _error(_change_password(account, new, current="not the password")) == (
            422,
            "WRONG_PASSWORD",
        )
    # Past the limit even the right password waits.
    assert _error(_change_password(account, new)) == (429, "RATE_LIMITED")

    for pair in (account.pair, other):
        assert account.client.get(ME, headers=_headers(pair)).status_code == 200
    assert account.client.post(f"{AUTH}/login", json=account.credentials).status_code == 200


def test_password_change_in_the_browser_checks_csrf_and_keeps_its_cookies(
    account: Account,
) -> None:
    client = account.client
    browser = {CLIENT_HEADER: "web", "Origin": ORIGIN}
    assert client.get(f"{AUTH}/csrf", headers=browser).status_code == 204
    browser[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    login = client.post(f"{AUTH}/login", headers=browser, json=account.credentials)
    assert login.status_code == 204
    body = {
        "current_password": account.credentials["password"],
        "new_password": token_urlsafe(24),
    }

    forged = client.post(f"{AUTH}/change-password", headers={"Origin": ORIGIN}, json=body)
    assert _error(forged) == (403, "PERMISSION_DENIED")
    browser[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    changed = client.post(f"{AUTH}/change-password", headers=browser, json=body)
    assert changed.status_code == 204
    assert changed.headers["cache-control"] == "no-store"

    assert client.get(ME).status_code == 200
    assert client.post(f"{AUTH}/refresh", headers=browser).status_code == 204
    # The other login, the App's, ended.
    assert client.get(ME, headers=_headers(account.pair)).status_code == 401


def test_a_token_without_its_login_cannot_change_the_password(account: Account) -> None:
    """It cannot say which login to keep; a refresh gives the client a token that can."""
    legacy = issue_access_token(account.user_id, account.secret, datetime.now(UTC))
    response = account.client.post(
        f"{AUTH}/change-password",
        headers={"Authorization": f"Bearer {legacy}"},
        json={
            "current_password": account.credentials["password"],
            "new_password": token_urlsafe(24),
        },
    )
    assert _error(response) == (401, "AUTH_REQUIRED")
    assert account.client.get(ME, headers=_headers(account.pair)).status_code == 200


def test_inv30_two_logins_changing_the_password_at_once_leave_one(
    account: Account,
) -> None:
    pairs = [account.pair, account.login()]
    barrier = Barrier(len(pairs))

    def change(pair: TokenPair) -> bool:
        access = decode_access_session(pair.access_token, account.secret)
        data = PasswordChange.model_validate(
            {
                "current_password": account.credentials["password"],
                "new_password": token_urlsafe(24),
            }
        )
        barrier.wait()
        with Session(get_engine()) as session:
            try:
                auth.change_password(session, access, data, "inv30-race")
            except WrongPassword:
                return False
        return True

    with ThreadPoolExecutor(len(pairs)) as pool:
        changed = list(pool.map(change, pairs))
    assert sorted(changed) == [False, True]
    for pair, won in zip(pairs, changed, strict=True):
        status = account.client.get(ME, headers=_headers(pair)).status_code
        assert status == (200 if won else 401)
