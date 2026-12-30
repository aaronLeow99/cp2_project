from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    Integer,
    Select,
    case,
    delete,
    func,
    literal,
    or_,
    select,
    tuple_,
    update,
)
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

from gatherx.modules.activities import tags
from gatherx.modules.activities.models import (
    Activity,
    ActivityInvite,
    ActivityInviteRedemption,
    Category,
    Venue,
)
from gatherx.modules.activities.schemas import ActivitySearch, ActivitySort, PriceFilter, TimeOfDay

type ActivityRecord = tuple[
    Activity, Venue, float | None, float | None, str | None, str | None, bool, bool, bool
]


@dataclass(frozen=True)
class ActivityAccess:
    viewer_id: UUID
    live_seats: Select[tuple[UUID]] | None = None
    confirmed_seats: Select[tuple[UUID]] | None = None
    current_rsvps: Select[tuple[UUID]] | None = None
    historical_rsvps: Select[tuple[UUID]] | None = None
    removed_rsvps: Select[tuple[UUID]] | None = None


@dataclass(frozen=True)
class RecommendationScope:
    """The §11.1 eligibility inputs; the selects come from `rsvp`, which owns its tables."""

    viewer_id: UUID
    categories: Sequence[UUID]
    areas: Sequence[UUID] | None
    joined: Select[tuple[UUID]]
    busy: Select[tuple[Range[datetime]]]
    counts: Select[tuple[UUID, int, int]]


@dataclass(frozen=True)
class ActivityCursor:
    starts_at: datetime
    activity_id: UUID
    score: int | None = None


@dataclass(frozen=True)
class SearchResult:
    records: list[ActivityRecord]
    next_score: int | None
    total_count: int | None


_TIME_OF_DAY = {
    TimeOfDay.MORNING: (0, 12),
    TimeOfDay.AFTERNOON: (12, 18),
    TimeOfDay.EVENING: (18, 24),
}

_VENUE_NAME_INDEX = "uq_venues_creator_area_name"


def find_active_venue(session: Session, creator: UUID, area_id: UUID, name: str) -> Venue | None:
    return session.scalar(
        select(Venue)
        .where(
            Venue.created_by == creator,
            Venue.area_id == area_id,
            func.lower(Venue.name) == func.lower(name),
            Venue.superseded_at.is_(None),
        )
        .with_for_update(read=True)
    )


def add_venue(
    session: Session, creator: UUID, area_id: UUID, name: str, address: str, point: str | None
) -> UUID:
    """Reuse only this creator's case-insensitive name in the selected area."""
    venue = Venue(
        id=uuid4(), created_by=creator, name=name, address=address, area_id=area_id, location=point
    )
    try:
        with session.begin_nested():
            session.add(venue)
            session.flush()
    except IntegrityError as error:
        if _VENUE_NAME_INDEX not in str(error.orig):
            raise
        active = find_active_venue(session, creator, area_id, name)
        if active is None:
            raise
        return active.id
    return venue.id


def readable_venues(user_id: UUID, member_activities: Select[tuple[UUID]]) -> Select[tuple[Venue]]:
    used = select(Activity.venue_id).where(
        (Activity.organiser_id == user_id) | Activity.id.in_(member_activities)
    )
    return select(Venue).where(
        Venue.superseded_at.is_(None),
        (Venue.created_by == user_id) | Venue.id.in_(used),
    )


def lock_venue_owner(session: Session, venue_id: UUID, creator: UUID) -> Venue | None:
    return session.scalar(
        select(Venue).where(Venue.id == venue_id, Venue.created_by == creator).with_for_update()
    )


def lock_venue_moves(
    session: Session, venue_id: UUID, creator: UUID, now: datetime
) -> list[Activity]:
    return list(
        session.scalars(
            select(Activity)
            .where(
                Activity.venue_id == venue_id,
                Activity.organiser_id == creator,
                Activity.status.in_(("draft", "published")),
                func.lower(Activity.time_range) > now,
            )
            .order_by(Activity.id)
            .with_for_update()
        )
    )


def search_venues(
    session: Session, visible: Select[tuple[Venue]], area_id: UUID | None, query: str | None
) -> list[Venue]:
    if area_id is not None:
        visible = visible.where(Venue.area_id == area_id)
    if query:
        pattern = f"%{_escape_like(query)}%"
        visible = visible.where(
            Venue.name.ilike(pattern, escape="\\") | Venue.address.ilike(pattern, escape="\\")
        )
    return list(session.scalars(visible.order_by(Venue.name, Venue.id)))


