"""Integration checks for pre-deploy invariants INV-06, INV-21, INV-24, and INV-25."""

from __future__ import annotations

import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import decode_access_session
from gatherx.integrations import expo_push, smtp
from gatherx.main import app
from gatherx.modules.activities.models import Activity, Category, Venue
from gatherx.modules.auth.schemas import TokenPair
from gatherx.modules.notifications import service as notifications
from gatherx.modules.notifications import templates
from gatherx.modules.notifications.models import Notification
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Requires PostgreSQL and Redis",
    ),
]

ORIGIN = "https://gatherx.test"
AUTH = "/api/v1/auth"


@dataclass
class FixtureWorld:
    client: TestClient
    host_id: UUID
    host_pair: TokenPair
    guest_id: UUID
    guest_pair: TokenPair
    guest_username: str
    activity_id: UUID
    venue_id: UUID
    slug: str
    rsvp_id: UUID
    secret: str

    def headers(self, pair: TokenPair) -> dict[str, str]:
        return {"Authorization": f"Bearer {pair.access_token}"}


def _register_and_login(
    client: TestClient, secret: str, username: str, display_name: str
) -> tuple[UUID, TokenPair]:
    creds = {"email": f"{uuid4().hex}@example.test", "password": token_urlsafe(24)}
    assert (
        client.post(f"{AUTH}/register", json={**creds, "display_name": display_name}).status_code
        == 202
    )
    login = client.post(f"{AUTH}/login", json=creds)
    assert login.status_code == 200
    pair = TokenPair.model_validate(login.json())
    user_id = decode_access_session(pair.access_token, secret).user_id
    with Session(get_engine()) as session, session.begin():
        user = session.get(User, user_id)
        assert user is not None
        user.email_verified_at = datetime.now(UTC)
        user.username = username
    return user_id, pair


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> Iterator[FixtureWorld]:
    secret = token_urlsafe(48)
    monkeypatch.setenv("JWT_SECRET", secret)
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    get_settings.cache_clear()
    try:
        with TestClient(app, base_url=ORIGIN) as client:
            host_id, host_pair = _register_and_login(
                client, secret, f"h_{uuid4().hex[:10]}", "Host Inv"
            )
            guest_username = f"g_{uuid4().hex[:10]}"
            guest_id, guest_pair = _register_and_login(client, secret, guest_username, "Guest Inv")

            activity_id, venue_id, rsvp_id = uuid4(), uuid4(), uuid4()
            slug = f"Inv{uuid4().hex[:7]}"
            now = datetime.now(UTC)
            with Session(get_engine()) as session, session.begin():
                area = session.scalars(
                    select(Region.id).where(Region.code == "my-kl-city-centre")
                ).one()
                category = session.scalars(
                    select(Category.id).where(Category.code == "social-meetups")
                ).one()
                session.add(
                    Venue(
                        id=venue_id,
                        name="Inv Venue",
                        address="42 Private Street",
                        area_id=area,
                        created_by=host_id,
                        location="SRID=4326;POINT(101.71 3.15)",
                    )
                )
                session.flush()
                time_range = Range(now + timedelta(minutes=90), now + timedelta(hours=3))
                session.add(
                    Activity(
                        id=activity_id,
                        organiser_id=host_id,
                        category_id=category,
                        venue_id=venue_id,
                        title="Invariant Check Activity",
                        description="Testing invariants",
                        min_players=2,
                        max_players=6,
                        waitlist_capacity=2,
                        fee_minor_units=1500,
                        status="published",
                        visibility="public",
                        public_slug=slug,
                        time_range=time_range,
                    )
                )
                session.flush()
                session.add(
                    Rsvp(
                        id=rsvp_id,
                        activity_id=activity_id,
                        user_id=guest_id,
                        status="confirmed",
                        version=1,
                        confirmed_at=now,
                        time_range=time_range,
                    )
                )
                session.execute(
                    text(
                        "INSERT INTO device_tokens"
                        " (id, user_id, expo_token, push_capable, generation, last_seen_at)"
                        " VALUES (gen_random_uuid(), :user, :token, true, 1, now())"
                    ),
                    {"user": guest_id, "token": f"ExpoPushToken[{uuid4().hex}]"},
                )

            yield FixtureWorld(
                client=client,
                host_id=host_id,
                host_pair=host_pair,
                guest_id=guest_id,
                guest_pair=guest_pair,
                guest_username=guest_username,
                activity_id=activity_id,
                venue_id=venue_id,
                slug=slug,
                rsvp_id=rsvp_id,
                secret=secret,
            )
    finally:
        get_settings.cache_clear()


