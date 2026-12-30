import re
from base64 import b64decode, urlsafe_b64encode
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, time, timedelta, timezone
from hashlib import sha256
from itertools import groupby
from secrets import token_urlsafe
from typing import Literal, NamedTuple, cast
from urllib.parse import quote_plus
from uuid import UUID, uuid4

from pydantic import ValidationError
from redis import Redis
from sqlalchemy import DateTime, Select, Uuid, and_, func, literal, or_, select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session

from gatherx.core.gear import GearItemInput
from gatherx.core.security import InvalidCredentials
from gatherx.core.transactions import retry_on_deadlock
from gatherx.integrations.task_queue import kick_activity_events
from gatherx.modules.activities import limits, repository, tags
from gatherx.modules.activities.exceptions import (
    ActivityCancelled,
    ActivityFeeIncrease,
    ActivityNotFound,
    ActivityPermissionDenied,
    CancellationNotAllowed,
    InvalidActivity,
    InvalidActivityTransition,
    InviteExhausted,
    InviteExpired,
    InviteInvalid,
    InviteRevoked,
    StaleActivityVersion,
    VenueSuperseded,
    VisibilityCannotNarrow,
)
from gatherx.modules.activities.models import Activity, ActivityInvite, Venue, new_public_slug
from gatherx.modules.activities.repository import ActivityAccess, ActivityCursor, ActivityRecord
from gatherx.modules.activities.schemas import (
    ActivityCoverUpload,
    ActivityCreate,
    ActivityFields,
    ActivityPage,
    ActivityPatch,
    ActivitySearch,
    ActivitySort,
    ActivityStatus,
    ActivityView,
    ActivityViewer,
    CancelRequest,
    CandidateActivity,
    CategoryList,
    CategoryView,
    EffectiveCategoryPrefs,
    HistoryActivity,
    HomeCategorySection,
    HomeCategorySections,
    InviteCreate,
    InviteCreated,
    InvitePage,
    InviteView,
    JoinBlocked,
    VenueAddressPatch,
    VenueAddressResult,
    VenueAffectedActivity,
    VenueCreate,
    VenueCreated,
    VenueInput,
    VenueSuggestion,
    VenueView,
    ViewerAction,
    ViewerRole,
    ViewerRsvp,
    Visibility,
)
from gatherx.modules.media import service as media
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.regions import service as regions
from gatherx.modules.regions.exceptions import RegionNotFound
from gatherx.modules.users.schemas import CategoryPrefs, CategorySelection, ProfileVisibility
from gatherx.modules.users.service import (
    DELETED_USER,
    InvalidCategoryPrefs,
    InvalidInterests,
    browse_region_id,
    deleted_account_ids,
    get_display_names,
    hold_active_account,
    is_email_verified,
    profile_visibilities,
    ranking_profile,
    replace_category_prefs,
    replace_category_selection,
    require_verified_email,
)
from gatherx.outbox.repository import enqueue_activity_update, enqueue_chat_notice


@dataclass(frozen=True)
class RsvpActivity:
    id: UUID
    category_id: UUID
    status: ActivityStatus
    version: int
    starts_at: datetime
    time_range: Range[datetime]
    min_players: int
    max_players: int
    waitlist_capacity: int
    level: str
    schedule_version: int
    visibility: Visibility = "public"

    @property
    def ends_at(self) -> datetime:
        end = self.time_range.upper
        assert end is not None
        return end


@dataclass(frozen=True)
class ActivityRsvpHooks:
    reserve_host_seat: Callable[[Session, RsvpActivity, UUID, datetime, str], None]
    confirmed_activities: Callable[[UUID], Select[tuple[UUID]]]
    limited_activities: Callable[[UUID], Select[tuple[UUID]]]
    historical_activities: Callable[[UUID], Select[tuple[UUID]]]
    removed_activities: Callable[[UUID], Select[tuple[UUID]]]
    has_confirmed_participant: Callable[[Session, UUID], bool]
    can_cancel_after_start: Callable[[Session, RsvpActivity, datetime], bool]
    change: Callable[[Session, RsvpActivity, RsvpActivity, UUID, str, datetime], None]
    # The actor is None when the owner's server command takes the activity down.
    withdraw: Callable[[Session, UUID, UUID | None, str, datetime], None]
    attendance: Callable[[Session, RsvpActivity, RsvpActivity, datetime], None]
    record_chat_cancellation: Callable[[Session, UUID, datetime, str], None]
    # (seats taken, waitlisted) per activity id, for the ids given; one query.
    seat_counts: Callable[[Session, Sequence[UUID]], Mapping[UUID, tuple[int, int]]]
    occupied_counts: Callable[[], Select[tuple[UUID, int]]]
    # The ids, of those given, where the user holds a seat (confirmed or offered, INV-19).
    venue_member_activities: Callable[[UUID], Select[tuple[UUID]]]
    # The user's active RSVP per activity, of the ids given; one query (T-W3.02).
    viewer_rsvps: Callable[[Session, UUID, Sequence[UUID]], Mapping[UUID, ViewerRsvp]]
    # The ids, of those given, where the user is a member: a live seat, or a seat that kept read
    # access after the activity was cancelled (T-W6.01); one query.
    member_activities: Callable[[Session, UUID, Sequence[UUID]], set[UUID]]
    # The users, of those given, who ever held or hosted a seat in an activity the viewer also
    # held or hosted a seat in (T-W6.01); one query.
    shared_hosts: Callable[[Session, UUID, set[UUID]], set[UUID]]
    # The user's last given RSVP level per category, to pre-fill a join (ADR 0026); one query.
    last_levels: Callable[[Session, UUID], Mapping[UUID, str]]


@dataclass(frozen=True)
class _ViewerContext:
    """What deciding `ActivityView.viewer` needs, read once per page (T-W3.02)."""

    user_id: UUID
    verified: bool
    last_levels: Mapping[UUID, str]
    rsvps: Mapping[UUID, ViewerRsvp]
    now: datetime
    invited: bool = False
    hooks: ActivityRsvpHooks | None = None
    # Where the host removed the viewer: they cannot join there again.
    removed: frozenset[UUID] = frozenset()


def _viewer_context(
    session: Session,
    user_id: UUID,
    activity_ids: Sequence[UUID],
    rsvp_hooks: ActivityRsvpHooks | None,
) -> _ViewerContext:
    return _ViewerContext(
        user_id=user_id,
        verified=is_email_verified(session, user_id),
        last_levels=rsvp_hooks.last_levels(session, user_id) if rsvp_hooks else {},
        rsvps=rsvp_hooks.viewer_rsvps(session, user_id, activity_ids) if rsvp_hooks else {},
        now=datetime.now(UTC),
        hooks=rsvp_hooks,
        removed=frozenset(
            session.scalars(
                select(Activity.id).where(
                    Activity.id.in_(activity_ids),
                    Activity.id.in_(rsvp_hooks.removed_activities(user_id)),
                )
            )
        )
        if rsvp_hooks
        else frozenset(),
    )


def _join_blocked(
    activity: Activity, seats: tuple[int, int], context: _ViewerContext
) -> JoinBlocked | None:
    """The same checks as `POST /activities/{id}/rsvps`, in the same order of importance."""
    if activity.status == ActivityStatus.CANCELLED:
        return JoinBlocked.CANCELLED
    if activity.status != ActivityStatus.PUBLISHED or context.now >= activity.starts_at:
        return JoinBlocked.STARTED
    if activity.id in context.removed:
        return JoinBlocked.REMOVED
    if activity.visibility == "invite_only" and not context.invited:
        return JoinBlocked.INVITE_REQUIRED
    if not context.verified:
        return JoinBlocked.EMAIL_NOT_VERIFIED
    # A level never blocks joining: a mismatch is only a note (ADR 0026 decision 4).
    taken, waiting = seats
    if taken >= activity.max_players and waiting >= activity.waitlist_capacity:
        return JoinBlocked.FULL
    return None


def _viewer(activity: Activity, seats: tuple[int, int], context: _ViewerContext) -> ActivityViewer:
    """Role and allowed actions, decided here so the web never decides them (T-W3.02)."""
    viewer = _role(activity, seats, context)
    last = context.last_levels.get(activity.category_id)
    return viewer.model_copy(update={"last_level": last}) if last is not None else viewer


def _role(activity: Activity, seats: tuple[int, int], context: _ViewerContext) -> ActivityViewer:
    rsvp = context.rsvps.get(activity.id)
    if activity.organiser_id == context.user_id:
        return ActivityViewer(
            role=ViewerRole.HOST, rsvp=rsvp, actions=[ViewerAction.MANAGE], join_blocked=None
        )
    upcoming = activity.status == ActivityStatus.PUBLISHED and context.now < activity.starts_at
    if rsvp is None:
        blocked = _join_blocked(activity, seats, context)
        actions = []
        if blocked is None:
            seat_free = seats[0] < activity.max_players
            actions = [ViewerAction.JOIN if seat_free else ViewerAction.JOIN_WAITLIST]
        return ActivityViewer(
            role=ViewerRole.VISITOR, rsvp=None, actions=actions, join_blocked=blocked
        )
    if rsvp.status == "offered":
        open_offer = (
            activity.status == ActivityStatus.PUBLISHED
            and rsvp.offer_expires_at is not None
            and context.now < rsvp.offer_expires_at
        )
        return ActivityViewer(
            role=ViewerRole.OFFERED,
            rsvp=rsvp,
            actions=[ViewerAction.ACCEPT_OFFER, ViewerAction.DECLINE_OFFER] if open_offer else [],
            join_blocked=None,
        )
    role = ViewerRole.MEMBER if rsvp.status == "confirmed" else ViewerRole.WAITLISTED
    return ActivityViewer(
        role=role,
        rsvp=rsvp,
        actions=[ViewerAction.LEAVE] if upcoming else [],
        join_blocked=None,
    )


