from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gatherx.modules.regions.models import Region


def list_regions(session: Session) -> list[Region]:
    return list(
        session.scalars(select(Region).order_by(Region.level, Region.sort_order, Region.code))
    )


def level_of(session: Session, region_id: UUID) -> str | None:
    return session.scalar(select(Region.level).where(Region.id == region_id))


def areas_within(session: Session, region_id: UUID) -> list[UUID]:
    """The area itself, or every area below a state or country (the tree is 3 levels deep)."""
    tree = select(Region.id, Region.level).where(Region.id == region_id).cte(recursive=True)
    tree = tree.union_all(select(Region.id, Region.level).where(Region.parent_id == tree.c.id))
    return list(session.scalars(select(tree.c.id).where(tree.c.level == "area")))


def nearest_area(session: Session, point: str) -> UUID:
    """Return the seeded area whose centroid is closest to a WGS84 point (EWKT)."""
    return session.scalars(
        select(Region.id)
        .where(Region.level == "area")
        .order_by(func.ST_Distance(Region.centroid, func.ST_GeogFromText(point)), Region.code)
        .limit(1)
    ).one()
