"""Integration tests for ADR 0031 activity cover photos: upload, GPS stripping, authz, cleanup."""

from __future__ import annotations

import os
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from secrets import token_urlsafe
from threading import Event
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image
from pwdlib import PasswordHash
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine
from gatherx.core.security import get_signing_key, issue_access_token
from gatherx.main import app
from gatherx.modules.account import service as account_service
from gatherx.modules.activities import service as activities_service
from gatherx.modules.activities.models import (
    Activity,
    ActivityInvite,
    ActivityInviteRedemption,
    Venue,
)
from gatherx.modules.media import images as media_images
from gatherx.modules.media import service as media_service
from gatherx.modules.media.models import MediaFile
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.media.storage import LocalStorage
from gatherx.modules.regions.models import Region
from gatherx.modules.rsvp.models import Rsvp
from gatherx.modules.users.models import User, UserSettings
from gatherx.worker.dispatch import drain_outbox

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Requires PostgreSQL and Redis",
    ),
]

ORIGIN = "https://gatherx.test"
SPORTS = UUID("6a1f6a4b-f2aa-4712-8d23-d405e03c7266")
PASSWORD = "CoverTestPassword!2026"
_PASSWORD_HASH = PasswordHash.recommended().hash(PASSWORD)
SOON = datetime.now(UTC).replace(hour=10, minute=0, second=0, microsecond=0) + timedelta(days=20)


def _gps_jpeg(size: tuple[int, int] = (1200, 900)) -> bytes:
    """Real JPEG containing GPS coordinates (KL) and camera EXIF metadata."""
    output = BytesIO()
    with Image.new("RGB", size, (40, 120, 200)) as image:
        exif = Image.Exif()
        exif[270] = "Secret court GPS photo"
        exif[271] = "PhoneMaker"
        exif[34853] = {
            1: "N",
            2: (3.0, 8.0, 52.0),
            3: "E",
            4: (101.0, 41.0, 13.0),
        }
        image.save(output, format="JPEG", quality=90, exif=exif)
    return output.getvalue()


def _png(color: str = "green", size: tuple[int, int] = (320, 180)) -> bytes:
    output = BytesIO()
    with Image.new("RGB", size, color) as image:
        image.save(output, format="PNG")
    return output.getvalue()