def category_code(session: Session, category_id: UUID) -> str | None:
    return session.scalar(select(Category.code).where(Category.id == category_id))


def list_categories(session: Session) -> list[Category]:
    return list(
        session.scalars(
            select(Category)
            .where(Category.is_active.is_(True))
            .order_by(Category.sort_order, Category.code)
        )
    )


def activity_categories(session: Session, activity_ids: Iterable[UUID]) -> dict[UUID, UUID]:
    ids = list(activity_ids)
    if not ids:
        return {}
    rows = session.execute(select(Activity.id, Activity.category_id).where(Activity.id.in_(ids)))
    return {activity_id: category_id for activity_id, category_id in rows.tuples()}


def category_asks_level(session: Session, category_id: UUID) -> bool:
    return bool(session.scalar(select(Category.asks_level).where(Category.id == category_id)))


def categories_asking_level(session: Session, category_ids: Iterable[UUID]) -> set[UUID]:
    ids = set(category_ids)
    if not ids:
        return set()
    return set(
        session.scalars(select(Category.id).where(Category.id.in_(ids), Category.asks_level))
    )


def references_exist(session: Session, category_id: UUID, venue_id: UUID) -> bool:
    return (
        session.get(Category, category_id) is not None and session.get(Venue, venue_id) is not None
    )


def find_create_replay(session: Session, organiser_id: UUID, key: str) -> Activity | None:
    # Serialize retries before any venue or activity writes. The unique constraint is
    # the persistence guarantee, and the advisory lock keeps replay on the normal read path.
    digest = sha256(b"gatherx:activity-create:" + organiser_id.bytes + key.encode()).digest()
    lock_key = int.from_bytes(digest[:8], "big", signed=True)
    session.execute(select(func.pg_advisory_xact_lock(literal(lock_key, BigInteger))))
    return session.scalar(
        select(Activity).where(Activity.organiser_id == organiser_id, Activity.create_key == key)
    )


_SLUG_INDEX = "uq_activities_public_slug"


def add_with_new_slug(
    session: Session, activity: Activity, new_slug: Callable[[], str], attempts: int = 3
) -> None:
    """Insert an activity with a fresh public slug, drawing again if one is already taken."""
    for attempt in range(attempts):
        activity.public_slug = new_slug()
        try:
            with session.begin_nested():
                session.add(activity)
                session.flush()
            return
        except IntegrityError as error:
            if _SLUG_INDEX not in str(error.orig) or attempt == attempts - 1:
                raise


def lock_owned_activity(session: Session, activity_id: UUID, owner_id: UUID) -> Activity | None:
    return session.scalar(
        select(Activity)
        .where(Activity.id == activity_id, Activity.organiser_id == owner_id)
        .with_for_update()
    )


def open_hosting(session: Session, user_id: UUID, now: datetime) -> list[Activity]:
    """Published activities of this host that have not ended, soonest first."""
    return list(
        session.scalars(
            select(Activity)
            .where(
                Activity.organiser_id == user_id,
                Activity.status == "published",
                func.upper(Activity.time_range) > now,
            )
            .order_by(func.lower(Activity.time_range), Activity.id)
        )
    )


def private_hosting(session: Session, user_id: UUID) -> list[UUID]:
    """The host's drafts, and the activities with something only the host or members could read."""
    return list(
        session.scalars(
            select(Activity.id)
            .where(
                Activity.organiser_id == user_id,
                or_(
                    Activity.status == "draft",
                    func.num_nonnulls(
                        Activity.payment_note,
                        Activity.meeting_point,
                        Activity.create_key,
                        Activity.cover_media_id,
                    )
                    > 0,
                ),
            )
            .order_by(Activity.id)
        )
    )


def delete_redemptions(session: Session, user_id: UUID) -> None:
    session.execute(
        delete(ActivityInviteRedemption).where(ActivityInviteRedemption.user_id == user_id)
    )


def retire_venues(session: Session, creator: UUID, now: datetime) -> None:
    session.execute(
        update(Venue)
        .where(Venue.created_by == creator, Venue.superseded_at.is_(None))
        .values(superseded_at=now)
    )