def lock_for_rsvp(session: Session, activity_id: UUID) -> RsvpActivity:
    activity = repository.lock_activity(session, activity_id)
    if activity is None:
        raise ActivityNotFound
    return _rsvp_activity(activity)


def read_for_rsvp(session: Session, activity_id: UUID) -> RsvpActivity:
    activity = repository.find_activity(session, activity_id)
    if activity is None:
        raise ActivityNotFound
    return _rsvp_activity(activity)


def _rsvp_activity(activity: Activity) -> RsvpActivity:
    return RsvpActivity(
        activity.id,
        activity.category_id,
        ActivityStatus(activity.status),
        activity.version,
        activity.starts_at,
        activity.time_range,
        activity.min_players,
        activity.max_players,
        activity.waitlist_capacity,
        activity.level,
        activity.schedule_version,
        cast(Visibility, activity.visibility),
    )


@dataclass(frozen=True)
class GearActivity:
    id: UUID
    host_id: UUID
    status: str
    starts_at: datetime
    ends_at: datetime


def gear_activity(session: Session, activity_id: UUID, *, write: bool) -> GearActivity | None:
    """Hold the activity row across membership and the private gear projection."""
    activity = session.scalar(
        select(Activity).where(Activity.id == activity_id).with_for_update(read=not write)
    )
    if activity is None:
        return None
    return GearActivity(
        activity.id, activity.organiser_id, activity.status, activity.starts_at, activity.ends_at
    )


@dataclass(frozen=True)
class TeamActivity:
    id: UUID
    host_id: UUID
    category_id: UUID
    level: str
    teams_enabled: bool
    status: str
    starts_at: datetime
    ends_at: datetime


def team_activity(session: Session, activity_id: UUID, *, write: bool) -> TeamActivity | None:
    """Hold the activity row across membership and the teams."""
    activity = session.scalar(
        select(Activity).where(Activity.id == activity_id).with_for_update(read=not write)
    )
    if activity is None:
        return None
    return TeamActivity(
        activity.id,
        activity.organiser_id,
        activity.category_id,
        activity.level,
        activity.teams_enabled,
        activity.status,
        activity.starts_at,
        activity.ends_at,
    )


def completed_with_teams(category_id: UUID) -> Select[tuple[UUID]]:
    """Where people of this category played in teams before."""
    return select(Activity.id).where(
        Activity.category_id == category_id,
        Activity.status == ActivityStatus.COMPLETED,
        Activity.teams_enabled,
    )


@dataclass(frozen=True)
class NoticeActivity:
    """What a notification email says about an activity: no address, venue or reason (INV-20)."""

    id: UUID
    title: str
    public_slug: str
    status: str
    starts_at: datetime
    ends_at: datetime
    schedule_version: int
    taken_down: bool = False  # cancelled by the owner's server command, not by the host

    @classmethod
    def from_activity(cls, activity: Activity) -> "NoticeActivity":
        return cls(
            activity.id,
            activity.title,
            activity.public_slug,
            activity.status,
            activity.starts_at,
            activity.ends_at,
            activity.schedule_version,
            activity.cancelled_by_takedown,
        )


def calendar_activity(
    session: Session,
    reference: str,
    user_id: UUID,
    current_rsvps: Select[tuple[UUID]],
    confirmed_rsvps: Select[tuple[UUID]],
) -> NoticeActivity:
    """Read the export fields in the same snapshot as the host or RSVP access check."""
    if _SLUG_PATTERN.fullmatch(reference):
        match = Activity.public_slug == reference
    else:
        try:
            match = Activity.id == UUID(reference)
        except ValueError:
            raise ActivityNotFound from None
    activity = session.scalar(
        select(Activity).where(
            match,
            Activity.status.in_((ActivityStatus.PUBLISHED, ActivityStatus.COMPLETED)),
            or_(
                Activity.organiser_id == user_id,
                and_(Activity.taken_down_at.is_(None), Activity.id.in_(current_rsvps)),
                Activity.id.in_(confirmed_rsvps),
            ),
        )
    )
    if activity is None:
        raise ActivityNotFound
    return NoticeActivity.from_activity(activity)


def notice_activity(session: Session, activity_id: UUID) -> NoticeActivity | None:
    return notice_activities(session, [activity_id]).get(activity_id)


def notice_activities(session: Session, activity_ids: Sequence[UUID]) -> dict[UUID, NoticeActivity]:
    """`NoticeActivity` for each id that exists, in one query (the notification list, T-W5.02)."""
    if not activity_ids:
        return {}
    activities = session.scalars(select(Activity).where(Activity.id.in_(set(activity_ids))))
    return {activity.id: NoticeActivity.from_activity(activity) for activity in activities}


def finished_activities(cutoff: datetime) -> Select[tuple[UUID]]:
    return select(Activity.id).where(
        func.coalesce(Activity.cancelled_at, func.upper(Activity.time_range)) <= cutoff
    )


def chat_anchor(session: Session, activity_id: UUID, *, write: bool) -> datetime | None:
    """Lock lifecycle and RSVP membership before reading a private conversation."""
    return session.scalar(
        select(func.coalesce(Activity.cancelled_at, func.upper(Activity.time_range)))
        .where(Activity.id == activity_id)
        .with_for_update(read=not write)
    )


def lock_chat_for_notice(
    session: Session, activity_id: UUID, clock: Callable[[], datetime]
) -> datetime | None:
    """Lock a chat for a queued notice and give the time it is written, or None to drop it.

    The activity row is locked FOR UPDATE, as a member's message locks it (`chat_anchor` with
    write), and the clock is read only once the lock is held, so the messages of one chat are
    written in the order of their times (ADR 0020 amendment, 2026-12-23). The chat takes the
    notice while it exists, is not cancelled and is inside its 30-day retention; a cancelled
    chat got its notice in the cancellation transaction, so later ones are dropped.
    """
    row = session.execute(
        select(
            func.coalesce(Activity.cancelled_at, func.upper(Activity.time_range)),
            Activity.status,
        )
        .where(Activity.id == activity_id)
        .with_for_update()
    ).one_or_none()
    if row is None:
        return None
    now = clock()
    anchor, status = row
    if status == ActivityStatus.CANCELLED or anchor <= now - timedelta(days=30):
        return None
    return now


def socket_rooms(
    session: Session,
    user_ids: set[UUID],
    membership: Select[tuple[UUID, UUID, datetime | None]],
    cutoff: datetime,
    activity_id: UUID | None,
) -> list[tuple[UUID, UUID, bool, datetime, datetime | None]]:
    seats = membership.subquery()
    ends = func.upper(Activity.time_range)
    active = Activity.status.in_(("published", "completed")) & (ends > cutoff)
    if activity_id is not None:
        active = active & (Activity.id == activity_id)
    hosts = select(
        Activity.organiser_id,
        Activity.id,
        literal(True),
        ends,
        literal(None, DateTime(timezone=True)),
    ).where(active, Activity.organiser_id.in_(user_ids))
    members = (
        select(seats.c.user_id, Activity.id, literal(False), ends, seats.c.offer_until)
        .join(Activity, Activity.id == seats.c.activity_id)
        .where(active, seats.c.user_id != Activity.organiser_id)
    )
    return [
        (user_id, room_id, host, ends_at, offer_until)
        for user_id, room_id, host, ends_at, offer_until in session.execute(
            hosts.union_all(members)
        )
    ]


def chat_activities(
    user_id: UUID, membership: Select[tuple[UUID, datetime, bool, bool]], cutoff: datetime
) -> Select[tuple[UUID, str, str, datetime, datetime, str]]:
    seats = membership.subquery()
    return (
        select(
            Activity.id.label("activity_id"),
            Activity.public_slug,
            Activity.title,
            func.coalesce(seats.c.joined_at, Activity.created_at).label("joined_at"),
            func.upper(Activity.time_range).label("ends_at"),
            Activity.status,
        )
        .outerjoin(seats, seats.c.activity_id == Activity.id)
        .where(
            Activity.status.in_(("published", "completed", "cancelled")),
            func.coalesce(Activity.cancelled_at, func.upper(Activity.time_range)) > cutoff,
            or_(
                Activity.organiser_id == user_id,
                and_(Activity.status != "cancelled", seats.c.live),
                and_(Activity.status == "cancelled", seats.c.withdrawn_on_cancel),
            ),
        )
    )


def _visible(status: str, visibility: str, *, owner: bool, current: bool, historical: bool) -> bool:
    if owner:
        return True
    if status == ActivityStatus.PUBLISHED:
        return visibility != "invite_only" or current
    return status in (ActivityStatus.CANCELLED, ActivityStatus.COMPLETED) and historical