@dataclass
class CoverWorld:
    client: TestClient
    key: str
    media_root: Path
    users: list[UUID] = field(default_factory=list)
    activities: list[UUID] = field(default_factory=list)
    venue_id: UUID = field(default_factory=uuid4)
    day_offset: int = 0

    def headers(self, user_id: UUID) -> dict[str, str]:
        token = issue_access_token(user_id, self.key, datetime.now(UTC))
        return {"Authorization": f"Bearer {token}"}

    def user(
        self,
        *,
        verified: bool = True,
        visibility: str = "everyone",
        name: str = "Cover Tester",
    ) -> UUID:
        user_id = uuid4()
        with Session(get_engine()) as session, session.begin():
            session.add(
                User(
                    id=user_id,
                    email=f"cover-{user_id.hex[:12]}@example.test",
                    password_hash=_PASSWORD_HASH,
                    display_name=name,
                    username=f"c{user_id.hex[:12]}",
                    account_status="active",
                    email_verified_at=datetime.now(UTC) if verified else None,
                )
            )
            session.flush()
            session.add(UserSettings(user_id=user_id, profile_visibility=visibility))
        self.users.append(user_id)
        return user_id

    def _ensure_venue(self, session: Session, creator: UUID) -> UUID:
        if session.get(Venue, self.venue_id) is None:
            area_id = session.scalars(
                select(Region.id).where(Region.code == "my-sgr-petaling-jaya")
            ).one()
            session.add(
                Venue(
                    id=self.venue_id,
                    name=f"Cover Hall {self.venue_id.hex[:8]}",
                    address="12 Jalan Cover, Petaling Jaya",
                    area_id=area_id,
                    created_by=creator,
                    location="SRID=4326;POINT(101.62 3.11)",
                )
            )
            session.flush()
        return self.venue_id

    def activity(
        self,
        host: UUID,
        *,
        status: str = "published",
        visibility: str = "public",
        started: bool = False,
        ended: bool = False,
        title: str = "Badminton Night",
    ) -> Activity:
        self.day_offset += 1
        now = datetime.now(UTC)
        if ended:
            start = now - timedelta(days=2, minutes=self.day_offset)
            end = start + timedelta(hours=2)
        elif started:
            start = now - timedelta(minutes=30)
            end = now + timedelta(hours=2)
        else:
            start = SOON + timedelta(days=self.day_offset)
            end = start + timedelta(hours=2)
        with Session(get_engine(), expire_on_commit=False) as session, session.begin():
            venue_id = self._ensure_venue(session, host)
            activity = Activity(
                id=uuid4(),
                organiser_id=host,
                category_id=SPORTS,
                venue_id=venue_id,
                title=title,
                description="Bring rackets",
                time_range=Range(start, end),
                min_players=2,
                max_players=8,
                waitlist_capacity=4,
                fee_minor_units=0,
                status=status,
                visibility=visibility,
            )
            session.add(activity)
        self.activities.append(activity.id)
        return activity

    def rsvp(
        self,
        activity: Activity,
        user_id: UUID,
        status: str = "confirmed",
        *,
        removed_by_host: bool = False,
        offer_expires_at: datetime | None = None,
    ) -> UUID:
        rsvp_id = uuid4()
        with Session(get_engine()) as session, session.begin():
            session.add(
                Rsvp(
                    id=rsvp_id,
                    activity_id=activity.id,
                    user_id=user_id,
                    status=status,
                    is_organiser=(user_id == activity.organiser_id),
                    time_range=activity.time_range,
                    confirmed_at=datetime.now(UTC) if status == "confirmed" else None,
                    offer_expires_at=(
                        offer_expires_at
                        if offer_expires_at is not None
                        else (
                            datetime.now(UTC) + timedelta(hours=1) if status == "offered" else None
                        )
                    ),
                    cancellation_reason="removed_by_host" if removed_by_host else None,
                )
            )
        return rsvp_id

    def redeem_invite_row(self, activity: Activity, user_id: UUID) -> None:
        invite_id = uuid4()
        with Session(get_engine()) as session, session.begin():
            session.add(
                ActivityInvite(
                    id=invite_id,
                    activity_id=activity.id,
                    created_by=activity.organiser_id,
                    token_hash=sha256(token_urlsafe(24).encode()).hexdigest(),
                    expires_at=activity.starts_at,
                    use_count=1,
                )
            )
            session.flush()
            session.add(ActivityInviteRedemption(invite_id=invite_id, user_id=user_id))

    def upload(
        self, activity_id: UUID, user_id: UUID, payload: bytes | None = None
    ) -> tuple[int, dict[str, object]]:
        data = _png() if payload is None else payload
        resp = self.client.post(
            f"/api/v1/activities/{activity_id}/cover",
            headers=self.headers(user_id),
            files={"file": ("cover.jpg", data, "image/jpeg")},
        )
        return resp.status_code, resp.json()

    def disk_covers(self) -> list[Path]:
        cover_dir = self.media_root / "cover"
        return sorted(cover_dir.iterdir()) if cover_dir.exists() else []

    def cleanup(self) -> None:
        with Session(get_engine()) as session, session.begin():
            session.execute(text("DELETE FROM scheduled_tasks"))
            session.execute(text("DELETE FROM outbox_events WHERE aggregate_type = 'media'"))
            if self.activities:
                seats = "(SELECT id FROM rsvps WHERE activity_id = ANY(:ids))"
                for stmt in (
                    f"DELETE FROM attendance_labels WHERE rsvp_id IN {seats}",
                    f"DELETE FROM attendance_events WHERE rsvp_id IN {seats}",
                    f"DELETE FROM rsvp_reminders WHERE rsvp_id IN {seats}",
                    f"DELETE FROM rsvp_status_history WHERE rsvp_id IN {seats}",
                    f"DELETE FROM outbox_events WHERE aggregate_id IN {seats}",
                    "DELETE FROM rsvps WHERE activity_id = ANY(:ids)",
                    "DELETE FROM notifications WHERE activity_id = ANY(:ids)",
                    "DELETE FROM chat_messages WHERE activity_id = ANY(:ids)",
                    "DELETE FROM outbox_events WHERE aggregate_id = ANY(:ids)",
                ):
                    session.execute(text(stmt), {"ids": self.activities})
                session.execute(delete(Activity).where(Activity.id.in_(self.activities)))
            if self.users:
                session.execute(
                    text("DELETE FROM rsvp_request_receipts WHERE user_id = ANY(:ids)"),
                    {"ids": self.users},
                )
                session.execute(delete(MediaFile).where(MediaFile.owner_id.in_(self.users)))
                session.execute(
                    text("DELETE FROM username_history WHERE user_id = ANY(:ids)"),
                    {"ids": self.users},
                )
                session.execute(
                    text("DELETE FROM outbox_events WHERE aggregate_id = ANY(:ids)"),
                    {"ids": self.users},
                )
            session.execute(delete(Venue).where(Venue.id == self.venue_id))
            if self.users:
                session.execute(delete(User).where(User.id.in_(self.users)))