def clear_addresses(session: Session, creators: Select[tuple[UUID]], now: datetime) -> int:
    """Remove the address and point of these people's venues that no open activity needs.

    The venues are locked first and judged again by a second statement: while this waited, an
    activity may have been moved to a new time, and a single statement would not see that."""
    needed = select(Activity.id).where(
        Activity.venue_id == Venue.id,
        Activity.status.in_(("draft", "published")),
        func.upper(Activity.time_range) > now,
    )
    locked = session.scalars(
        select(Venue.id)
        .where(
            Venue.created_by.in_(creators),
            Venue.superseded_at.is_not(None),
            or_(Venue.address.is_not(None), Venue.location.is_not(None)),
            ~needed.exists(),
        )
        .order_by(Venue.id)
        .with_for_update()
    ).all()
    cleared = session.scalars(
        update(Venue)
        .where(Venue.id.in_(locked), ~needed.exists())
        .values(address=None, location=None)
        .returning(Venue.id)
        .execution_options(synchronize_session=False)
    )
    return len(cleared.all())


def find_activity(session: Session, activity_id: UUID) -> Activity | None:
    return session.get(Activity, activity_id)


def find_by_cover_media_id(session: Session, file_id: UUID) -> Activity | None:
    return session.scalar(select(Activity).where(Activity.cover_media_id == file_id))


def activity_in_select(session: Session, activity_id: UUID, query: Select[tuple[UUID]]) -> bool:
    return (
        session.scalar(
            select(Activity.id).where(Activity.id == activity_id, Activity.id.in_(query))
        )
        is not None
    )


def find_by_reference(session: Session, reference: UUID | str) -> Activity | None:
    """An activity by id or `public_slug`, whoever asks."""
    match = Activity.id if isinstance(reference, UUID) else Activity.public_slug
    return session.scalar(select(Activity).where(match == reference))


def lock_activity(session: Session, activity_id: UUID) -> Activity | None:
    return session.scalar(select(Activity).where(Activity.id == activity_id).with_for_update())


def organiser_ids(session: Session, ids: set[UUID]) -> dict[UUID, UUID]:
    rows = session.execute(
        select(Activity.id, Activity.organiser_id).where(Activity.id.in_(ids))
    ).all()
    return {row.id: row.organiser_id for row in rows}


def public_ended(now: datetime) -> Select[tuple[UUID]]:
    """Public activities that took place: not cancelled, not a draft, and over."""
    return select(Activity.id).where(
        Activity.visibility == "public",
        Activity.status.in_(("published", "completed")),
        func.upper(Activity.time_range) <= now,
    )


def not_taken_down() -> Select[tuple[UUID]]:
    return select(Activity.id).where(Activity.taken_down_at.is_(None))


def history_rows(session: Session, ids: set[UUID]) -> list[tuple[Activity, UUID]]:
    """Each activity with its venue's area id."""
    return [
        (row[0], row[1])
        for row in session.execute(
            select(Activity, Venue.area_id)
            .join(Venue, Activity.venue_id == Venue.id)
            .where(Activity.id.in_(ids))
        )
    ]


def is_owned(session: Session, activity_id: UUID, user_id: UUID) -> bool:
    return (
        session.scalar(
            select(Activity.id).where(
                Activity.id == activity_id,
                Activity.organiser_id == user_id,
            )
        )
        is not None
    )


def booking_details(session: Session, ids: set[UUID]) -> dict[UUID, tuple[str, datetime]]:
    activities = session.scalars(select(Activity).where(Activity.id.in_(ids)))
    return {activity.id: (activity.title, activity.starts_at) for activity in activities}


def _activity_view(access: ActivityAccess | None = None) -> Select[ActivityRecord]:
    host = Activity.organiser_id == access.viewer_id if access else literal(False)
    exact = host
    payment = host
    if access and access.live_seats is not None:
        exact = host | Activity.id.in_(access.live_seats)
    if access and access.confirmed_seats is not None:
        payment = host | Activity.id.in_(access.confirmed_seats)
    geometry = func.geometry(Venue.location)
    return (
        select(
            Activity,
            Venue,
            case((exact, func.ST_Y(geometry, type_=Float))),
            case((exact, func.ST_X(geometry, type_=Float))),
            case((exact, Venue.address)),
            case((payment, Activity.payment_note)),
            Activity.id.in_(access.current_rsvps)
            if access and access.current_rsvps is not None
            else literal(False),
            Activity.id.in_(access.historical_rsvps)
            if access and access.historical_rsvps is not None
            else literal(False),
            Activity.id.in_(access.removed_rsvps)
            if access and access.removed_rsvps is not None
            else literal(False),
        )
        .join(Venue, Activity.venue_id == Venue.id)
        .execution_options(populate_existing=True)
    )