def test_inv06_external_mail_and_push_run_outside_database_transaction(
    world: FixtureWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    """INV-06: provider calls occur outside DB transactions and failures never roll back rows."""
    notifications.enqueue_rsvp_update(
        uuid4(),
        {
            "user_id": str(world.guest_id),
            "activity_id": str(world.activity_id),
            "rsvp_id": str(world.rsvp_id),
            "status": "withdrawn",
            "reason": "withdraw",
            "version": 2,
        },
        "inv06-check",
    )
    # A cancellation is pushed and not emailed; the email here is the reminder a day before.
    notifications.enqueue_reminder(
        uuid4(), world.activity_id, world.rsvp_id, 1, "t24_standard", "inv06", schedule_version=1
    )

    with Session(get_engine()) as session:
        email_row = session.scalars(
            select(Notification).where(
                Notification.user_id == world.guest_id,
                Notification.channel == "email",
                Notification.kind == "t24_standard",
            )
        ).one()
        push_row = session.scalars(
            select(Notification).where(
                Notification.user_id == world.guest_id,
                Notification.channel == "push",
                Notification.kind == "activity_cancelled",
            )
        ).one()

    def assert_no_open_tx_and_fail_mail(_message: EmailMessage) -> None:
        with Session(get_engine()) as probe:
            # No row lock on the notification row should be held while calling SMTP.
            locked = probe.scalar(
                select(Notification.id)
                .where(Notification.id == email_row.id)
                .with_for_update(nowait=True)
            )
            assert locked == email_row.id
        raise smtp.MailError("SimulatedOutage")

    def assert_no_open_tx_and_fail_push(_token: str, *, body: str, ttl: int) -> str:
        with Session(get_engine()) as probe:
            locked = probe.scalar(
                select(Notification.id)
                .where(Notification.id == push_row.id)
                .with_for_update(nowait=True)
            )
            assert locked == push_row.id
        raise expo_push.PushError("SimulatedPushOutage")

    monkeypatch.setattr(smtp, "send", assert_no_open_tx_and_fail_mail)
    monkeypatch.setattr(expo_push, "send", assert_no_open_tx_and_fail_push)

    with pytest.raises(smtp.MailError):
        notifications.send_email(email_row.id, 1)
    notifications.send(push_row.id, 1)

    with Session(get_engine()) as session:
        refreshed_email = session.get(Notification, email_row.id)
        refreshed_push = session.get(Notification, push_row.id)
        assert refreshed_email is not None
        assert refreshed_email.status == "queued"
        assert refreshed_email.attempts == 1
        assert refreshed_email.last_error == "SimulatedOutage"
        assert refreshed_push is not None
        assert refreshed_push.attempts == 1
        assert refreshed_push.last_error == "SimulatedPushOutage"


def test_inv21_public_share_and_profile_routes_use_slug_or_username_never_uuid(
    world: FixtureWorld,
) -> None:
    """INV-21: public share and profile URLs resolve only slug/username, never internal UUIDs."""
    html = world.client.get(f"/share/activity/{world.slug}")
    assert html.status_code == 200
    assert 'data-share-visible="true"' in html.text
    for internal_id in (world.activity_id, world.venue_id, world.host_id, world.guest_id):
        assert str(internal_id) not in html.text

    preview = world.client.get(f"/api/v1/share/activity/{world.slug}")
    assert preview.status_code == 200
    for internal_id in (world.activity_id, world.venue_id, world.host_id, world.guest_id):
        assert str(internal_id) not in preview.text

    # Internal activity UUID is rejected on both public share routes.
    assert world.client.get(f"/api/v1/share/activity/{world.activity_id}").status_code == 404
    uuid_html = world.client.get(f"/share/activity/{world.activity_id}")
    assert uuid_html.status_code == 200
    assert 'data-share-visible="false"' in uuid_html.text

    # Public profile resolves by username, never by internal user UUID.
    assert world.client.get(f"/api/v1/users/{world.guest_username}").status_code == 200
    assert world.client.get(f"/api/v1/users/{world.guest_id}").status_code == 404


def test_inv24_and_inv25_critical_notifications_ignore_opt_out_and_chat_mute(
    world: FixtureWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    """INV-24 & INV-25: no setting and no chat mute suppresses an activity-critical notice."""
    guest_headers = world.headers(world.guest_pair)
    # 1. Turn off the optional emails and the optional pushes.
    settings_resp = world.client.patch(
        "/api/v1/users/me/settings",
        headers=guest_headers,
        json={"email_notifications": False, "push_notifications": False},
    )
    assert settings_resp.status_code == 200
    assert settings_resp.json()["email_notifications"] is False
    assert settings_resp.json()["push_notifications"] is False

    # 2. Mute the activity's chat far into the future.
    muted_until = (datetime.now(UTC) + timedelta(days=7)).isoformat()
    mute_resp = world.client.put(
        f"/api/v1/activities/{world.activity_id}/chat/mute",
        headers=guest_headers,
        json={"muted_until": muted_until},
    )
    assert mute_resp.status_code == 204

    sent_emails: list[EmailMessage] = []
    sent_pushes: list[tuple[str, str]] = []
    monkeypatch.setattr(smtp, "send", sent_emails.append)

    def record_push(token: str, *, body: str, ttl: int) -> str:
        assert ttl > 0
        sent_pushes.append((token, body))
        return f"ticket-{uuid4().hex[:8]}"

    # Two kinds can share a text, so the text is the kind here.
    monkeypatch.setattr(templates, "push_text", lambda kind, _locale: kind)
    monkeypatch.setattr(expo_push, "send", record_push)

    # 3. A booking confirmation is told in the app only (owner, 2026-12-30).
    notifications.enqueue_rsvp_update(
        uuid4(),
        {
            "user_id": str(world.guest_id),
            "activity_id": str(world.activity_id),
            "rsvp_id": str(world.rsvp_id),
            "status": "confirmed",
            "reason": "join",
            "version": 1,
        },
        "inv24-optional",
    )
    with Session(get_engine()) as session:
        assert session.scalars(
            select(Notification.channel).where(
                Notification.user_id == world.guest_id,
                Notification.kind == "rsvp_confirmed",
            )
        ).all() == ["in_app"]

    # 4. Critical activity updates and standard reminders are NEVER suppressed by opt-out or mute,
    # and every delivery attempt is logged (attempts >= 1).
    critical_events = [
        ("confirmed", "time_changed", 2, "rsvp_changed"),
        ("confirmed", "venue_changed", 3, "venue_changed"),
        ("withdrawn", "removed_by_host", 4, "rsvp_removed"),
        ("withdrawn", "withdraw", 5, "activity_cancelled"),
    ]
    for status, reason, version, _expected_kind in critical_events:
        notifications.enqueue_rsvp_update(
            uuid4(),
            {
                "user_id": str(world.guest_id),
                "activity_id": str(world.activity_id),
                "rsvp_id": str(world.rsvp_id),
                "status": status,
                "reason": reason,
                "version": version,
            },
            f"inv24-{reason}",
        )

    # Also test standard reminders (t24_standard, t2_standard) while booking is confirmed.
    for reminder_kind in ("t24_standard", "t2_standard"):
        notifications.enqueue_reminder(
            uuid4(),
            world.activity_id,
            world.rsvp_id,
            1,
            reminder_kind,
            f"inv24-{reminder_kind}",
            schedule_version=1,
        )

    # Also test rsvp_offer while the seat holds a live offer.
    with Session(get_engine()) as session, session.begin():
        rsvp = session.get(Rsvp, world.rsvp_id)
        assert rsvp is not None
        rsvp.status = "offered"
        rsvp.version = 6
        rsvp.offer_expires_at = datetime.now(UTC) + timedelta(hours=1)
    notifications.enqueue_rsvp_update(
        uuid4(),
        {
            "user_id": str(world.guest_id),
            "activity_id": str(world.activity_id),
            "rsvp_id": str(world.rsvp_id),
            "status": "offered",
            "reason": "offer",
            "version": 6,
        },
        "inv24-offer",
    )

    with Session(get_engine()) as session:
        queued_critical = list(
            session.scalars(
                select(Notification).where(
                    Notification.user_id == world.guest_id,
                    Notification.status == "queued",
                    Notification.channel.in_(("email", "push")),
                )
            )
        )

    expected_email_kinds = {"t24_standard"}
    expected_push_kinds = {
        "rsvp_changed",
        "venue_changed",
        "rsvp_removed",
        "activity_cancelled",
        "t24_standard",
        "t2_standard",
        "rsvp_offer",
    }

    # Restore confirmed state briefly to send t24/t2 reminders (they check confirmed seat),
    # and keep offered state for rsvp_offer.
    for row in queued_critical:
        if row.kind in ("t24_standard", "t2_standard"):
            with Session(get_engine()) as session, session.begin():
                rsvp = session.get(Rsvp, world.rsvp_id)
                assert rsvp is not None
                rsvp.status = "confirmed"
                rsvp.version = 1
                # The 24 h push is worth sending only until the 2 h reminder takes over.
                starts = datetime.now(UTC) + (
                    timedelta(hours=20) if row.kind == "t24_standard" else timedelta(minutes=90)
                )
                activity = session.get(Activity, world.activity_id)
                assert activity is not None
                activity.time_range = Range(starts, starts + timedelta(hours=1))
        elif row.kind == "rsvp_offer":
            with Session(get_engine()) as session, session.begin():
                rsvp = session.get(Rsvp, world.rsvp_id)
                assert rsvp is not None
                rsvp.status = "offered"
                rsvp.version = 6
                rsvp.offer_expires_at = datetime.now(UTC) + timedelta(hours=1)

        if row.channel == "email":
            notifications.send_email(row.id, 1)
        else:
            notifications.send(row.id, 1)

    with Session(get_engine()) as session:
        delivered_emails = set(
            session.scalars(
                select(Notification.kind).where(
                    Notification.user_id == world.guest_id,
                    Notification.channel == "email",
                    Notification.status == "provider_accepted",
                    Notification.attempts == 1,
                )
            )
        )
        submitted_pushes = set(
            session.scalars(
                select(Notification.kind).where(
                    Notification.user_id == world.guest_id,
                    Notification.channel == "push",
                    Notification.status == "submitted",
                    Notification.attempts == 1,
                )
            )
        )

    assert delivered_emails == expected_email_kinds
    assert expected_push_kinds <= submitted_pushes
    assert len(sent_emails) == len(expected_email_kinds)
    assert {kind for _, kind in sent_pushes} >= expected_push_kinds
