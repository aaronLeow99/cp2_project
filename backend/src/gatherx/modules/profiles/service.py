from base64 import urlsafe_b64decode, urlsafe_b64encode
from collections import Counter
from datetime import UTC, datetime, timedelta, timezone
from typing import cast
from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.modules.activities import service as activities
from gatherx.modules.activities.schemas import ActivityStatus, HistoryActivity
from gatherx.modules.checkin import service as checkin
from gatherx.modules.checkin.schemas import CurrentLabel
from gatherx.modules.media import service as media
from gatherx.modules.media.exceptions import MediaNotFound
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.profiles.exceptions import InvalidHistoryCursor, ProfileNotFound
from gatherx.modules.profiles.schemas import (
    CategoryCount,
    HeatmapDay,
    HistoryItem,
    HistoryOutcome,
    HistoryPage,
    ProfileRelation,
    ProfileStats,
    ProfileView,
    ShowUpRate,
)
from gatherx.modules.regions import service as regions
from gatherx.modules.rsvp import service as rsvps
from gatherx.modules.rsvp.schemas import Booking, RsvpStatus
from gatherx.modules.users import service as users
from gatherx.modules.users.schemas import ProfileMediaKind, ProfileVisibility

# Malaysia has no daylight saving: a fixed offset is the calendar day people see.
_MYT = timezone(timedelta(hours=8))
# The heatmap shows 20 weeks (ui-spec ActivityStats); the server sends no more than that.
HEATMAP_DAYS = 20 * 7
# The show-up rate stays hidden until it rests on this many verified outcomes (D-09).
MIN_VERIFIED_FOR_RATE = 3
DEFAULT_HISTORY_LIMIT = 20
MAX_HISTORY_LIMIT = 50


def _relation(
    session: Session, viewer: UUID | None, subject: users.ProfileSubject
) -> ProfileRelation:
    if viewer is None:
        return ProfileRelation.ANONYMOUS
    if viewer == subject.id:
        return ProfileRelation.SELF
    if rsvps.shared_activity_users(session, viewer, {subject.id}):
        return ProfileRelation.MEMBER
    return ProfileRelation.OTHER


def _may_open(visibility: ProfileVisibility, relation: ProfileRelation) -> bool:
    if visibility == ProfileVisibility.EVERYONE:
        return True
    if visibility == ProfileVisibility.MEMBERS:
        return relation in (ProfileRelation.SELF, ProfileRelation.MEMBER)
    return relation == ProfileRelation.SELF


def _open(
    session: Session, viewer: UUID | None, username: str
) -> tuple[users.ProfileSubject, ProfileRelation]:
    """The subject and the viewer's relation, or the same 404 for unknown, gone and hidden."""
    subject = users.find_profile_subject(session, username.strip().lower())
    if subject is None:
        raise ProfileNotFound
    relation = _relation(session, viewer, subject)
    if not _may_open(subject.visibility, relation):
        raise ProfileNotFound
    return subject, relation


def get_profile(session: Session, viewer: UUID | None, username: str) -> ProfileView:
    with session.begin():
        subject, relation = _open(session, viewer, username)
        area = (
            regions.area_names(session, {subject.home_area_id}).get(subject.home_area_id)
            if subject.home_area_id
            else None
        )
        return ProfileView(
            username=subject.username,
            display_name=subject.display_name,
            bio=subject.bio,
            avatar_url=media.media_url(ProfileMediaKind.AVATAR, subject.avatar_media_id),
            banner_url=media.media_url(ProfileMediaKind.BANNER, subject.banner_media_id),
            member_since=subject.created_at,
            home_area_name=area,
            location_name=(
                regions.region_name(session, subject.location_id) if subject.location_id else None
            ),
            relation=relation,
            profile_visibility=subject.visibility if relation == ProfileRelation.SELF else None,
        )


def get_media(session: Session, viewer: UUID | None, kind: MediaKind, file_id: UUID) -> bytes:
    if kind is MediaKind.COVER:
        with session.begin():
            if media.owner_id(session, MediaKind.COVER, file_id) is None:
                raise MediaNotFound
            allowed = activities.can_read_cover(
                session,
                file_id,
                viewer,
                current_rsvps=rsvps.limited_activities(viewer) if viewer is not None else None,
                historical_rsvps=(
                    rsvps.historical_activities(viewer) if viewer is not None else None
                ),
                removed_rsvps=rsvps.removed_activities(viewer) if viewer is not None else None,
            )
            if not allowed:
                raise MediaNotFound
        return media.read(MediaKind.COVER, file_id)
    with session.begin():
        owner = media.owner_id(session, kind, file_id)
        subject = users.find_profile_subject_by_id(session, owner) if owner is not None else None
        if subject is None or not _may_open(
            subject.visibility, _relation(session, viewer, subject)
        ):
            raise MediaNotFound
        active = subject.avatar_media_id if kind is MediaKind.AVATAR else subject.banner_media_id
        if active != file_id:
            raise MediaNotFound
    return media.read(kind, file_id)


def _counts_on_profile(booking: Booking, activity: HistoryActivity) -> bool:
    """A cancelled activity and a booking the host removed count nowhere in the profile
    statistics (attendance rate, heatmap, radar), whatever label they carry."""
    return (
        activity.status in (ActivityStatus.PUBLISHED, ActivityStatus.COMPLETED)
        and booking.cancellation_reason != "removed_by_host"
    )