def require_roster_access(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    current: Select[tuple[UUID]],
    historical: Select[tuple[UUID]],
) -> None:
    if is_activity_owner(session, activity_id, user_id):
        return
    record = repository.read_activity(
        session,
        activity_id,
        ActivityAccess(user_id, current_rsvps=current, historical_rsvps=historical),
    )
    if (
        record
        and not record[0].members_only
        and _visible(
            record[0].status,
            record[0].visibility,
            owner=False,
            current=record[-3],
            historical=record[-2],
        )
    ):
        raise ActivityPermissionDenied
    raise ActivityNotFound


def organiser_ids(session: Session, ids: set[UUID]) -> dict[UUID, UUID]:
    """The host of each activity given, in one query."""
    return repository.organiser_ids(session, ids) if ids else {}


def public_ended_activities(now: datetime) -> Select[tuple[UUID]]:
    """Public activities that already took place (not cancelled): what a profile may list."""
    return repository.public_ended(now)


def listed_ended_activities(now: datetime) -> Select[tuple[UUID]]:
    """Those of `public_ended_activities` that others may see by name: none that was taken down.

    The profile statistics keep counting it, because its attendance stays."""
    ended = repository.public_ended(now)
    return ended.where(ended.selected_columns[0].in_(repository.not_taken_down()))


def history_activities(session: Session, ids: set[UUID]) -> dict[UUID, HistoryActivity]:
    """The fields a profile history shows for each activity, in one query."""
    if not ids:
        return {}
    return {
        activity.id: HistoryActivity(
            id=activity.id,
            public_slug=activity.public_slug,
            title=activity.title,
            category_id=activity.category_id,
            area_id=area_id,
            starts_at=activity.starts_at,
            ends_at=activity.ends_at,
            status=ActivityStatus(activity.status),
        )
        for activity, area_id in repository.history_rows(session, ids)
    }


def is_activity_owner(session: Session, activity_id: UUID, user_id: UUID) -> bool:
    return repository.is_owned(session, activity_id, user_id)


def booked_activities(session: Session, ids: set[UUID]) -> dict[UUID, tuple[str, datetime]]:
    return repository.booking_details(session, ids)


def _fields(activity: Activity) -> ActivityFields:
    return ActivityFields.model_validate(activity)


_MAPS_SEARCH = "https://www.google.com/maps/search/?api=1&query="


def open_hosting(session: Session, user_id: UUID, now: datetime) -> list[NoticeActivity]:
    """The activities that keep a host from deleting the account (ADR 0028, decision 2)."""
    return [
        NoticeActivity.from_activity(row) for row in repository.open_hosting(session, user_id, now)
    ]


def forget_hosting(session: Session, user_id: UUID) -> None:
    """Delete a deleted host's drafts and the private fields of the activities that stay.

    One activity per transaction (L1). The title and the description are history and stay."""
    with session.begin():
        activity_ids = repository.private_hosting(session, user_id)
    for activity_id in activity_ids:
        with session.begin():
            activity = repository.lock_activity(session, activity_id)
            if activity is None:
                continue
            if activity.status == ActivityStatus.DRAFT:
                session.delete(activity)
                continue
            activity.payment_note = activity.meeting_point = None
            activity.create_key = activity.create_fingerprint = None
            activity.cover_media_id = None


def forget_invite_uses(session: Session, user_id: UUID) -> None:
    repository.delete_redemptions(session, user_id)


def retire_venues(session: Session, user_id: UUID, now: datetime) -> None:
    """Take a deleted account's venues out of use, and clear the addresses nobody needs.

    An activity that has not ended keeps its address: its members have to find the place. The
    daily purge clears that venue later (`clear_retired_addresses`)."""
    with session.begin():
        # A new activity holds its venue until it commits, so the next statement sees it.
        repository.retire_venues(session, user_id, now)
        repository.clear_addresses(session, select(literal(user_id, Uuid)), now)


def clear_retired_addresses(session: Session, now: datetime) -> int:
    """Clear what deleted accounts left for activities that have ended since."""
    with session.begin():
        return repository.clear_addresses(session, deleted_account_ids(), now)


def maps_url(name: str, address: str) -> str:
    """A Google Maps search for the venue: a plain link, no map SDK and no geocoding."""
    return _MAPS_SEARCH + quote_plus(f"{name}, {address}")


class HostName(NamedTuple):
    """The host's name as one viewer may see it."""

    name: str
    hidden: bool = False
    deleted: bool = False


def _view(
    record: ActivityRecord,
    seats: tuple[int, int],
    centroids: Mapping[UUID, tuple[float, float]],
    host: HostName,
    viewer: _ViewerContext,
    show_cancellation: bool,
    asks_level: bool,
    show_meeting_point: bool,
) -> ActivityView:
    activity, venue, latitude, longitude, address, payment_note, *_ = record
    precision: Literal["exact", "area"] = "exact"
    if latitude is None or longitude is None:
        latitude, longitude = centroids[venue.area_id]
        precision = "area"
    return ActivityView(
        **_fields(activity).model_dump(),
        id=activity.id,
        organiser_id=activity.organiser_id,
        organiser_name=host.name,
        organiser_hidden=host.hidden,
        organiser_deleted=host.deleted,
        payment_note=payment_note,
        meeting_point=activity.meeting_point
        if show_meeting_point and address is not None
        else None,
        tags=activity.tags,
        visibility=cast(Visibility, activity.visibility),
        cover_url=media.media_url(MediaKind.COVER, activity.cover_media_id),
        venue=VenueView(
            id=venue.id,
            name=venue.name,
            area_id=venue.area_id,
            address=address,
            latitude=latitude,
            longitude=longitude,
            location_precision=precision,
            maps_url=maps_url(venue.name, address) if address else None,
        ),
        status=ActivityStatus(activity.status),
        version=activity.version,
        cancelled_at=activity.cancelled_at,
        cancellation_reason=activity.cancellation_reason if show_cancellation else None,
        public_slug=activity.public_slug,
        confirmed_count=seats[0],
        waitlist_count=seats[1],
        viewer=_viewer(activity, seats, viewer),
        asks_level=asks_level,
    )


HOST_PLACEHOLDER = "Host"


def _host_names(
    session: Session, records: Sequence[ActivityRecord], viewer: _ViewerContext
) -> dict[UUID, HostName]:
    """The host's name per activity as this viewer may see it.

    A `private` host is shown by name only to people inside the activity; a `members` host also to
    anyone who ever shared an activity with them (T-W6.01). Whatever the page size, at most four
    queries: names, visibilities, memberships, shared activities.
    """
    hosts = {row[0].organiser_id for row in records}
    names = {
        host: HostName(name) if name is not None else HostName(DELETED_USER, deleted=True)
        for host, name in get_display_names(session, hosts).items()
    }
    shown = {row[0].id: names[row[0].organiser_id] for row in records}
    others = hosts - {viewer.user_id}
    if not others or viewer.hooks is None:
        return shown
    visibility = profile_visibilities(session, others)
    covered = [
        row[0]
        for row in records
        if visibility.get(row[0].organiser_id, ProfileVisibility.EVERYONE)
        != ProfileVisibility.EVERYONE
        and row[0].organiser_id != viewer.user_id
    ]
    if not covered:
        return shown
    inside = viewer.hooks.member_activities(session, viewer.user_id, [a.id for a in covered])
    outside = [a for a in covered if a.id not in inside]
    friends = viewer.hooks.shared_hosts(
        session,
        viewer.user_id,
        {
            a.organiser_id
            for a in outside
            if visibility[a.organiser_id] == ProfileVisibility.MEMBERS
        },
    )
    for activity in outside:
        if (
            visibility[activity.organiser_id] == ProfileVisibility.MEMBERS
            and activity.organiser_id in friends
        ):
            continue
        shown[activity.id] = HostName(HOST_PLACEHOLDER, hidden=True)
    return shown


def _views(
    session: Session,
    records: Sequence[ActivityRecord],
    seats: Mapping[UUID, tuple[int, int]],
    viewer: _ViewerContext,
    *,
    show_cancellation: bool = False,
    show_meeting_point: bool = False,
) -> list[ActivityView]:
    areas = {venue.area_id for _, venue, lat, lon, *_ in records if lat is None or lon is None}
    centroids = regions.area_centroids(session, areas)
    names = _host_names(session, records, viewer)
    asking = repository.categories_asking_level(session, {row[0].category_id for row in records})
    return [
        _view(
            row,
            seats[row[0].id],
            centroids,
            names[row[0].id],
            viewer,
            show_cancellation,
            row[0].category_id in asking,
            show_meeting_point,
        )
        for row in records
    ]


def _access(user_id: UUID, hooks: ActivityRsvpHooks) -> ActivityAccess:
    return ActivityAccess(
        user_id,
        hooks.venue_member_activities(user_id),
        hooks.confirmed_activities(user_id),
        hooks.limited_activities(user_id),
        hooks.historical_activities(user_id),
        hooks.removed_activities(user_id),
    )