def read_activity(
    session: Session, activity_id: UUID, access: ActivityAccess
) -> ActivityRecord | None:
    query = _activity_view(access).where(Activity.id == activity_id)
    return session.execute(query).tuples().one_or_none()


def read_activity_by_slug(
    session: Session, slug: str, access: ActivityAccess
) -> ActivityRecord | None:
    query = _activity_view(access).where(Activity.public_slug == slug)
    return session.execute(query).tuples().one_or_none()


def read_activities(
    session: Session, ids: Sequence[UUID], access: ActivityAccess
) -> list[ActivityRecord]:
    return list(session.execute(_activity_view(access).where(Activity.id.in_(ids))).tuples())


def opened_for_recommendations(
    session: Session,
    user_id: UUID,
    categories: Sequence[UUID],
    areas: Sequence[UUID] | None,
    now: datetime,
) -> list[UUID]:
    """Only activities made public after initial publication affect snapshot reuse."""
    query = (
        select(Activity.id)
        .join(Venue, Activity.venue_id == Venue.id)
        .where(
            Activity.opened_to_public,
            Activity.status == "published",
            Activity.visibility == "public",
            func.lower(Activity.time_range) > now,
            Activity.organiser_id != user_id,
            Activity.category_id.in_(categories),
        )
    )
    if areas is not None:
        query = query.where(Venue.area_id.in_(areas))
    return list(session.scalars(query.order_by(Activity.id)))


def _recommendation_inventory(
    scope: RecommendationScope, now: datetime
) -> Select[tuple[Activity, Venue]]:
    query = (
        select(Activity, Venue)
        .join(Venue, Activity.venue_id == Venue.id)
        .where(
            Activity.status == "published",
            Activity.visibility == "public",
            func.lower(Activity.time_range) > now,
            Activity.category_id.in_(scope.categories),
        )
    )
    if scope.areas is not None:
        query = query.where(Venue.area_id.in_(scope.areas))
    return query


def _eligible_recommendations(
    scope: RecommendationScope, now: datetime
) -> Select[tuple[Activity, Venue]]:
    busy = scope.busy.subquery()
    overlap = select(1).where(Activity.time_range.overlaps(busy.c.time_range)).exists()
    seats = scope.counts.subquery()
    return (
        _recommendation_inventory(scope, now)
        .outerjoin(seats, seats.c.activity_id == Activity.id)
        .where(
            Activity.organiser_id != scope.viewer_id,
            Activity.id.not_in(scope.joined),
            ~overlap,
            or_(
                func.coalesce(seats.c.occupied, 0) < Activity.max_players,
                func.coalesce(seats.c.waiting, 0) < Activity.waitlist_capacity,
            ),
        )
    )


def recommendation_excluded_counts(
    session: Session, scope: RecommendationScope, now: datetime
) -> tuple[int, int]:
    host = Activity.organiser_id == scope.viewer_id
    row = session.execute(
        _recommendation_inventory(scope, now).with_only_columns(
            func.count().filter(host),
            func.count().filter(~host, Activity.id.in_(scope.joined)),
            maintain_column_froms=True,
        )
    ).one()
    return int(row[0]), int(row[1])


def recommendation_candidates(
    session: Session, scope: RecommendationScope, now: datetime, limit: int, origin: str | None
) -> list[tuple[Activity, Venue, int, float | None]]:
    """The soonest `limit` eligible activities, as in the RQ1 replay, each with the total eligible
    before the cap and the distance from `origin` in km. A venue without a point counts as its
    area's centre, which is the origin: Home candidates are in the home area."""
    distance = (
        func.coalesce(func.ST_Distance(Venue.location, func.ST_GeogFromText(origin)), 0.0) / 1_000
        if origin is not None
        else literal(None).cast(Float())  # an untyped NULL comes back as text
    )
    query = (
        _eligible_recommendations(scope, now)
        .add_columns(func.count().over(), distance)
        .order_by(func.lower(Activity.time_range), Activity.id)
        .limit(limit)
    )
    return [
        (activity, venue, int(count), float(km) if km is not None else None)
        for activity, venue, count, km in session.execute(query).tuples()
    ]