def _counts_for_rate(booking: Booking, activity: HistoryActivity, now: datetime) -> bool:
    if not _counts_on_profile(booking, activity) or activity.ends_at > now:
        return False
    if booking.status == RsvpStatus.CONFIRMED:
        return True
    return (
        booking.status in (RsvpStatus.CANCELLED, RsvpStatus.WITHDRAWN)
        and booking.confirmed_at is not None
        and booking.cancelled_at is not None
        and booking.confirmed_at <= booking.cancelled_at
        and activity.starts_at <= booking.cancelled_at
    )


def get_stats(session: Session, viewer: UUID | None, username: str) -> ProfileStats:
    with session.begin():
        subject, relation = _open(session, viewer, username)
        own = relation == ProfileRelation.SELF
        now = datetime.now(UTC)
        rows = rsvps.user_bookings(
            session,
            subject.id,
            among=None if own else activities.public_ended_activities(now),
            hosted_or_in=None if own else checkin.verified_attended_bookings(),
        )
        bookings = [b for b in rows if not b.is_organiser]
        labels = checkin.current_labels(session, {b.id for b in bookings})
        verified = [b for b in bookings if (label := labels.get(b.id)) and label.verified]
        outcomes = (
            [b for b in verified if labels[b.id].label in ("attended", "no_show")] if own else []
        )
        cards = activities.history_activities(session, {b.activity_id for b in verified})
        # The heatmap and the category radar count host-confirmed attendance only (ui-spec), and
        # like the rate never a cancelled activity or a booking the host removed.
        attended = [
            b
            for b in verified
            if labels[b.id].label == "attended"
            and labels[b.id].host_confirmed
            and _counts_on_profile(b, cards[b.activity_id])
        ]

        today = now.astimezone(_MYT).date()
        first = today - timedelta(days=HEATMAP_DAYS - 1)
        days = Counter(b.starts_at.astimezone(_MYT).date() for b in attended)
        heatmap = [
            HeatmapDay(date=day, count=count)
            for day, count in sorted(days.items())
            if first <= day <= today
        ]
        mix = Counter(cards[b.activity_id].category_id for b in attended)
        categories = [
            CategoryCount(category_id=category, count=count)
            for category, count in sorted(mix.items(), key=lambda item: (-item[1], str(item[0])))
        ]
        rate = None
        counts = Counter(
            labels[b.id].label for b in outcomes if _counts_for_rate(b, cards[b.activity_id], now)
        )
        total = counts.total()
        if total >= MIN_VERIFIED_FOR_RATE:
            rate = ShowUpRate(
                rate=counts["attended"] / total,
                attended=counts["attended"],
                no_show=counts["no_show"],
            )
        return ProfileStats(heatmap=heatmap, categories=categories, show_up_rate=rate)


def _outcome(booking: Booking, label: CurrentLabel | None, now: datetime) -> HistoryOutcome:
    if booking.is_organiser:
        return "hosted"
    if booking.cancellation_reason == "removed_by_host":
        return "removed"
    if booking.status == RsvpStatus.CONFIRMED:
        if label is not None and label.label != "pending":
            return label.label
        return "pending" if booking.ends_at <= now else "going"
    return cast(HistoryOutcome, booking.status.value)


def _encode(booking: Booking) -> str:
    return urlsafe_b64encode(f"{booking.starts_at.isoformat()}|{booking.id}".encode()).decode()


def _decode(cursor: str) -> tuple[datetime, UUID]:
    try:
        start, rsvp_id = urlsafe_b64decode(cursor.encode()).decode().split("|")
        return datetime.fromisoformat(start), UUID(rsvp_id)
    except (ValueError, TypeError) as exc:
        raise InvalidHistoryCursor from exc


def get_history(
    session: Session,
    viewer: UUID | None,
    username: str,
    *,
    cursor: str | None,
    limit: int,
) -> HistoryPage:
    after = _decode(cursor) if cursor else None
    with session.begin():
        subject, relation = _open(session, viewer, username)
        own = relation == ProfileRelation.SELF
        now = datetime.now(UTC)
        rows = rsvps.user_bookings(
            session,
            subject.id,
            among=None if own else activities.listed_ended_activities(now),
            hosted_or_in=None if own else checkin.verified_attended_bookings(),
            after=after,
            limit=limit + 1,
        )
        page = rows[:limit]
        cards = activities.history_activities(session, {b.activity_id for b in page})
        areas = regions.area_names(session, {card.area_id for card in cards.values()})
        labels = checkin.current_labels(session, {b.id for b in page}) if own else {}
        items = [
            HistoryItem(
                activity_id=booking.activity_id,
                public_slug=cards[booking.activity_id].public_slug,
                title=cards[booking.activity_id].title,
                category_id=cards[booking.activity_id].category_id,
                area_name=areas.get(cards[booking.activity_id].area_id),
                starts_at=booking.starts_at,
                ends_at=booking.ends_at,
                status=cards[booking.activity_id].status,
                outcome=_outcome(booking, labels.get(booking.id), now) if own else None,
            )
            for booking in page
        ]
        return HistoryPage(
            items=items, next_cursor=_encode(page[-1]) if len(rows) > limit else None
        )