def _view_by_id(
    session: Session, activity_id: UUID, user_id: UUID, rsvp_hooks: ActivityRsvpHooks | None
) -> ActivityView:
    """The host's view after a write. `None` hooks: a just-created activity, no RSVPs yet."""
    record = repository.read_activity(session, activity_id, ActivityAccess(user_id))
    if record is None:
        raise ActivityNotFound
    seats = rsvp_hooks.seat_counts(session, [activity_id]) if rsvp_hooks else {activity_id: (0, 0)}
    host = _viewer_context(session, record[0].organiser_id, [activity_id], rsvp_hooks)
    return _views(session, [record], seats, host, show_cancellation=True, show_meeting_point=True)[
        0
    ]


def _check_references(session: Session, category_id: UUID, venue_id: UUID) -> None:
    if not repository.references_exist(session, category_id, venue_id):
        raise InvalidActivity


def _addressed_venue(session: Session, venue_id: UUID) -> Venue:
    """A venue people can still be sent to: its address was not cleared (ADR 0028).

    It is not cleared before the caller's transaction ends either (`clear_addresses`)."""
    venue = session.get_one(Venue, venue_id, with_for_update={"read": True}, populate_existing=True)
    if venue.address is None:
        raise InvalidActivity
    return venue


def activity_categories(session: Session, activity_ids: Iterable[UUID]) -> dict[UUID, UUID]:
    return repository.activity_categories(session, activity_ids)


def category_asks_level(session: Session, category_id: UUID) -> bool:
    """Whether a participant gives their own level when joining this category (ADR 0026)."""
    return repository.category_asks_level(session, category_id)


def list_categories(session: Session) -> CategoryList:
    return CategoryList(
        items=[CategoryView.model_validate(row) for row in repository.list_categories(session)]
    )


_SLUG_PATTERN = re.compile(r"[0-9A-Za-z]{10}")


def list_venues(
    session: Session,
    user_id: UUID,
    area_id: UUID | None,
    hooks: ActivityRsvpHooks,
    *,
    owned_only: bool = False,
    q: str | None = None,
) -> list[VenueSuggestion]:
    with session.begin():
        if area_id is not None and not regions.is_area(session, area_id):
            raise InvalidActivity
        visible = repository.readable_venues(user_id, hooks.venue_member_activities(user_id))
        if owned_only:
            visible = visible.where(Venue.created_by == user_id)
        rows = repository.search_venues(session, visible, area_id, q.strip() if q else None)
        return [VenueSuggestion.model_validate(row) for row in rows]


def create_venue(
    session: Session, user_id: UUID, data: VenueCreate, redis: Redis, key: str | None
) -> VenueCreated:
    limits.validate_venue(data.name, data.address)
    with session.begin():
        require_verified_email(session, user_id)
        if not regions.is_area(session, data.area_id):
            raise InvalidActivity
        existing = repository.find_active_venue(session, user_id, data.area_id, data.name)
        if existing is not None:
            return _created_venue(existing, data.address)
    fingerprint = sha256(data.model_dump_json().encode()).hexdigest()
    limits.limit_create(redis, user_id, "venue", f"venue:{key}" if key else None, fingerprint)
    with session.begin():
        require_verified_email(session, user_id)
        venue_id = repository.add_venue(
            session, user_id, data.area_id, data.name, data.address, None
        )
        return _created_venue(session.get_one(Venue, venue_id), data.address)


def _created_venue(venue: Venue, requested_address: str) -> VenueCreated:
    assert venue.address is not None  # ck_venues_address: this one is in use
    conflict = venue.address != requested_address
    return VenueCreated(
        id=venue.id,
        area_id=venue.area_id,
        name=venue.name,
        address=venue.address,
        address_conflict=conflict,
        existing_address=venue.address if conflict else None,
    )


def _venue_move_plan(
    session: Session, user_id: UUID, venue_id: UUID, patch: VenueAddressPatch
) -> tuple[Venue, list[Activity], datetime]:
    venue = repository.lock_venue_owner(session, venue_id, user_id)
    if venue is None:
        raise ActivityNotFound
    if venue.superseded_at is not None:
        raise VenueSuperseded
    now = datetime.now(UTC)
    if patch.address == venue.address:
        return venue, [], now
    limits.validate_venue(venue.name, patch.address)
    activities = repository.lock_venue_moves(session, venue.id, user_id, now)
    now = datetime.now(UTC)
    return venue, [activity for activity in activities if activity.starts_at > now], now


def _venue_move_preview(
    venue: Venue, activities: list[Activity], patch: VenueAddressPatch
) -> VenueAddressResult | None:
    if patch.address == venue.address:
        return VenueAddressResult(
            venue=VenueSuggestion.model_validate(venue),
            requires_confirmation=False,
            affected_activities=[],
        )
    current = {activity.id: activity.version for activity in activities}
    expected = patch.confirm if patch.confirm is not None else {}
    if current == expected:
        return None
    return VenueAddressResult(
        venue=VenueSuggestion.model_validate(venue),
        requires_confirmation=True,
        affected_activities=[VenueAffectedActivity.model_validate(row) for row in activities],
    )


@retry_on_deadlock
def replace_venue_address(
    session: Session,
    user_id: UUID,
    venue_id: UUID,
    patch: VenueAddressPatch,
    hooks: ActivityRsvpHooks,
    request_id: str,
    redis: Redis,
) -> VenueAddressResult:
    with session.begin():
        venue, activities, _ = _venue_move_plan(session, user_id, venue_id, patch)
        preview = _venue_move_preview(venue, activities, patch)
        if preview is not None:
            return preview
    # An active venue can be replaced only once. Keep retries and competing
    # confirmations for that venue on the same slot.
    limits.limit_create(redis, user_id, "venue", f"replacement:{venue_id}", str(venue_id))
    published_moved = False
    with session.begin():
        venue, activities, now = _venue_move_plan(session, user_id, venue_id, patch)
        preview = _venue_move_preview(venue, activities, patch)
        if preview is not None:
            return preview
        venue.superseded_at = now
        session.flush()
        replacement = Venue(
            id=uuid4(),
            name=venue.name,
            address=patch.address,
            area_id=venue.area_id,
            created_by=user_id,
            location=None,
        )
        session.add(replacement)
        session.flush()
        for activity in activities:
            previous = _rsvp_activity(activity)
            activity.venue_id = replacement.id
            activity.version += 1
            activity.updated_at = now
            if activity.status == ActivityStatus.PUBLISHED:
                activity.schedule_version += 1
                proposed = _rsvp_activity(activity)
                hooks.change(session, previous, proposed, user_id, request_id, now)
                hooks.attendance(session, previous, proposed, now)
                enqueue_activity_update(
                    session, activity.id, activity.status, activity.version, request_id
                )
                _enqueue_venue_notice(session, activity, request_id)
                published_moved = True
        result = VenueAddressResult(
            venue=VenueSuggestion.model_validate(replacement),
            requires_confirmation=False,
            affected_activities=[VenueAffectedActivity.model_validate(row) for row in activities],
        )
    if published_moved:
        kick_activity_events(request_id)
    return result


def _require_visible_venue(
    session: Session, user_id: UUID, venue_id: UUID, hooks: ActivityRsvpHooks
) -> None:
    visible = repository.readable_venues(user_id, hooks.venue_member_activities(user_id))
    # Keep the venue active through creation or reassignment. A concurrent
    # replacement must include any attached activities in its confirmation.
    if session.scalar(visible.where(Venue.id == venue_id).with_for_update(read=True)) is None:
        raise ActivityNotFound


def _add_venue(session: Session, creator: UUID, data: VenueInput, area_id: UUID) -> UUID:
    """An inline venue (Android) goes in the area nearest its point."""
    point = f"SRID=4326;POINT({data.longitude} {data.latitude})"
    return repository.add_venue(session, creator, area_id, data.name, data.address, point)


# Two teams of two (ADR 0030 decision 1).
TEAMS_MIN_PLAYERS = 4


def _teams_possible(session: Session, fields: ActivityFields) -> bool:
    return fields.max_players >= TEAMS_MIN_PLAYERS and category_asks_level(
        session, fields.category_id
    )


CreateGear = Callable[[Session, UUID, UUID, list[GearItemInput]], None]


def _create_fingerprint(data: ActivityCreate) -> str:
    fields = {"gear_items", "meeting_point", "tags", "teams_enabled"}
    exclude = {name for name in fields if not getattr(data, name)}
    return sha256(data.model_dump_json(exclude=exclude).encode()).hexdigest()


def _replay(
    session: Session, user_id: UUID, key: str | None, fingerprint: str, hooks: ActivityRsvpHooks
) -> ActivityView | None:
    if key is None:
        return None
    existing = repository.find_create_replay(session, user_id, key)
    if existing is None:
        return None
    if existing.create_fingerprint != fingerprint:
        raise InvalidActivity
    return _view_by_id(session, existing.id, user_id, hooks)


def _activity_tags(
    session: Session, category_id: UUID, requested: list[str], *, drop_inapplicable: bool = False
) -> list[str]:
    if not requested:
        return []
    category = repository.category_code(session, category_id)
    if category is None or any(not tags.is_known(code) for code in requested):
        raise InvalidActivity
    applicable = [code for code in requested if tags.applies_to(code, category)]
    if not drop_inapplicable and len(applicable) != len(requested):
        raise InvalidActivity
    return applicable