def eligible_recommendation_ids(
    session: Session, scope: RecommendationScope, now: datetime, ids: Sequence[UUID]
) -> set[UUID]:
    """Those of `ids` still eligible now. No row lock: a page view must never block a join."""
    if not ids:
        return set()
    query = (
        _eligible_recommendations(scope, now)
        .with_only_columns(Activity.id, maintain_column_froms=True)
        .where(Activity.id.in_(ids))
    )
    return set(session.scalars(query))


def lock_active_categories(session: Session, category_ids: Sequence[UUID]) -> int:
    """How many of these categories are active, held FOR SHARE so none is retired before commit."""
    return len(
        session.scalars(
            select(Category.id)
            .where(Category.id.in_(category_ids), Category.is_active.is_(True))
            .with_for_update(read=True)
        ).all()
    )


def pin_order(session: Session, category_ids: Sequence[UUID]) -> list[UUID]:
    """Active categories of those given: pilot categories first, then catalogue order."""
    return list(
        session.scalars(
            select(Category.id)
            .where(Category.id.in_(category_ids), Category.is_active.is_(True))
            .order_by(Category.is_pilot.desc(), Category.sort_order, Category.code)
        )
    )


def _escape_like(text: str) -> str:
    """Make %, _ and the escape character itself match literally in a LIKE pattern."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search_activities(
    session: Session,
    filters: ActivitySearch,
    access: ActivityAccess,
    after: ActivityCursor | None,
    area_ids: list[UUID] | None,
    now: datetime,
    weekend: tuple[datetime, datetime] | None,
    seat_counts: Select[tuple[UUID, int]] | None,
) -> SearchResult:
    start = func.lower(Activity.time_range, type_=DateTime(timezone=True))
    query = _activity_view(access)
    if not filters.mine:
        query = query.where(
            Activity.status == "published",
            Activity.visibility == "public",
            start > now,
        )
    else:
        query = query.where(Activity.organiser_id == access.viewer_id)
    if filters.category_id is not None:
        query = query.where(Activity.category_id == filters.category_id)
    if area_ids is not None:
        query = query.where(Venue.area_id.in_(area_ids))
    if filters.level is not None:
        query = query.where(Activity.level == filters.level)
    if filters.price == PriceFilter.FREE:
        query = query.where(Activity.fee_minor_units == 0)
    elif filters.price == PriceFilter.PAID:
        query = query.where(Activity.fee_minor_units > 0)
    if filters.min_fee_minor_units is not None:
        query = query.where(Activity.fee_minor_units >= filters.min_fee_minor_units)
    if filters.max_fee_minor_units is not None:
        query = query.where(Activity.fee_minor_units <= filters.max_fee_minor_units)
    if filters.q is not None:
        title = Activity.title.ilike(f"%{_escape_like(filters.q)}%", escape="\\")
        codes = tags.matching_codes(filters.q)
        query = query.where(or_(title, Activity.tags.overlap(codes)) if codes else title)
    if filters.from_at is not None or filters.until_at is not None:
        query = query.where(Activity.time_range.overlaps(Range(filters.from_at, filters.until_at)))
    if weekend is not None:
        query = query.where(start >= weekend[0], start < weekend[1])
    if filters.time_of_day is not None:
        first, last = _TIME_OF_DAY[filters.time_of_day]
        hour = func.extract("hour", func.timezone("Asia/Kuala_Lumpur", start))
        query = query.where(hour >= first, hour < last)

    score: ColumnElement[int] | None = None
    if filters.sort == ActivitySort.FEE_ASC:
        score = func.coalesce(Activity.fee_minor_units, 0, type_=Integer())
    elif filters.sort == ActivitySort.FEE_DESC:
        score = literal(0) - Activity.fee_minor_units
    if seat_counts is not None:
        occupied = seat_counts.subquery()
        query = query.outerjoin(occupied, Activity.id == occupied.c.activity_id)
        available = Activity.max_players - func.coalesce(occupied.c.occupied, 0)
        if filters.min_seats_left is not None:
            query = query.where(available >= filters.min_seats_left)
        if filters.sort == ActivitySort.SEATS_DESC:
            score = -func.greatest(available, 0, type_=Integer())

    total_count = (
        session.scalar(query.with_only_columns(func.count(), maintain_column_froms=True))
        if filters.browse
        else None
    )
    ordered_by = (start, Activity.id)
    if after is not None:
        marker = (literal(after.starts_at, DateTime(timezone=True)), literal(after.activity_id))
        if score is not None and after.score is not None:
            query = query.where(tuple_(score, *ordered_by) > tuple_(literal(after.score), *marker))
        else:
            query = query.where(tuple_(*ordered_by) > tuple_(*marker))
    if score is None:
        rows = session.execute(query.order_by(*ordered_by).limit(filters.limit + 1)).tuples()
        return SearchResult(list(rows), None, total_count)
    scored = (
        session.execute(
            query.add_columns(score.label("sort_score"))
            .order_by(score, *ordered_by)
            .limit(filters.limit + 1)
        )
        .tuples()
        .all()
    )
    next_score = int(scored[filters.limit - 1][-1]) if len(scored) > filters.limit else None
    return SearchResult([cast(ActivityRecord, row[:-1]) for row in scored], next_score, total_count)


def home_category_records(
    session: Session,
    access: ActivityAccess,
    area_ids: list[UUID] | None,
    now: datetime,
    per_category: int,
) -> list[ActivityRecord]:
    start = func.lower(Activity.time_range)
    eligible = (
        select(
            Activity.id,
            Category.sort_order,
            Category.code,
            func.row_number()
            .over(partition_by=Activity.category_id, order_by=(start, Activity.id))
            .label("position"),
        )
        .join(Category, Activity.category_id == Category.id)
        .join(Venue, Activity.venue_id == Venue.id)
        .where(
            Category.is_active,
            Activity.status == "published",
            Activity.visibility == "public",
            start > now,
        )
    )
    if area_ids is not None:
        eligible = eligible.where(Venue.area_id.in_(area_ids))
    lead = eligible.subquery()
    query = (
        _activity_view(access)
        .join(lead, Activity.id == lead.c.id)
        .where(lead.c.position <= per_category)
        .order_by(lead.c.sort_order, lead.c.code, lead.c.position)
    )
    return list(session.execute(query).tuples())


def public_share_fields(
    session: Session, slug: str, now: datetime
) -> tuple[UUID, str, str, Range[datetime], int, str, int, str, str, str, UUID, UUID | None] | None:
    """Scalar fields for share previews, with a deliberately limited projection (INV-20)."""
    query = (
        select(
            Activity.id,
            Activity.title,
            Activity.visibility,
            Activity.time_range,
            Activity.fee_minor_units,
            Activity.currency,
            Activity.max_players,
            Category.code,
            Category.name,
            Category.icon,
            Venue.area_id,
            Activity.cover_media_id,
        )
        .join(Category, Activity.category_id == Category.id)
        .join(Venue, Activity.venue_id == Venue.id)
        .where(
            Activity.public_slug == slug,
            Activity.status == "published",
            Activity.visibility.in_(("public", "unlisted")),
            func.upper(Activity.time_range) > now,
        )
    )
    return session.execute(query).tuples().one_or_none()


def activity_id_for_slug(session: Session, slug: str) -> UUID | None:
    return session.scalar(select(Activity.id).where(Activity.public_slug == slug))


def find_invite(
    session: Session, activity_id: UUID, token_hash: str, *, lock: bool
) -> ActivityInvite | None:
    query = select(ActivityInvite).where(
        ActivityInvite.activity_id == activity_id, ActivityInvite.token_hash == token_hash
    )
    return session.scalar(query.with_for_update() if lock else query)


def has_redeemed(session: Session, invite_id: UUID, user_id: UUID) -> bool:
    return session.get(ActivityInviteRedemption, (invite_id, user_id)) is not None


def record_redemption(session: Session, invite_id: UUID, user_id: UUID) -> None:
    invite = session.get_one(ActivityInvite, invite_id)
    if not has_redeemed(session, invite_id, user_id):
        session.add(ActivityInviteRedemption(invite_id=invite_id, user_id=user_id))
        invite.use_count += 1


def page_invites(
    session: Session, activity_id: UUID, cursor: UUID | None, limit: int
) -> list[ActivityInvite]:
    query = select(ActivityInvite).where(ActivityInvite.activity_id == activity_id)
    if cursor is not None:
        query = query.where(ActivityInvite.id > cursor)
    return list(session.scalars(query.order_by(ActivityInvite.id).limit(limit + 1)))