@pytest.fixture
def world(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[CoverWorld]:
    secret = token_urlsafe(48)
    monkeypatch.setenv("JWT_SECRET", secret)
    monkeypatch.setenv("WEB_ORIGIN", ORIGIN)
    monkeypatch.setenv("MEDIA_ROOT", str(tmp_path))
    get_settings.cache_clear()
    assert get_signing_key() == secret
    with TestClient(app, base_url=ORIGIN) as client:
        state = CoverWorld(client=client, key=secret, media_root=tmp_path)
        try:
            yield state
        finally:
            state.cleanup()
            get_settings.cache_clear()


def test_inv23_upload_strips_real_gps_and_create_draft_upload_publish_flow(
    world: CoverWorld,
) -> None:
    host = world.user()
    viewer = world.user()
    draft = world.activity(host, status="draft", visibility="public", title="GPS Cover Test")
    raw_gps = _gps_jpeg()
    with Image.open(BytesIO(raw_gps)) as source:
        gps = source.getexif().get_ifd(34853)
        assert gps[1] == "N" and gps[3] == "E"

    status, body = world.upload(draft.id, host, raw_gps)
    assert status == 200
    cover_url = str(body["cover_url"])
    assert body["version"] == 2
    assert cover_url.startswith("/media/cover/") and cover_url.endswith(".webp")
    filename = cover_url.rsplit("/", 1)[-1]
    assert UUID(filename.removesuffix(".webp")).version == 4

    # Publish using the version returned by upload.
    pub = world.client.post(
        f"/api/v1/activities/{draft.id}/publish",
        headers=world.headers(host),
        json={"version": 2, "host_plays": True},
    )
    assert pub.status_code == 200
    assert pub.json()["cover_url"] == cover_url

    # Detail and list endpoints expose cover_url.
    detail = world.client.get(
        f"/api/v1/activities/{draft.public_slug}", headers=world.headers(viewer)
    )
    assert detail.status_code == 200
    assert detail.json()["cover_url"] == cover_url

    # Served image is 1600x900 WebP with GPS/EXIF completely removed and safe headers.
    served = world.client.get(cover_url)
    assert served.status_code == 200
    assert served.headers["content-type"] == "image/webp"
    assert served.headers["x-content-type-options"] == "nosniff"
    assert served.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert served.headers["cache-control"] == "private, no-cache"
    assert b"Secret court GPS photo" not in served.content
    assert b"PhoneMaker" not in served.content
    with Image.open(BytesIO(served.content)) as out:
        assert out.format == "WEBP"
        assert out.size == (1600, 900)
        assert not out.getexif()
        assert out.getexif().get_ifd(34853) == {}
        assert "icc_profile" not in out.info
    assert world.disk_covers() == [world.media_root / "cover" / filename]


def test_draft_and_invite_only_covers_return_identical_404_to_unauthorized_viewers(
    world: CoverWorld,
) -> None:
    host = world.user(visibility="private")
    outsider = world.user()
    member = world.user()
    offered = world.user()
    waitlisted = world.user()
    redeemed_only = world.user()
    removed = world.user()

    missing_url = f"/media/cover/{uuid4()}.webp"
    missing_anon = world.client.get(missing_url, headers={"X-Request-ID": "cover-404-check"})
    assert missing_anon.status_code == 404
    assert "etag" not in missing_anon.headers

    # 1. Draft: host only; anonymous and other signed-in users get identical 404.
    draft = world.activity(host, status="draft", visibility="public")
    status, body = world.upload(draft.id, host)
    assert status == 200
    draft_url = str(body["cover_url"])

    assert world.client.get(draft_url, headers=world.headers(host)).status_code == 200
    for hdrs in ({}, world.headers(outsider)):
        resp = world.client.get(draft_url, headers={**hdrs, "X-Request-ID": "cover-404-check"})
        assert resp.status_code == 404
        assert resp.json() == missing_anon.json()
        assert "etag" not in resp.headers
        assert resp.headers["cache-control"] == missing_anon.headers["cache-control"]

    # 2. Invite-only published: matches GET /activities/{id} (host and active seats/waitlist only).
    private_act = world.activity(host, status="published", visibility="invite_only")
    status, body = world.upload(private_act.id, host)
    assert status == 200
    inv_url = str(body["cover_url"])
    inv_version = body["version"]
    assert isinstance(inv_version, int)

    # Issue a real invite link to test preview-only and join-then-leave flows end-to-end.
    invite_resp = world.client.post(
        f"/api/v1/activities/{private_act.id}/invites",
        headers=world.headers(host),
        json={"max_uses": 5},
    )
    assert invite_resp.status_code == 201
    invite_token = str(invite_resp.json()["token"])

    previewed_only = world.user()
    self_left = world.user()
    expired_offer = world.user()

    # Previewing the invite link shows the preview, but without joining GET /activities/{id} is 404.
    assert (
        world.client.post(
            f"/api/v1/activities/{private_act.id}/invites/redeem",
            headers=world.headers(previewed_only),
            json={"token": invite_token},
        ).status_code
        == 200
    )

    # Self-left joins via the invite link (recording activity_invite_redemptions), then leaves.
    joined_left = world.client.post(
        f"/api/v1/activities/{private_act.id}/rsvps",
        headers={**world.headers(self_left), "Idempotency-Key": f"cover-join-{self_left.hex}"},
        json={"version": inv_version, "invite_token": invite_token, "level": "intermediate"},
    )
    assert joined_left.status_code == 201
    assert world.client.get(inv_url, headers=world.headers(self_left)).status_code == 200
    left_etag = world.client.get(inv_url, headers=world.headers(self_left)).headers["etag"]
    left_rsvp_id = str(joined_left.json()["id"])
    left_rsvp_version = int(joined_left.json()["version"])
    assert (
        world.client.post(
            f"/api/v1/rsvps/{left_rsvp_id}/cancel",
            headers=world.headers(self_left),
            json={"version": left_rsvp_version},
        ).status_code
        == 200
    )

    world.rsvp(private_act, member, "confirmed")
    world.rsvp(private_act, offered, "offered")
    world.rsvp(private_act, waitlisted, "waitlisted")
    world.rsvp(
        private_act,
        expired_offer,
        "offered",
        offer_expires_at=datetime.now(UTC) - timedelta(minutes=5),
    )
    world.redeem_invite_row(private_act, redeemed_only)
    world.rsvp(private_act, removed, "withdrawn", removed_by_host=True)
    world.redeem_invite_row(private_act, removed)

    for allowed_user in (host, member, offered, waitlisted):
        assert (
            world.client.get(
                f"/api/v1/activities/{private_act.id}", headers=world.headers(allowed_user)
            ).status_code
            == 200
        )
        assert world.client.get(inv_url, headers=world.headers(allowed_user)).status_code == 200

    # Conditional 304 for authorized members; never for unauthorized/left/removed/preview-only.
    member_resp = world.client.get(inv_url, headers=world.headers(member))
    etag = member_resp.headers["etag"]
    assert (
        world.client.get(
            inv_url, headers={**world.headers(member), "If-None-Match": etag}
        ).status_code
        == 304
    )

    # Every signed-in viewer who gets 404 on GET /activities/{id} gets identical 404 on cover.
    blocked_users = (outsider, previewed_only, redeemed_only, self_left, expired_offer, removed)
    for blocked_user in blocked_users:
        assert (
            world.client.get(
                f"/api/v1/activities/{private_act.id}", headers=world.headers(blocked_user)
            ).status_code
            == 404
        )

    for blocked_headers in (
        {},
        world.headers(outsider),
        world.headers(previewed_only),
        world.headers(redeemed_only),
        world.headers(self_left),
        world.headers(expired_offer),
        world.headers(removed),
        {"If-None-Match": etag},
        {**world.headers(outsider), "If-None-Match": etag},
        {**world.headers(self_left), "If-None-Match": left_etag},
        {**world.headers(removed), "If-None-Match": etag},
    ):
        resp = world.client.get(
            inv_url, headers={**blocked_headers, "X-Request-ID": "cover-404-check"}
        )
        assert resp.status_code == 404
        assert resp.json() == missing_anon.json()
        assert "etag" not in resp.headers

    # 3. Invite-only completed: host and former participants (excluding removed_by_host) allowed;
    #    invite-only previewers/redeemers without RSVP, outsiders and anon stay 404.
    past_inv = world.activity(host, status="published", visibility="invite_only")
    status, body = world.upload(past_inv.id, host)
    assert status == 200
    past_inv_url = str(body["cover_url"])
    past_left = world.user()
    past_waitlisted = world.user()
    past_removed = world.user()
    past_redeemed_only = world.user()

    world.rsvp(past_inv, member, "confirmed")
    world.rsvp(past_inv, past_waitlisted, "waitlisted")
    world.rsvp(past_inv, past_left, "cancelled")
    world.rsvp(past_inv, past_removed, "withdrawn", removed_by_host=True)
    world.redeem_invite_row(past_inv, past_redeemed_only)
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, past_inv.id).status = "completed"

    for allowed_past in (host, member, past_waitlisted, past_left):
        assert (
            world.client.get(
                f"/api/v1/activities/{past_inv.id}", headers=world.headers(allowed_past)
            ).status_code
            == 200
        )
        assert (
            world.client.get(past_inv_url, headers=world.headers(allowed_past)).status_code == 200
        )
    for blocked_past in (outsider, past_redeemed_only):
        assert (
            world.client.get(
                f"/api/v1/activities/{past_inv.id}", headers=world.headers(blocked_past)
            ).status_code
            == 404
        )
        assert (
            world.client.get(past_inv_url, headers=world.headers(blocked_past)).status_code == 404
        )
    # Removed-by-host stays blocked from the cover even after completion.
    assert world.client.get(past_inv_url, headers=world.headers(past_removed)).status_code == 404
    assert world.client.get(past_inv_url).status_code == 404

    # 4. Public and unlisted (even when host profile_visibility='private'): anon gets 200 & 304.
    for vis in ("public", "unlisted"):
        act = world.activity(host, status="published", visibility=vis)
        status, body = world.upload(act.id, host)
        assert status == 200
        url = str(body["cover_url"])
        anon = world.client.get(url)
        assert anon.status_code == 200
        assert (
            world.client.get(url, headers={"If-None-Match": anon.headers["etag"]}).status_code
            == 304
        )
        assert world.client.get(url, headers=world.headers(outsider)).status_code == 200