def create_activity(
    session: Session,
    user_id: UUID,
    data: ActivityCreate,
    hooks: ActivityRsvpHooks,
    create_key: str | None = None,
    create_gear: CreateGear | None = None,
    *,
    redis: Redis,
) -> ActivityView:
    fingerprint = _create_fingerprint(data)
    inline_area_id = None
    creates_venue = False
    with session.begin():
        require_verified_email(session, user_id)
        replay = _replay(session, user_id, create_key, fingerprint, hooks)
        if replay is not None:
            return replay
        if data.venue is not None:
            limits.validate_venue(data.venue.name, data.venue.address)
            inline_area_id = regions.nearest_area(
                session, data.venue.latitude, data.venue.longitude
            )
            creates_venue = (
                repository.find_active_venue(session, user_id, inline_area_id, data.venue.name)
                is None
            )

    limits.validate_activity(data, ActivityFields.model_fields, datetime.now(UTC))
    limits.validate_payment_note(data.payment_note)
    limits.limit_create(redis, user_id, "activity", create_key, fingerprint)
    if creates_venue:
        inline_key = f"inline:{create_key}" if create_key else None
        limits.limit_create(redis, user_id, "venue", inline_key, fingerprint)

    with session.begin():
        require_verified_email(session, user_id)
        replay = _replay(session, user_id, create_key, fingerprint, hooks)
        if replay is not None:
            return replay
        if data.venue is not None:
            assert inline_area_id is not None
            venue_id = _add_venue(session, user_id, data.venue, inline_area_id)
        else:
            assert data.venue_id is not None
            venue_id = data.venue_id
            _require_visible_venue(session, user_id, venue_id, hooks)
        _check_references(session, data.category_id, venue_id)
        if data.teams_enabled and not _teams_possible(session, data):
            raise InvalidActivity
        if data.tags:
            _activity_tags(session, data.category_id, data.tags)
        activity = Activity(
            id=uuid4(),
            organiser_id=user_id,
            create_key=create_key,
            create_fingerprint=fingerprint if create_key is not None else None,
            venue_id=venue_id,
            time_range=Range(data.starts_at, data.ends_at),
            payment_note=data.payment_note if data.fee_minor_units else None,
            **data.model_dump(
                exclude={"venue_id", "venue", "starts_at", "ends_at", "gear_items", "payment_note"}
            ),
        )
        repository.add_with_new_slug(session, activity, new_public_slug)
        if data.gear_items:
            assert create_gear is not None
            create_gear(session, activity.id, user_id, data.gear_items)
        return _view_by_id(session, activity.id, user_id, None)


def _lock_current(
    session: Session, user_id: UUID, activity_id: UUID, version: int, hooks: ActivityRsvpHooks
) -> Activity:
    activity = repository.lock_owned_activity(session, activity_id, user_id)
    if activity is None:
        require_roster_access(
            session,
            activity_id,
            user_id,
            hooks.limited_activities(user_id),
            hooks.historical_activities(user_id),
        )
        raise ActivityNotFound
    if not hold_active_account(session, user_id):
        # Nothing is published for a host whose deletion has committed; one that waits for this
        # transaction then finds the activity (L1).
        raise InvalidCredentials
    if activity.version != version:
        raise StaleActivityVersion
    if activity.status == ActivityStatus.CANCELLED:
        raise ActivityCancelled
    if activity.status == ActivityStatus.COMPLETED or activity.taken_down_at is not None:
        # Taken down after its end: a new time must not bring it back, and a cancellation must not
        # change its attendance.
        raise InvalidActivityTransition
    return activity


@retry_on_deadlock
def update_activity(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    patch: ActivityPatch,
    rsvp_hooks: ActivityRsvpHooks,
    request_id: str,
) -> ActivityView:
    wake = False
    with session.begin():
        activity = _lock_current(session, user_id, activity_id, patch.version, rsvp_hooks)
        edits = patch.model_dump(
            exclude_unset=True,
            exclude={"version", "venue_id", "visibility", "meeting_point", "payment_note", "tags"},
        )
        current = _fields(activity)
        try:
            revised = ActivityFields.model_validate(current.model_dump() | edits)
        except ValidationError as exc:
            raise InvalidActivity from exc
        if activity.status == ActivityStatus.PUBLISHED and (
            revised.category_id != activity.category_id or revised.currency != activity.currency
        ):
            raise InvalidActivity
        if (
            revised.fee_minor_units > activity.fee_minor_units
            and rsvp_hooks.has_confirmed_participant(session, activity.id)
        ):
            raise ActivityFeeIncrease
        if patch.visibility is not None:
            openness = ("invite_only", "unlisted", "public")
            if activity.status == ActivityStatus.PUBLISHED and (
                openness.index(patch.visibility) < openness.index(activity.visibility)
            ):
                raise VisibilityCannotNarrow
            if (
                activity.status == ActivityStatus.PUBLISHED
                and activity.visibility != "public"
                and patch.visibility == "public"
            ):
                activity.opened_to_public = True
            activity.visibility = patch.visibility
        venue_id = patch.venue_id if patch.venue_id is not None else activity.venue_id
        if venue_id != activity.venue_id:
            _require_visible_venue(session, user_id, venue_id, rsvp_hooks)
        _check_references(session, revised.category_id, venue_id)
        now = datetime.now(UTC)
        started = activity.status == ActivityStatus.PUBLISHED and now >= activity.starts_at
        if started and revised.teams_enabled != activity.teams_enabled:
            raise InvalidActivityTransition
        if not started and revised.teams_enabled and not _teams_possible(session, revised):
            if patch.teams_enabled:
                raise InvalidActivity
            # A client that does not know teams must still be able to make this edit.
            revised.teams_enabled = False
        changed = {name for name in edits if getattr(revised, name) != getattr(current, name)}
        limits.validate_activity(revised, changed, now)
        if "meeting_point" in patch.model_fields_set:
            activity.meeting_point = patch.meeting_point
        note_edited = "payment_note" in patch.model_fields_set
        if note_edited and patch.payment_note != activity.payment_note:
            limits.validate_payment_note(patch.payment_note)
            activity.payment_note = patch.payment_note
        if revised.fee_minor_units == 0 and (note_edited or "fee_minor_units" in changed):
            activity.payment_note = None
        category_changed = revised.category_id != activity.category_id
        if patch.tags is not None or category_changed:
            activity.tags = _activity_tags(
                session,
                revised.category_id,
                patch.tags if patch.tags is not None else activity.tags,
                drop_inapplicable=category_changed,
            )
        previous = _rsvp_activity(activity)
        proposed_range = Range(revised.starts_at, revised.ends_at)
        if proposed_range != activity.time_range:
            _addressed_venue(session, venue_id)
        if (
            activity.status == ActivityStatus.PUBLISHED
            and proposed_range != activity.time_range
            and revised.starts_at <= now
        ):
            raise InvalidActivityTransition
        schedule_version = activity.schedule_version + int(
            proposed_range != activity.time_range or venue_id != activity.venue_id
        )
        if (proposed_range, revised.max_players, revised.waitlist_capacity, schedule_version) != (
            activity.time_range,
            activity.max_players,
            activity.waitlist_capacity,
            activity.schedule_version,
        ):
            proposed = replace(
                previous,
                time_range=proposed_range,
                starts_at=revised.starts_at,
                category_id=revised.category_id,
                max_players=revised.max_players,
                waitlist_capacity=revised.waitlist_capacity,
                level=revised.level,
                schedule_version=schedule_version,
            )
            rsvp_hooks.change(session, previous, proposed, user_id, request_id, now)
        for key, value in revised.model_dump(exclude={"starts_at", "ends_at"}).items():
            setattr(activity, key, value)
        time_changed = proposed_range != activity.time_range
        venue_changed = venue_id != activity.venue_id
        level_changed = activity.level != previous.level
        activity.time_range = proposed_range
        activity.venue_id = venue_id
        activity.schedule_version = schedule_version
        activity.updated_at = now
        activity.version += 1
        rsvp_hooks.attendance(session, previous, _rsvp_activity(activity), now)
        enqueue_activity_update(session, activity.id, activity.status, activity.version, request_id)
        if activity.status == ActivityStatus.PUBLISHED:
            # A draft has no chat. The venue notice carries no address: members read it from the
            # activity under INV-20, and the notice must not outlive their access.
            notice_queued = time_changed or venue_changed or level_changed
            # More places: they may have been offered to the waitlist (`rsvp.updated`).
            wake = notice_queued or activity.max_players > previous.max_players
            if time_changed:
                enqueue_chat_notice(
                    session,
                    activity.id,
                    "time_changed",
                    {
                        "starts_at": revised.starts_at.astimezone(UTC).isoformat(),
                        "ends_at": revised.ends_at.astimezone(UTC).isoformat(),
                    },
                    f"{activity.id}:chat.time_changed:{activity.version}",
                    request_id,
                )
            if venue_changed:
                _enqueue_venue_notice(session, activity, request_id)
            if level_changed:
                # A chat notice only: unread, no push and no email (owner, 2026-12-23).
                enqueue_chat_notice(
                    session,
                    activity.id,
                    "level_changed",
                    {"level": activity.level},
                    f"{activity.id}:chat.level_changed:{activity.version}",
                    request_id,
                )
        view = _view_by_id(session, activity.id, user_id, rsvp_hooks)
    if wake:
        # After the commit, so the dispatcher finds the event; the minute scan covers a miss.
        kick_activity_events(request_id)
    return view


