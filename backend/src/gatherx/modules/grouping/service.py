"""Teams in an activity (T-W8.04, ADR 0030).

The host asks for a suggestion, changes it as they like and confirms it; only then do members see
teams. Confirmed teams never change by themselves: who leaves is no longer shown, and who arrives
has no team until the host confirms again.

After the start the host can enter the places of the teams. Once attendance has closed they move the
ratings, which only make later suggestions more even and never leave this module (INV-31).
"""

from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from hashlib import sha256
from itertools import combinations
from random import SystemRandom
from uuid import UUID

from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.security import InvalidCredentials
from gatherx.integrations.task_queue import kick_activity_events
from gatherx.ml.grouping import Problem, hill_climb
from gatherx.ml.ratings import Rating, rate
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import (
    ActivityCancelled,
    ActivityNotFound,
    ActivityPermissionDenied,
)
from gatherx.modules.activities.schemas import ActivityStatus
from gatherx.modules.checkin import service as attendance
from gatherx.modules.grouping import limits, repository
from gatherx.modules.grouping.exceptions import (
    InvalidPlaces,
    TeamsLocked,
    TeamsOutOfDate,
    TeamsResultClosed,
    TeamsTooFewPeople,
)
from gatherx.modules.grouping.models import TeamFormation
from gatherx.modules.grouping.schemas import (
    ConfirmTeams,
    SetResult,
    Team,
    TeamList,
    TeamPerson,
    TeamSuggestion,
)
from gatherx.modules.rsvp import service as rsvp
from gatherx.modules.users import service as users
from gatherx.outbox.repository import enqueue_chat_notice

# The rating a level starts with. The distance does not matter while nobody has a result
# (ADR 0030, 3).
LEVEL_START = {
    level: Rating(mu, 25 / 3)
    for level, mu in (("beginner", 20.0), ("intermediate", 25.0), ("advanced", 30.0))
}
# The search counts in whole numbers: thousandths of a rating point.
_POINT = 1000
# Scored assignments in one search, as in the experiment (§13.2, `levels-v1`).
SEARCH_BUDGET = 15_680
_random = SystemRandom()


def _open(
    session: Session, activity_id: UUID, user_id: UUID, *, write: bool = False
) -> activities.TeamActivity:
    """Hold the activity row, so that nobody leaves or joins until the transaction ends."""
    activity = activities.team_activity(session, activity_id, write=write)
    if activity is None:
        raise ActivityNotFound
    if user_id != activity.host_id and not rsvp.has_activity_seat(session, activity_id, user_id):
        activities.require_roster_access(
            session,
            activity_id,
            user_id,
            rsvp.limited_activities(user_id),
            rsvp.historical_activities(user_id),
        )
        raise ActivityPermissionDenied
    return activity


def _is_open(activity: activities.TeamActivity, user_id: UUID) -> bool:
    return (
        user_id == activity.host_id
        and activity.teams_enabled
        and activity.status == ActivityStatus.PUBLISHED
    )


def _can_edit(
    activity: activities.TeamActivity,
    formation: TeamFormation | None,
    user_id: UUID,
    now: datetime,
) -> bool:
    return (
        _is_open(activity, user_id)
        and now < activity.ends_at
        and (formation is None or formation.places is None)
    )


def _can_set_result(
    activity: activities.TeamActivity,
    formation: TeamFormation | None,
    user_id: UUID,
    now: datetime,
) -> bool:
    return (
        _is_open(activity, user_id)
        and formation is not None
        and activity.starts_at <= now < attendance.closes_at(activity.ends_at)
    )


def _require_host(activity: activities.TeamActivity, user_id: UUID) -> None:
    if user_id != activity.host_id:
        raise ActivityPermissionDenied
    if activity.status == ActivityStatus.CANCELLED:
        raise ActivityCancelled


def _require_edit(session: Session, activity: activities.TeamActivity, user_id: UUID) -> datetime:
    now = datetime.now(UTC)
    _require_host(activity, user_id)
    if not _can_edit(activity, repository.formation(session, activity.id), user_id, now):
        raise TeamsLocked
    return now


def _require_enough(people: Sequence[rsvp.TeamSeat], team_count: int) -> None:
    if len(people) < activities.TEAMS_MIN_PLAYERS or len(people) < 2 * team_count:
        raise TeamsTooFewPeople


def _roster_token(seats: Iterable[rsvp.TeamSeat]) -> str:
    """Stands for the confirmed seats and when each began, so it differs once somebody leaves,
    arrives, or leaves and comes back: that keeps the RSVP id and the version of the teams.

    It has no level in it, so it cannot give one away (INV-29)."""
    rows = sorted(f"{seat.rsvp_id} {seat.since.astimezone(UTC).isoformat()}" for seat in seats)
    return sha256("\n".join(rows).encode()).hexdigest()