def test_share_previews_expose_cover_for_public_and_unlisted_but_stay_generic_for_invite_only(
    world: CoverWorld,
) -> None:
    host = world.user()
    pub_with = world.activity(host, visibility="public", title="Public With Cover")
    pub_without = world.activity(host, visibility="public", title="Public No Cover")
    unlisted = world.activity(host, visibility="unlisted", title="Unlisted With Cover")
    invite_only = world.activity(host, visibility="invite_only", title="Secret Game")

    pub_url = str(world.upload(pub_with.id, host)[1]["cover_url"])
    unlisted_url = str(world.upload(unlisted.id, host)[1]["cover_url"])
    inv_url = str(world.upload(invite_only.id, host)[1]["cover_url"])

    # Public with cover
    html = world.client.get(f"/share/activity/{pub_with.public_slug}")
    assert html.status_code == 200
    assert f'content="{ORIGIN}{pub_url}"' in html.text
    api = world.client.get(f"/api/v1/share/activity/{pub_with.public_slug}")
    assert api.status_code == 200
    assert api.json()["cover_url"] == pub_url

    # Unlisted with cover: real og:image AND keeps noindex
    u_html = world.client.get(f"/share/activity/{unlisted.public_slug}")
    assert u_html.status_code == 200
    assert 'name="robots" content="noindex"' in u_html.text
    assert f'content="{ORIGIN}{unlisted_url}"' in u_html.text
    u_api = world.client.get(f"/api/v1/share/activity/{unlisted.public_slug}")
    assert u_api.status_code == 200
    assert u_api.json()["cover_url"] == unlisted_url

    # Public without cover: generic gatherx.png and null cover_url
    no_html = world.client.get(f"/share/activity/{pub_without.public_slug}")
    assert f'content="{ORIGIN}/og/gatherx.png"' in no_html.text
    assert (
        world.client.get(f"/api/v1/share/activity/{pub_without.public_slug}").json()["cover_url"]
        is None
    )

    # Invite-only with cover: strictly generic gatherx.png, never leaks cover UUID, API 404
    inv_html = world.client.get(f"/share/activity/{invite_only.public_slug}")
    assert inv_html.status_code == 200
    assert f'content="{ORIGIN}/og/gatherx.png"' in inv_html.text
    assert inv_url not in inv_html.text
    assert 'name="robots" content="noindex"' in inv_html.text
    assert world.client.get(f"/api/v1/share/activity/{invite_only.public_slug}").status_code == 404