def _enqueue_venue_notice(session: Session, activity: Activity, request_id: str) -> None:
    enqueue_chat_notice(
        session,
        activity.id,
        "venue_changed",
        None,
        f"{activity.id}:chat.venue_changed:{activity.version}",
        request_id,
    )


@retry_on_deadlock
def transition_activity(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    version: int,
    target: Literal[ActivityStatus.PUBLISHED, ActivityStatus.CANCELLED],
    rsvp_hooks: ActivityRsvpHooks,
    request_id: str,
    host_plays: bool = False,
    cancellation: CancelRequest | None = None,
) -> ActivityView:
    removed_cover: UUID | None = None
    with session.begin():
        activity = _lock_current(session, user_id, activity_id, version, rsvp_hooks)
        previous = _rsvp_activity(activity)
        now = datetime.now(UTC)
        if target == ActivityStatus.PUBLISHED and (
            activity.status != ActivityStatus.DRAFT or activity.starts_at <= now
        ):
            raise InvalidActivityTransition
        if target == ActivityStatus.PUBLISHED:
            limits.validate_activity(
                _fields(activity),
                ActivityFields.model_fields,
                now,
                minimum_lead=timedelta(minutes=14),
            )
            limits.validate_payment_note(activity.payment_note)
            venue = _addressed_venue(session, activity.venue_id)
            limits.validate_venue(venue.name, venue.address or "")
            if activity.fee_minor_units == 0:
                activity.payment_note = None
            if host_plays:
                rsvp_hooks.reserve_host_seat(session, previous, user_id, now, request_id)
        if target == ActivityStatus.CANCELLED:
            after_start = activity.status == ActivityStatus.PUBLISHED and now >= activity.starts_at
            if after_start:
                if not rsvp_hooks.can_cancel_after_start(session, previous, now):
                    raise CancellationNotAllowed
                if (
                    cancellation is None
                    or not cancellation.no_activity_held
                    or not cancellation.reason
                ):
                    raise InvalidActivity
            activity.cancellation_reason = cancellation.reason if cancellation else None
            removed_cover = _cancel(session, activity, user_id, now, rsvp_hooks, request_id)
        _set_status(session, activity, target, previous, now, rsvp_hooks, request_id)
        view = _view_by_id(session, activity.id, user_id, rsvp_hooks)
    if removed_cover is not None:
        media.delete_best_effort(MediaKind.COVER, removed_cover)
    if target == ActivityStatus.CANCELLED or host_plays:
        # The cancellation notice or the host's own seat is queued in the transaction above; wake
        # the dispatcher now that it is committed. A failed wake-up is logged and the minute scan
        # delivers.
        kick_activity_events(request_id)
    return view


def _cancel(
    session: Session,
    activity: Activity,
    actor: UUID | None,
    now: datetime,
    hooks: ActivityRsvpHooks,
    request_id: str,
) -> UUID | None:
    """End every booking, close the chat and drop the photo; the photo to delete after commit."""
    activity.cancelled_after_start = (
        activity.status == ActivityStatus.PUBLISHED and now >= activity.starts_at
    )
    hooks.withdraw(session, activity.id, actor, request_id, now)
    activity.cancelled_at = now
    hooks.record_chat_cancellation(session, activity.id, now, request_id)
    return _drop_cover(session, activity, request_id)


def _drop_cover(session: Session, activity: Activity, request_id: str) -> UUID | None:
    """Remove the photo and queue its deletion; the file to delete at once after commit."""
    removed = activity.cover_media_id
    if removed is None:
        return None
    activity.cover_media_id = None
    queued = media.remove_and_enqueue_delete(
        session, activity.organiser_id, MediaKind.COVER, removed, request_id
    )
    return removed if queued else None


def _set_status(
    session: Session,
    activity: Activity,
    target: ActivityStatus,
    previous: RsvpActivity,
    now: datetime,
    hooks: ActivityRsvpHooks,
    request_id: str,
) -> None:
    activity.status = target
    activity.updated_at = now
    activity.version += 1
    hooks.attendance(session, previous, _rsvp_activity(activity), now)
    enqueue_activity_update(session, activity.id, target, activity.version, request_id)


@dataclass(frozen=True)
class OperatorActivity:
    """What the owner's server commands need to know about an activity (T-W8.05)."""

    id: UUID
    host_id: UUID
    public_slug: str
    title: str
    status: ActivityStatus
    starts_at: datetime
    ends_at: datetime
    has_cover: bool
    taken_down: bool

    @classmethod
    def from_activity(cls, activity: Activity) -> "OperatorActivity":
        return cls(
            activity.id,
            activity.organiser_id,
            activity.public_slug,
            activity.title,
            ActivityStatus(activity.status),
            activity.starts_at,
            activity.ends_at,
            activity.cover_media_id is not None,
            activity.taken_down_at is not None,
        )

    def ended(self, now: datetime) -> bool:
        return self.status == ActivityStatus.COMPLETED or self.ends_at <= now


def operator_activity(
    session: Session, reference: str, *, lock: bool = False
) -> OperatorActivity | None:
    """An activity by `public_slug` or id, for the owner's server commands only."""
    key: UUID | str = reference
    if not _SLUG_PATTERN.fullmatch(reference):
        try:
            key = UUID(reference)
        except ValueError:
            return None
    activity = repository.find_by_reference(session, key)
    if activity is not None and lock:
        session.refresh(activity, with_for_update=True)
    return OperatorActivity.from_activity(activity) if activity is not None else None


def operator_hosting(session: Session, user_id: UUID, now: datetime) -> list[OperatorActivity]:
    """This host's published activities that have not ended, soonest first."""
    return [
        OperatorActivity.from_activity(row)
        for row in repository.open_hosting(session, user_id, now)
    ]


def take_down(
    session: Session, activity_id: UUID, hooks: ActivityRsvpHooks, request_id: str
) -> UUID | None:
    """Take a published activity down in the caller's transaction (ADR 0026, T-W8.05).

    Before its end it is cancelled, whoever hosts it: the host's account may be deactivated. After
    its end only the photo goes, and only members can open it; the bookings and the attendance
    stay. Returns the photo's file, which the caller deletes once this is committed (INV-06).
    """
    activity = repository.lock_activity(session, activity_id)
    if activity is None:
        raise ActivityNotFound
    if activity.status == ActivityStatus.CANCELLED:
        raise ActivityCancelled
    if activity.status == ActivityStatus.DRAFT or activity.taken_down_at is not None:
        raise InvalidActivityTransition
    now = datetime.now(UTC)
    activity.taken_down_at = now
    if activity.status == ActivityStatus.PUBLISHED and now < activity.ends_at:
        previous = _rsvp_activity(activity)
        removed = _cancel(session, activity, None, now, hooks, request_id)
        _set_status(session, activity, ActivityStatus.CANCELLED, previous, now, hooks, request_id)
        return removed
    removed = _drop_cover(session, activity, request_id)
    activity.updated_at = now
    activity.version += 1
    enqueue_activity_update(session, activity.id, activity.status, activity.version, request_id)
    return removed


def _require_host_activity(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    hooks: ActivityRsvpHooks,
    *,
    lock: bool,
) -> Activity:
    if lock:
        activity = repository.lock_owned_activity(session, activity_id, user_id)
    else:
        found = repository.find_activity(session, activity_id)
        activity = found if found is not None and found.organiser_id == user_id else None
    if activity is None:
        require_roster_access(
            session,
            activity_id,
            user_id,
            hooks.limited_activities(user_id),
            hooks.historical_activities(user_id),
        )
        raise ActivityNotFound
    return activity


def _require_cover_upload_window(activity: Activity, now: datetime) -> None:
    if activity.status == ActivityStatus.CANCELLED:
        raise ActivityCancelled
    if activity.status == ActivityStatus.COMPLETED or (
        activity.status == ActivityStatus.PUBLISHED and now >= activity.starts_at
    ):
        raise InvalidActivityTransition


def upload_cover(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    content: bytes,
    rsvp_hooks: ActivityRsvpHooks,
    redis: Redis,
    request_id: str,
    version: int | None = None,
) -> ActivityCoverUpload:
    """Upload or replace an activity's cover photo (ADR 0031, INV-06, INV-23).

    With `version`, the activity must still be at it when the photo is written: one that was slow
    to arrive or to process does not replace what has changed since.
    """
    with session.begin():
        require_verified_email(session, user_id)
        activity = _require_host_activity(session, user_id, activity_id, rsvp_hooks, lock=False)
        _require_cover_upload_window(activity, datetime.now(UTC))

    # Rate limit and image processing run outside any DB transaction (INV-06).
    media.limit_upload(redis, user_id)
    file_id, byte_size = media.stage_image(MediaKind.COVER, content)

    old_id: UUID | None = None
    try:
        with session.begin():
            activity = _require_host_activity(session, user_id, activity_id, rsvp_hooks, lock=True)
            if not hold_active_account(session, user_id):
                raise InvalidCredentials
            require_verified_email(session, user_id)
            if version is not None and activity.version != version:
                raise StaleActivityVersion
            now = datetime.now(UTC)
            _require_cover_upload_window(activity, now)
            media.insert_file(session, user_id, MediaKind.COVER, file_id, byte_size)
            old_id = activity.cover_media_id
            activity.cover_media_id = file_id
            activity.version += 1
            activity.updated_at = now
            if old_id is not None and not media.remove_and_enqueue_delete(
                session, activity.organiser_id, MediaKind.COVER, old_id, request_id
            ):
                old_id = None
            enqueue_activity_update(
                session, activity.id, activity.status, activity.version, request_id
            )
            version = activity.version
    except Exception:
        media.cleanup_uncommitted(session, MediaKind.COVER, file_id)
        raise

    if old_id is not None:
        media.delete_best_effort(MediaKind.COVER, old_id)
    kick_activity_events(request_id)
    url = media.media_url(MediaKind.COVER, file_id)
    assert url is not None
    return ActivityCoverUpload(cover_url=url, version=version)


