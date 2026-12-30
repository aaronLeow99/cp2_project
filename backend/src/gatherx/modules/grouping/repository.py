from collections.abc import Mapping
from datetime import datetime
from uuid import UUID

from sqlalchemy import Select, and_, delete, insert, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from gatherx.ml.ratings import Rating
from gatherx.modules.grouping.models import SkillRating, TeamFormation, TeamMember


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


def formation(session: Session, activity_id: UUID, *, lock: bool = False) -> TeamFormation | None:
    return session.get(TeamFormation, activity_id, with_for_update=lock)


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


def clear_result(session: Session, activity_id: UUID) -> None:
    session.execute(
        update(TeamFormation).where(TeamFormation.activity_id == activity_id).values(places=None)
    )


def ratings(
    session: Session, category_id: UUID, user_ids: set[UUID]
) -> dict[tuple[UUID, str], float]:
    """How strong these people are in the category, by level, where they have had a result."""
    rows = session.execute(
        select(SkillRating.user_id, SkillRating.level, SkillRating.mu).where(
            SkillRating.category_id == category_id, SkillRating.user_id.in_(user_ids)
        )
    )
    return {(user_id, level): mu for user_id, level, mu in rows}


def lock_ratings(
    session: Session,
    category_id: UUID,
    people: Mapping[UUID, tuple[str, Rating]],
    now: datetime,
) -> dict[UUID, SkillRating]:
    """The rating of each person at the level given, held until the transaction ends.

    A person without one gets the start given. The rows are made first and then locked, both in the
    same order everywhere, so that two results for the same people count one after the other."""
    if not people:
        return {}
    session.execute(
        pg_insert(SkillRating).on_conflict_do_nothing(),
        [
            {
                "user_id": user_id,
                "category_id": category_id,
                "level": level,
                "mu": start.mu,
                "sigma": start.sigma,
                "updated_at": now,
            }
            for user_id, (level, start) in sorted(people.items())
        ],
    )
    rows = session.scalars(
        select(SkillRating)
        .where(
            SkillRating.category_id == category_id,
            tuple_(SkillRating.user_id, SkillRating.level).in_(
                [(user_id, level) for user_id, (level, _) in people.items()]
            ),
        )
        .order_by(SkillRating.user_id, SkillRating.level)
        .with_for_update()
    )
    return {row.user_id: row for row in rows}


def delete_ratings(session: Session, user_id: UUID) -> None:
    session.execute(delete(SkillRating).where(SkillRating.user_id == user_id))