def test_replace_delete_cancel_and_disk_error_retry_remove_old_files(
    world: CoverWorld,
    monkeypatch: pytest.MonkeyPatch,
    drain_until_idle: Callable[[Callable[[], object], str], None],
) -> None:
    host = world.user()
    act = world.activity(host, visibility="public")
    headers = world.headers(host)

    # Upload then replace -> old file gone from disk, old URL 404.
    first_url = str(world.upload(act.id, host, _png("red"))[1]["cover_url"])
    second_url = str(world.upload(act.id, host, _png("blue"))[1]["cover_url"])
    assert first_url != second_url
    first_path = world.media_root / first_url.removeprefix("/media/")
    second_path = world.media_root / second_url.removeprefix("/media/")
    assert not first_path.exists()
    assert second_path.is_file()
    assert world.client.get(first_url, headers=headers).status_code == 404

    # Delete cover -> file gone, idempotent second delete does not bump version.
    assert (
        world.client.delete(f"/api/v1/activities/{act.id}/cover", headers=headers).status_code
        == 204
    )
    assert not second_path.exists()
    assert world.client.get(second_url, headers=headers).status_code == 404
    v_after_del = world.client.get(f"/api/v1/activities/{act.id}", headers=headers).json()[
        "version"
    ]
    assert (
        world.client.delete(f"/api/v1/activities/{act.id}/cover", headers=headers).status_code
        == 204
    )
    assert (
        world.client.get(f"/api/v1/activities/{act.id}", headers=headers).json()["version"]
        == v_after_del
    )

    # Delete allowed even AFTER activity has started and AFTER completed.
    started_act = world.activity(host, status="published", visibility="public")
    started_url = str(world.upload(started_act.id, host)[1]["cover_url"])
    started_path = world.media_root / started_url.removeprefix("/media/")
    with Session(get_engine()) as session, session.begin():
        row = session.get_one(Activity, started_act.id)
        now = datetime.now(UTC)
        row.time_range = Range(now - timedelta(minutes=30), now + timedelta(hours=1))
    # Upload/replace is refused after start, but delete is still allowed.
    assert world.upload(started_act.id, host)[0] == 409
    assert (
        world.client.delete(
            f"/api/v1/activities/{started_act.id}/cover", headers=headers
        ).status_code
        == 204
    )
    assert not started_path.exists()

    # Delete also allowed after completed; upload refused on completed.
    done_act = world.activity(host, status="published", visibility="public")
    done_url = str(world.upload(done_act.id, host)[1]["cover_url"])
    done_path = world.media_root / done_url.removeprefix("/media/")
    with Session(get_engine()) as session, session.begin():
        session.get_one(Activity, done_act.id).status = "completed"
    assert world.upload(done_act.id, host)[0] == 409
    assert (
        world.client.delete(f"/api/v1/activities/{done_act.id}/cover", headers=headers).status_code
        == 204
    )
    assert not done_path.exists()

    # Cancel activity deletes cover immediately (and outbox retries on disk error).
    cancel_act = world.activity(host, visibility="public")
    cancel_url = str(world.upload(cancel_act.id, host)[1]["cover_url"])
    cancel_path = world.media_root / cancel_url.removeprefix("/media/")
    cancel_version = world.client.get(
        f"/api/v1/activities/{cancel_act.id}", headers=headers
    ).json()["version"]

    def fail_delete(_storage: LocalStorage, _kind: MediaKind, _file_id: UUID) -> None:
        raise OSError("Simulated disk failure")

    with monkeypatch.context() as patch:
        patch.setattr(LocalStorage, "delete", fail_delete)
        cancelled = world.client.post(
            f"/api/v1/activities/{cancel_act.id}/cancel",
            headers=headers,
            json={"version": cancel_version, "reason": "Rained out"},
        )
    assert cancelled.status_code == 200
    assert cancelled.json()["cover_url"] is None
    assert world.client.get(cancel_url, headers=headers).status_code == 404
    assert cancel_path.is_file()  # Still on disk because delete raised OSError
    drain_until_idle(drain_outbox, "media.file_deleted")
    assert not cancel_path.exists()