def delete_cover(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    rsvp_hooks: ActivityRsvpHooks,
    request_id: str,
) -> None:
    """Remove an activity's cover photo (idempotent 204; allowed anytime for the host, ADR 0031)."""
    removed: UUID | None = None
    with session.begin():
        activity = _require_host_activity(session, user_id, activity_id, rsvp_hooks, lock=True)
        if not hold_active_account(session, user_id):
            raise InvalidCredentials
        require_verified_email(session, user_id)
        if activity.cover_media_id is None:
            return
        removed = _drop_cover(session, activity, request_id)
        activity.version += 1
        activity.updated_at = datetime.now(UTC)
        enqueue_activity_update(session, activity.id, activity.status, activity.version, request_id)
    if removed is not None:
        media.delete_best_effort(MediaKind.COVER, removed)
    kick_activity_events(request_id)


def can_read_cover(
    session: Session,
    file_id: UUID,
    viewer: UUID | None,
    *,
    current_rsvps: Select[tuple[UUID]] | None,
    historical_rsvps: Select[tuple[UUID]] | None,
    removed_rsvps: Select[tuple[UUID]] | None,
) -> bool:
    """Whether `viewer` may read `file_id` as an activity's current cover photo (ADR 0031).

    For `invite_only` activities this matches `GET /activities/{id}` (no invite token), plus
    denying host-removed users even after completion.
    """
    activity = repository.find_by_cover_media_id(session, file_id)
    if activity is None or activity.status == ActivityStatus.CANCELLED:
        return False
    if activity.status == ActivityStatus.DRAFT:
        return viewer is not None and viewer == activity.organiser_id
    if activity.status not in (ActivityStatus.PUBLISHED, ActivityStatus.COMPLETED):
        return False
    if activity.visibility in ("public", "unlisted"):
        return True
    if viewer is None:
        return False
    if viewer == activity.organiser_id:
        return True
    if removed_rsvps is not None and repository.activity_in_select(
        session, activity.id, removed_rsvps
    ):
        return False
    current = current_rsvps is not None and repository.activity_in_select(
        session, activity.id, current_rsvps
    )
    historical = historical_rsvps is not None and repository.activity_in_select(
        session, activity.id, historical_rsvps
    )
    return _visible(
        activity.status,
        activity.visibility,
        owner=False,
        current=current,
        historical=historical,
    )


def complete_attendance(
    session: Session, activity_id: UUID, now: datetime, request_id: str
) -> None:
    activity = repository.lock_activity(session, activity_id)
    if activity is None or activity.status != ActivityStatus.PUBLISHED:
        raise InvalidActivityTransition
    activity.status = ActivityStatus.COMPLETED
    activity.updated_at = now
    activity.version += 1
    enqueue_activity_update(session, activity.id, activity.status, activity.version, request_id)


@dataclass(frozen=True)
class ShareActivity:
    id: UUID
    title: str
    unlisted: bool
    starts_at: datetime
    ends_at: datetime
    fee_minor_units: int
    currency: str
    max_players: int
    category_code: str
    category_name: str
    category_icon: str
    area_name: str | None
    cover_url: str | None = None


def public_for_share(session: Session, slug: str, now: datetime) -> ShareActivity | None:
    """Read only the fields used by share previews in the caller's transaction."""
    if not _SLUG_PATTERN.fullmatch(slug):
        return None
    fields = repository.public_share_fields(session, slug, now)
    if fields is None:
        return None
    (
        activity_id,
        title,
        visibility,
        times,
        fee,
        currency,
        capacity,
        code,
        name,
        icon,
        area,
        cover_media_id,
    ) = fields
    assert times.lower is not None and times.upper is not None
    return ShareActivity(
        activity_id,
        title,
        visibility == "unlisted",
        times.lower,
        times.upper,
        fee,
        currency,
        capacity,
        code,
        name,
        icon,
        regions.area_name(session, area),
        media.media_url(MediaKind.COVER, cover_media_id),
    )


def _read_by_reference(
    session: Session, reference: str, access: ActivityAccess
) -> ActivityRecord | None:
    """An activity by UUID or `public_slug` (§9.1); anything else matches nothing."""
    if _SLUG_PATTERN.fullmatch(reference):
        return repository.read_activity_by_slug(session, reference, access)
    try:
        activity_id = UUID(reference)
    except ValueError:
        return None
    return repository.read_activity(session, activity_id, access)


def get_activity(
    session: Session,
    user_id: UUID,
    reference: str,
    rsvp_hooks: ActivityRsvpHooks,
    *,
    token: str | None = None,
) -> ActivityView:
    with session.begin():
        record = _read_by_reference(session, reference, _access(user_id, rsvp_hooks))
        if record is None:
            raise ActivityNotFound
        activity = record[0]
        visible = _visible(
            activity.status,
            activity.visibility,
            owner=activity.organiser_id == user_id,
            current=record[-3],
            historical=record[-2],
        )
        if activity.members_only and activity.organiser_id != user_id:
            visible = repository.activity_in_select(
                session, activity.id, rsvp_hooks.confirmed_activities(user_id)
            )
        if token is not None:
            if activity.visibility == "invite_only" and record[-1]:
                raise ActivityNotFound
            now = datetime.now(UTC)
            if activity.status != ActivityStatus.PUBLISHED or now >= activity.starts_at:
                if visible:
                    raise InviteExpired
                raise ActivityNotFound
            check_invite(session, activity.id, user_id, token, now, known=visible, lock=False)
        elif not visible:
            raise ActivityNotFound
        seats = rsvp_hooks.seat_counts(session, [activity.id])
        return _views(
            session,
            [record],
            seats,
            replace(
                _viewer_context(session, user_id, [activity.id], rsvp_hooks),
                invited=token is not None,
            ),
            show_cancellation=True,
            show_meeting_point=token is None,
        )[0]


def lock_rsvp_reference(session: Session, reference: UUID | str) -> RsvpActivity:
    id_: UUID | None
    try:
        id_ = UUID(str(reference))
    except ValueError:
        id_ = (
            repository.activity_id_for_slug(session, reference)
            if isinstance(reference, str)
            else None
        )
        if id_ is None:
            raise ActivityNotFound from None
    return lock_for_rsvp(session, id_)


def check_invite(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    token: str,
    now: datetime,
    *,
    known: bool,
    lock: bool,
) -> UUID:
    invite = (
        repository.find_invite(session, activity_id, sha256(token.encode()).hexdigest(), lock=lock)
        if 1 <= len(token) <= 128
        else None
    )
    failure: type[InviteInvalid] | None = None
    if invite is None:
        failure = InviteInvalid
    elif invite.revoked_at is not None:
        failure = InviteRevoked
    elif now >= invite.expires_at:
        failure = InviteExpired
    elif (
        invite.max_uses is not None
        and invite.use_count >= invite.max_uses
        and not repository.has_redeemed(session, invite.id, user_id)
    ):
        failure = InviteExhausted
    if failure is not None:
        if known:
            raise failure
        raise ActivityNotFound
    assert invite is not None
    return invite.id


def record_invite_use(session: Session, invite_id: UUID, user_id: UUID) -> None:
    repository.record_redemption(session, invite_id, user_id)


def _host_invites(
    session: Session, user_id: UUID, activity_id: UUID, hooks: ActivityRsvpHooks, *, lock: bool
) -> Activity:
    activity = (
        repository.lock_owned_activity(session, activity_id, user_id)
        if lock
        else repository.find_activity(session, activity_id)
    )
    if activity is None or activity.organiser_id != user_id:
        require_roster_access(
            session,
            activity_id,
            user_id,
            hooks.limited_activities(user_id),
            hooks.historical_activities(user_id),
        )
        raise ActivityNotFound
    return activity


def create_invite(
    session: Session, user_id: UUID, activity_id: UUID, data: InviteCreate, hooks: ActivityRsvpHooks
) -> InviteCreated:
    with session.begin():
        activity = _host_invites(session, user_id, activity_id, hooks, lock=True)
        now = datetime.now(UTC)
        maximum = min(now + timedelta(days=7), activity.starts_at)
        expires = data.expires_at or maximum
        if activity.visibility != "invite_only" or activity.status != ActivityStatus.PUBLISHED:
            raise InvalidActivityTransition
        if not now < expires <= maximum:
            raise InvalidActivity
        token = token_urlsafe(32)
        invite = ActivityInvite(
            id=uuid4(),
            activity_id=activity_id,
            created_by=user_id,
            token_hash=sha256(token.encode()).hexdigest(),
            expires_at=expires,
            max_uses=data.max_uses,
            use_count=0,
        )
        session.add(invite)
        return InviteCreated(**InviteView.model_validate(invite).model_dump(), token=token)