def _people(session: Session, seats: Iterable[rsvp.TeamSeat]) -> dict[UUID, TeamPerson]:
    """What the teams show of each person, by account."""
    seats = list(seats)
    names = users.get_display_names(session, {seat.user_id for seat in seats})
    return {
        seat.user_id: TeamPerson(
            rsvp_id=seat.rsvp_id,
            display_name=names[seat.user_id] or users.DELETED_USER,
            is_deleted=names[seat.user_id] is None,
            is_organiser=seat.is_organiser,
        )
        for seat in seats
    }


def read(session: Session, activity_id: UUID, user_id: UUID) -> TeamList:
    with session.begin():
        return _view(session, _open(session, activity_id, user_id), user_id)


def _view(session: Session, activity: activities.TeamActivity, user_id: UUID) -> TeamList:
    host = user_id == activity.host_id
    now = datetime.now(UTC)
    if not activity.teams_enabled or activity.status == ActivityStatus.CANCELLED:
        # Confirmed teams stay stored, and are back when the host turns teams on again.
        return TeamList(
            version=0,
            confirmed_at=None,
            teams=None,
            without_team=None,
            roster_token=None,
            can_edit=False,
        )
    formation = repository.formation(session, activity.id)
    team_of = repository.team_of(session, activity.id, rsvp.seat_starts())
    seats = rsvp.team_seats(session, activity.id)
    people = _people(session, seats)
    # By name: the order must not follow the host's or the search's (ADR 0030 decision 5).
    order = sorted(people, key=lambda key: (people[key].display_name.casefold(), str(key)))

    def members(number: int | None) -> list[TeamPerson]:
        return [people[key] for key in order if team_of.get(key) == number]

    return TeamList(
        version=formation.version if formation else 0,
        confirmed_at=formation.confirmed_at if formation else None,
        teams=[
            Team(team_no=number, members=members(number))
            for number in range(1, formation.team_count + 1)
        ]
        if formation
        else None,
        without_team=members(None) if host else None,
        roster_token=_roster_token(seats) if host else None,
        can_edit=_can_edit(activity, formation, user_id, now),
        places=formation.places if formation else None,
        can_set_result=_can_set_result(activity, formation, user_id, now),
    )


def suggest(
    session: Session, redis: Redis, activity_id: UUID, user_id: UUID, team_count: int
) -> TeamSuggestion:
    """Teams of about equal strength that avoid people who were in the same team before."""
    with session.begin():
        activity = _open(session, activity_id, user_id)
        _require_edit(session, activity, user_id)
        seats = rsvp.team_seats(session, activity_id)
        _require_enough(seats, team_count)
        roster_token = _roster_token(seats)
        # In random order, so that asking again can give other teams of the same quality.
        _random.shuffle(seats)
        together = repository.past_teams(
            session,
            {seat.user_id for seat in seats},
            activities.completed_with_teams(activity.category_id),
            rsvp.seat_starts(),
        )
        ratings = repository.ratings(
            session, activity.category_id, {seat.user_id for seat in seats}
        )
        people = _people(session, seats)
    # The transaction is over: neither the limit nor the search needs the database (ADR 0030
    # decision 5). Only a request that leads to a search counts.
    limits.count_suggestion(redis, user_id)
    index = {seat.user_id: position for position, seat in enumerate(seats)}
    levels = [_level(seat.level, activity.level) for seat in seats]
    problem = Problem(
        tuple(
            round(_POINT * ratings.get((seat.user_id, level), LEVEL_START[level].mu))
            for seat, level in zip(seats, levels)
        ),
        team_count,
        frozenset(
            pair
            for members in together.values()
            for pair in combinations(sorted(index[user_id] for user_id in members), 2)
        ),
    )
    found = hill_climb(problem, _random.getrandbits(32), evaluation_budget=SEARCH_BUDGET)
    teams = [[people[seats[position].user_id] for position in team] for team in found.best.teams]
    # The search starts with the strongest person in the first team.
    _random.shuffle(teams)
    for members in teams:
        _random.shuffle(members)
    return TeamSuggestion(
        teams=[Team(team_no=number, members=members) for number, members in enumerate(teams, 1)],
        roster_token=roster_token,
    )


def _level(own: str | None, activity_level: str) -> str:
    """The level of the booking. The host gives none, and neither did bookings from before
    levels: they count as the activity's level, or as Intermediate when it is for all levels."""
    level = own or activity_level
    return level if level in LEVEL_START else "intermediate"