def test_account_deletion_removes_host_draft_and_completed_activity_covers(
    world: CoverWorld,
) -> None:
    host = world.user(name="Leaving Host")
    member = world.user()
    draft = world.activity(host, status="draft", visibility="public")
    completed = world.activity(host, status="published", visibility="public")
    world.rsvp(completed, member, "confirmed")

    draft_url = str(world.upload(draft.id, host)[1]["cover_url"])
    comp_url = str(world.upload(completed.id, host)[1]["cover_url"])
    draft_path = world.media_root / draft_url.removeprefix("/media/")
    comp_path = world.media_root / comp_url.removeprefix("/media/")
    assert draft_path.is_file() and comp_path.is_file()

    # Mark activity completed in the past so account deletion is allowed (no open hosting).
    with Session(get_engine()) as session, session.begin():
        row = session.get_one(Activity, completed.id)
        row.status = "completed"
        past_start = datetime.now(UTC) - timedelta(days=3)
        row.time_range = Range(past_start, past_start + timedelta(hours=2))

    deleted = world.client.request(
        "DELETE",
        "/api/v1/users/me",
        headers=world.headers(host),
        json={"password": PASSWORD},
    )
    assert deleted.status_code == 204

    # Run account deletion cleanup steps.
    account_service.clean_up(host, "test-cover-delete-account")

    assert not draft_path.exists()
    assert not comp_path.exists()
    assert world.client.get(draft_url).status_code == 404
    assert world.client.get(comp_url).status_code == 404

    # Draft is deleted; completed activity remains with Deleted user and null cover_url.
    with Session(get_engine()) as session:
        assert session.get(Activity, draft.id) is None
        kept = session.get_one(Activity, completed.id)
        assert kept.cover_media_id is None
        remaining_media = session.scalars(
            select(MediaFile.id).where(MediaFile.owner_id == host)
        ).all()
        assert remaining_media == []

    view = world.client.get(
        f"/api/v1/activities/{completed.public_slug}", headers=world.headers(member)
    )
    assert view.status_code == 200
    assert view.json()["organiser_deleted"] is True
    assert view.json()["cover_url"] is None