def list_invites(
    session: Session,
    user_id: UUID,
    activity_id: UUID,
    hooks: ActivityRsvpHooks,
    cursor: UUID | None,
    limit: int,
) -> InvitePage:
    with session.begin():
        _host_invites(session, user_id, activity_id, hooks, lock=False)
        rows = repository.page_invites(session, activity_id, cursor, limit)
        return InvitePage(
            items=[InviteView.model_validate(row) for row in rows[:limit]],
            next_cursor=rows[limit - 1].id if len(rows) > limit else None,
        )


def revoke_invite(
    session: Session, user_id: UUID, activity_id: UUID, invite_id: UUID, hooks: ActivityRsvpHooks
) -> None:
    with session.begin():
        _host_invites(session, user_id, activity_id, hooks, lock=True)
        invite = session.get(ActivityInvite, invite_id)
        if invite is None or invite.activity_id != activity_id:
            raise ActivityNotFound
        if invite.revoked_at is None:
            invite.revoked_at = datetime.now(UTC)


def opened_for_recommendations(
    session: Session,
    user_id: UUID,
    pins: Sequence[UUID],
    areas: Sequence[UUID] | None,
    now: datetime,
) -> list[UUID]:
    if not pins or (areas is not None and not areas):
        return []
    return repository.opened_for_recommendations(session, user_id, pins, areas, now)


RecommendationScope = repository.RecommendationScope
eligible_recommendation_ids = repository.eligible_recommendation_ids
recommendation_excluded_counts = repository.recommendation_excluded_counts


def recommendation_candidates(
    session: Session, scope: RecommendationScope, now: datetime, limit: int, origin: str | None
) -> tuple[list[CandidateActivity], int]:
    """A bounded recommendation shortlist and the total eligible before its cap."""
    if not scope.categories or (scope.areas is not None and not scope.areas):
        return [], 0
    rows = repository.recommendation_candidates(session, scope, now, limit, origin)
    candidates = [
        CandidateActivity(
            id=activity.id,
            organiser_id=activity.organiser_id,
            venue_id=venue.id,
            area_id=venue.area_id,
            distance_km=distance,
            **_fields(activity).model_dump(exclude={"title", "description"}),
        )
        for activity, venue, _, distance in rows
    ]
    return candidates, rows[0][2] if rows else 0


def activity_views(
    session: Session, user_id: UUID, ids: Sequence[UUID], rsvp_hooks: ActivityRsvpHooks
) -> list[ActivityView]:
    """Views of these activities in the given order, projected for this viewer (INV-20).

    Runs in the caller's transaction; ids that do not exist are skipped.
    """
    records = {
        record[0].id: record
        for record in repository.read_activities(session, ids, _access(user_id, rsvp_hooks))
    }
    ordered = [records[activity_id] for activity_id in ids if activity_id in records]
    found = [record[0].id for record in ordered]
    seats = rsvp_hooks.seat_counts(session, found)
    return _views(session, ordered, seats, _viewer_context(session, user_id, found, rsvp_hooks))


def active_interest_categories(session: Session, category_ids: Sequence[UUID]) -> list[UUID]:
    return repository.pin_order(session, category_ids)


DEFAULT_PINS = 3


def effective_pins(
    session: Session, explicit: Sequence[UUID], interests: Sequence[UUID]
) -> EffectiveCategoryPrefs:
    """Saved pins, else the first 3 interests, pilot categories first (D-19).

    Runs in the caller's transaction.
    """
    if explicit:
        return EffectiveCategoryPrefs(category_ids=list(explicit), is_default=False)
    ordered = repository.pin_order(session, interests)[:DEFAULT_PINS] if interests else []
    return EffectiveCategoryPrefs(category_ids=ordered, is_default=True)


def set_category_prefs(session: Session, user_id: UUID, prefs: CategoryPrefs) -> CategoryPrefs:
    """Replace the pins, in order (T-W2.02). Each must be a distinct, active category: inactive
    and unknown ones are refused with 422 (T-W2.04)."""
    ids = prefs.category_ids
    if len(set(ids)) != len(ids):
        raise InvalidCategoryPrefs
    with session.begin():
        if repository.lock_active_categories(session, ids) != len(ids):
            raise InvalidCategoryPrefs
        return replace_category_prefs(session, user_id, ids)


def set_category_selection(
    session: Session, user_id: UUID, selection: CategorySelection
) -> CategorySelection:
    ids = {interest.category_id for interest in selection.interests}
    pins = set(selection.pins)
    if len(ids) != len(selection.interests):
        raise InvalidInterests
    if len(pins) != len(selection.pins) or not pins <= ids:
        raise InvalidCategoryPrefs
    with session.begin():
        if repository.lock_active_categories(session, list(ids)) != len(ids):
            raise InvalidInterests
        return replace_category_selection(session, user_id, selection)


def get_category_prefs(session: Session, user_id: UUID) -> EffectiveCategoryPrefs:
    with session.begin():
        profile = ranking_profile(session, user_id)
        return effective_pins(
            session, profile.pins, [interest.category_id for interest in profile.interests]
        )


def _decode_cursor(encoded: str, sort: ActivitySort) -> ActivityCursor:
    try:
        raw = b64decode(encoded, altchars=b"-_", validate=True).decode()
        if sort == ActivitySort.SOONEST:
            iso_time, value = raw.split("|")
            score = None
        else:
            iso_time, value, cursor_sort, position = raw.split("|")
            score = int(position)
            if cursor_sort != sort or not -2_147_483_647 <= score <= 2_147_483_647:
                raise ValueError
        start = datetime.fromisoformat(iso_time)
        if start.utcoffset() is None:
            raise ValueError
        return ActivityCursor(start.astimezone(UTC), UUID(value), score)
    except ValueError as exc:
        raise InvalidActivity from exc


def _weekend_window(now: datetime) -> tuple[datetime, datetime]:
    malaysia = timezone(timedelta(hours=8))
    today = now.astimezone(malaysia).date()
    weekday = today.weekday()
    saturday = today + timedelta(days=5 - weekday)
    start = datetime.combine(saturday, time.min, malaysia)
    return start, start + timedelta(days=2)


def list_activities(
    session: Session, user_id: UUID, filters: ActivitySearch, rsvp_hooks: ActivityRsvpHooks
) -> ActivityPage:
    after = _decode_cursor(filters.cursor, filters.sort) if filters.cursor else None
    now = datetime.now(UTC)
    with session.begin():
        area_ids = None
        try:
            if filters.browse:
                area_ids = regions.browse_area_ids(session, browse_region_id(session, user_id))
            elif filters.area_id is not None:
                area_ids = regions.areas_within(session, filters.area_id)
        except RegionNotFound as error:
            raise InvalidActivity from error
        if filters.radius_m is not None:
            assert filters.latitude is not None and filters.longitude is not None
            nearby = regions.areas_in_radius(
                session, filters.latitude, filters.longitude, filters.radius_m
            )
            area_ids = nearby if area_ids is None else list(set(nearby).intersection(area_ids))
        counts = (
            rsvp_hooks.occupied_counts()
            if filters.min_seats_left is not None or filters.sort == ActivitySort.SEATS_DESC
            else None
        )
        result = repository.search_activities(
            session,
            filters,
            _access(user_id, rsvp_hooks),
            after,
            area_ids,
            now,
            _weekend_window(now) if filters.weekend else None,
            counts,
        )
        page = result.records[: filters.limit]
        ids = [record[0].id for record in page]
        seats = rsvp_hooks.seat_counts(session, ids)
        items = _views(session, page, seats, _viewer_context(session, user_id, ids, rsvp_hooks))
        cursor = None
        if len(result.records) > filters.limit:
            last = items[-1]
            value = f"{last.starts_at.isoformat()}|{last.id}"
            if result.next_score is not None:
                value += f"|{filters.sort.value}|{result.next_score}"
            cursor = urlsafe_b64encode(value.encode()).decode()
        return ActivityPage(items=items, next_cursor=cursor, total_count=result.total_count)


def home_category_sections(
    session: Session, user_id: UUID, rsvp_hooks: ActivityRsvpHooks, per_category: int
) -> HomeCategorySections:
    with session.begin():
        areas = regions.browse_area_ids(session, browse_region_id(session, user_id))
        records = repository.home_category_records(
            session, _access(user_id, rsvp_hooks), areas, datetime.now(UTC), per_category
        )
        ids = [record[0].id for record in records]
        seats = rsvp_hooks.seat_counts(session, ids)
        items = _views(session, records, seats, _viewer_context(session, user_id, ids, rsvp_hooks))
        return HomeCategorySections(
            sections=[
                HomeCategorySection(category_id=category_id, items=list(section))
                for category_id, section in groupby(items, key=lambda item: item.category_id)
            ]
        )