def confirm(
    session: Session, activity_id: UUID, user_id: UUID, data: ConfirmTeams, request_id: str
) -> TeamList:
    """Save the host's teams and tell the chat. Sending the saved teams again changes nothing."""
    with session.begin():
        activity = _open(session, activity_id, user_id, write=True)
        now = _require_edit(session, activity, user_id)
        if not users.hold_active_account(session, user_id):
            raise InvalidCredentials
        seats = rsvp.team_seats(session, activity_id)
        person = {seat.rsvp_id: seat.user_id for seat in seats}
        sent = {rsvp_id: number for number, team in enumerate(data.teams, 1) for rsvp_id in team}
        if data.roster_token != _roster_token(seats) or sent.keys() != person.keys():
            raise TeamsOutOfDate
        _require_enough(seats, len(data.teams))
        teams = {person[rsvp_id]: number for rsvp_id, number in sent.items()}
        formation = repository.formation(session, activity_id)
        saved = repository.team_of(session, activity_id, rsvp.seat_starts())
        # The number counts too: everybody in a saved team may have left since.
        changed = formation is None or formation.team_count != len(data.teams) or saved != teams
        if changed:
            if data.version != (formation.version if formation else 0):
                raise TeamsOutOfDate
            version = repository.store(session, activity_id, len(data.teams), teams, now)
            enqueue_chat_notice(
                session,
                activity_id,
                "teams_confirmed",
                None,
                f"{activity_id}:chat.teams_confirmed:{version}",
                request_id,
            )
        view = _view(session, activity, user_id)
    if changed:
        # After the commit, so the dispatcher finds the event; the minute scan covers a miss.
        kick_activity_events(request_id)
    return view


def set_result(session: Session, activity_id: UUID, user_id: UUID, data: SetResult) -> TeamList:
    """Save or clear the places. The activity row orders this with confirming teams, with a change
    of the activity and with the end of attendance, after which the result is final."""
    with session.begin():
        activity = _open(session, activity_id, user_id, write=True)
        _require_host(activity, user_id)
        formation = repository.formation(session, activity_id)
        if formation is None or not _can_set_result(
            activity, formation, user_id, datetime.now(UTC)
        ):
            raise TeamsResultClosed
        if not users.hold_active_account(session, user_id):
            raise InvalidCredentials
        if data.version != formation.version:
            raise TeamsOutOfDate
        if data.places is None:
            formation.places = None
        elif len(data.places) != formation.team_count:
            raise InvalidPlaces
        else:
            formation.places = [
                1 + sum(other < place for other in data.places) for place in data.places
            ]
        return _view(session, activity, user_id)


def forget_moved_result(
    session: Session, previous: activities.RsvpActivity, current: activities.RsvpActivity
) -> None:
    """An activity that has started can still be moved to a later day. It has not been played
    then, so it has no result. Runs in the transaction that moves it."""
    if previous.time_range != current.time_range:
        repository.clear_result(session, current.id)


def apply_result(session: Session, activity_id: UUID) -> None:
    """Let the result of a completed activity move the ratings, once (INV-09).

    Called when attendance has closed, and again when the worker was interrupted. It locks no
    activity, because nothing changes a completed one or its result any more (L1).
    """
    with session.begin():
        formation = repository.formation(session, activity_id, lock=True)
        if formation is None or formation.places is None or formation.rated_at is not None:
            return
        activity = activities.read_for_rsvp(session, activity_id)
        if activity.status != ActivityStatus.COMPLETED:
            return
        now = datetime.now(UTC)
        formation.rated_at = now
        teams = _who_played(session, activity_id)
        if len(teams) < 2:
            return
        level = {
            seat.user_id: _level(seat.level, activity.level)
            for members in teams.values()
            for seat in members
        }
        # Held until the end, so that a deletion comes after this and its cleanup finds the rows
        # written here. Somebody whose deletion came first gets none (ADR 0030 decision 11).
        active = users.hold_active_accounts(session, set(level))
        own = repository.lock_ratings(
            session,
            activity.category_id,
            {user_id: (level[user_id], LEVEL_START[level[user_id]]) for user_id in active},
            now,
        )
        before = [
            [
                Rating(own[seat.user_id].mu, own[seat.user_id].sigma)
                if seat.user_id in own
                else LEVEL_START[level[seat.user_id]]
                for seat in members
            ]
            for members in teams.values()
        ]
        after = rate(before, [formation.places[number - 1] for number in teams])
        for members, ratings in zip(teams.values(), after):
            for seat, rating in zip(members, ratings):
                if seat.user_id in own:
                    row = own[seat.user_id]
                    row.mu, row.sigma = rating
                    row.updated_at = now


def _who_played(session: Session, activity_id: UUID) -> dict[int, list[rsvp.TeamSeat]]:
    """The people still in each confirmed team, without those marked no-show or excused. Nobody
    knows whether an `unknown` person came, so they count (INV-11)."""
    team_of = repository.team_of(session, activity_id, rsvp.seat_starts())
    seats = rsvp.team_seats(session, activity_id)
    labels = attendance.current_labels(session, {seat.rsvp_id for seat in seats})
    teams: dict[int, list[rsvp.TeamSeat]] = {}
    for seat in seats:
        label = labels.get(seat.rsvp_id)
        if seat.user_id in team_of and (label is None or label.label not in ("no_show", "excused")):
            teams.setdefault(team_of[seat.user_id], []).append(seat)
    return teams


def forget_ratings(session: Session, user_id: UUID) -> None:
    """For a deleted account (ADR 0028, addendum item 8). The teams of past activities stay."""
    repository.delete_ratings(session, user_id)