def test_mid_upload_and_db_failure_leave_no_orphan_files(
    world: CoverWorld,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    host = world.user()
    outsider = world.user()
    unverified = world.user(verified=False)
    act = world.activity(host, visibility="public")
    unverified_act = world.activity(unverified, visibility="public")

    # 1. Unauthorized / unverified / invalid format / oversized / malformed leave zero files.
    hidden_draft = world.activity(host, status="draft", visibility="invite_only")
    assert world.upload(act.id, outsider)[0] == 403
    assert world.upload(hidden_draft.id, outsider)[0] == 404
    assert world.upload(unverified_act.id, unverified)[0] == 403
    assert world.upload(act.id, host, b"not an image")[0] == 415
    assert world.upload(act.id, host, b"x" * (5 * 1024 * 1024 + 1))[0] == 413
    bad_ct = world.client.post(
        f"/api/v1/activities/{act.id}/cover",
        headers={**world.headers(host), "Content-Type": "application/octet-stream"},
        content=b"truncated-bytes",
    )
    assert bad_ct.status_code == 422
    assert world.disk_covers() == []

    # 2. Encoder wait timeout returns 503 MEDIA_UNAVAILABLE and leaves zero files on disk.
    with monkeypatch.context() as patch:
        patch.setattr(media_images, "ENCODE_WAIT_TIMEOUT_SECONDS", 0.05)
        assert media_images._ENCODE_SLOT.acquire(blocking=False)
        try:
            busy_status, busy_body = world.upload(act.id, host)
        finally:
            media_images._ENCODE_SLOT.release()
    assert busy_status == 503
    assert busy_body["error"]["code"] == "MEDIA_UNAVAILABLE"  # type: ignore[index]
    assert world.disk_covers() == []

    # 3. DB failure after staging cleans up the staged file so no orphan remains on disk.
    def boom(*_args: object, **_kwargs: object) -> None:
        raise OperationalError("INSERT", {}, Exception("Simulated DB drop"))

    with monkeypatch.context() as patch:
        patch.setattr(activities_service, "enqueue_activity_update", boom)
        failed = world.client.post(
            f"/api/v1/activities/{act.id}/cover",
            headers=world.headers(host),
            files={"file": ("cover.png", _png(), "image/png")},
        )
    assert failed.status_code == 500
    assert world.disk_covers() == []


def test_cover_upload_rate_limit_blocks_11th_upload_in_one_hour(world: CoverWorld) -> None:
    host = world.user()
    act = world.activity(host, visibility="public")
    for idx in range(10):
        status, _ = world.upload(act.id, host, _png("red" if idx % 2 else "blue"))
        assert status == 200
    status, body = world.upload(act.id, host, _png("green"))
    assert status == 429
    assert body["error"]["code"] == "RATE_LIMITED"  # type: ignore[index]
    # Exactly one active cover file on disk; 11th rejected before writing to disk.
    assert len(world.disk_covers()) == 1


def _upload_at(world: CoverWorld, activity_id: UUID, host: UUID, version: int) -> Response:
    response: Response = world.client.post(
        f"/api/v1/activities/{activity_id}/cover",
        params={"version": version},
        headers=world.headers(host),
        files={"file": ("cover.png", _png(), "image/png")},
    )
    return response


def _media_rows(host: UUID) -> int:
    with Session(get_engine()) as session:
        return len(session.scalars(select(MediaFile.id).where(MediaFile.owner_id == host)).all())


def test_an_upload_for_an_older_version_is_refused_and_leaves_nothing(world: CoverWorld) -> None:
    host = world.user()
    act = world.activity(host)

    stale = _upload_at(world, act.id, host, act.version + 1)

    assert (stale.status_code, stale.json()["error"]["code"]) == (409, "STALE_ACTIVITY_VERSION")
    assert world.disk_covers() == [] and _media_rows(host) == 0
    current = _upload_at(world, act.id, host, act.version)
    assert current.status_code == 200, current.json()
    assert current.json()["version"] == act.version + 1


def test_a_photo_that_is_ready_after_the_publish_does_not_replace_anything(
    world: CoverWorld, monkeypatch: pytest.MonkeyPatch
) -> None:
    host = world.user()
    draft = world.activity(host, status="draft")
    staged, published = Event(), Event()
    stage = media_service.stage_image

    def slow(kind: MediaKind, content: bytes) -> tuple[UUID, int]:
        result = stage(kind, content)
        staged.set()
        assert published.wait(20)
        return result

    monkeypatch.setattr(media_service, "stage_image", slow)
    with ThreadPoolExecutor(1) as pool:
        upload = pool.submit(_upload_at, world, draft.id, host, draft.version)
        try:
            assert staged.wait(20)
            response = world.client.post(
                f"/api/v1/activities/{draft.id}/publish",
                headers=world.headers(host),
                json={"version": draft.version},
            )
            assert response.status_code == 200, response.json()
        finally:
            published.set()
        late = upload.result(timeout=20)

    assert (late.status_code, late.json()["error"]["code"]) == (409, "STALE_ACTIVITY_VERSION")
    with Session(get_engine()) as session:
        assert session.get_one(Activity, draft.id).cover_media_id is None
    assert world.disk_covers() == [] and _media_rows(host) == 0
