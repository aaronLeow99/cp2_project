from collections.abc import Mapping
from datetime import datetime
from uuid import UUID

from sqlalchemy import Select, and_, delete, insert, select
from sqlalchemy.orm import Session

from gatherx.modules.grouping.models import TeamFormation, TeamMember


def _placed(seats: Select[tuple[UUID, UUID, datetime]]) -> Select[tuple[UUID, int, UUID]]:
    """(activity, team, person) for the people who are still in their confirmed team.

    Leaving ends it, and so does leaving and coming back: a seat that began after the teams were
    confirmed belongs to somebody the host has not placed yet (ADR 0030 decision 7).
    """
    seat = seats.subquery()
    return (
        select(TeamMember.activity_id, TeamMember.team_no, TeamMember.user_id)
        .join(TeamFormation, TeamFormation.activity_id == TeamMember.activity_id)
        .join(
            seat,
            and_(
                seat.c.activity_id == TeamMember.activity_id,
                seat.c.user_id == TeamMember.user_id,
                seat.c.since <= TeamFormation.confirmed_at,
            ),
        )
    )


def team_of(
    session: Session, activity_id: UUID, seats: Select[tuple[UUID, UUID, datetime]]
) -> dict[UUID, int]:
    """The team of each person who is still in one."""
    rows = session.execute(_placed(seats).where(TeamMember.activity_id == activity_id))
    return {user_id: team_no for _, team_no, user_id in rows}


def past_teams(
    session: Session,
    user_ids: set[UUID],
    activity_ids: Select[tuple[UUID]],
    seats: Select[tuple[UUID, UUID, datetime]],
) -> dict[tuple[UUID, int], set[UUID]]:
    """These people by the teams they were in, in the activities given."""
    rows = session.execute(
        _placed(seats).where(
            TeamMember.user_id.in_(user_ids), TeamMember.activity_id.in_(activity_ids)
        )
    )
    teams: dict[tuple[UUID, int], set[UUID]] = {}
    for activity_id, team_no, user_id in rows:
        teams.setdefault((activity_id, team_no), set()).add(user_id)
    return teams


def formation(session: Session, activity_id: UUID) -> TeamFormation | None:
    return session.get(TeamFormation, activity_id)


def store(
    session: Session, activity_id: UUID, team_count: int, teams: Mapping[UUID, int], now: datetime
) -> int:
    """Replace the confirmed teams; the activity row is locked. Returns the new version."""
    found = formation(session, activity_id)
    if found is None:
        found = TeamFormation(activity_id=activity_id, version=0)
        session.add(found)
    found.version += 1
    found.team_count = team_count
    found.confirmed_at = now
    session.flush()
    session.execute(delete(TeamMember).where(TeamMember.activity_id == activity_id))
    session.execute(
        insert(TeamMember),
        [
            {"activity_id": activity_id, "user_id": user_id, "team_no": team_no}
            for user_id, team_no in teams.items()
        ],
    )
    return found.version
