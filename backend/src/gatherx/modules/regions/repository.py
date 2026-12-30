from uuid import UUID

from sqlalchemy import Float, func, select
from sqlalchemy.orm import Session

from gatherx.modules.regions.models import Region


def list_regions(session: Session, *, include_empty: bool) -> list[Region]:
    query = select(Region)
    if not include_empty:
        area_parent_ids = select(Region.parent_id).where(Region.level == "area")
        query = query.where((Region.level != "state") | Region.id.in_(area_parent_ids))
    return list(session.scalars(query.order_by(Region.level, Region.sort_order, Region.code)))


def area_name(session: Session, region_id: UUID) -> str | None:
    return session.scalar(select(Region.name).where(Region.id == region_id, Region.level == "area"))


def area_names(session: Session, ids: set[UUID]) -> dict[UUID, str]:
    rows = session.execute(
        select(Region.id, Region.name).where(Region.id.in_(ids), Region.level == "area")
    )
    return {row.id: row.name for row in rows}


def region_name(session: Session, region_id: UUID) -> str | None:
    return session.scalar(select(Region.name).where(Region.id == region_id))


def level_of(session: Session, region_id: UUID) -> str | None:
    return session.scalar(select(Region.level).where(Region.id == region_id))


def areas_within(session: Session, region_id: UUID) -> list[UUID]:
    """The area itself, or every area below a state or country (the tree is 3 levels deep)."""
    tree = select(Region.id, Region.level).where(Region.id == region_id).cte(recursive=True)
    tree = tree.union_all(select(Region.id, Region.level).where(Region.parent_id == tree.c.id))
    return list(session.scalars(select(tree.c.id).where(tree.c.level == "area")))


def areas_in_radius(session: Session, point: str, metres: float) -> list[UUID]:
    return list(
        session.scalars(
            select(Region.id).where(
                Region.level == "area",
                func.ST_DWithin(Region.centroid, func.ST_GeogFromText(point), metres),
            )
        )
    )


def nearest_area(session: Session, point: str) -> UUID:
    """Return the seeded area whose centroid is closest to a WGS84 point (EWKT)."""
    return session.scalars(
        select(Region.id)
        .where(Region.level == "area")
        .order_by(func.ST_Distance(Region.centroid, func.ST_GeogFromText(point)), Region.code)
        .limit(1)
    ).one()


def area_centroids(session: Session, ids: set[UUID]) -> dict[UUID, tuple[float, float]]:
    point = func.geometry(Region.centroid)
    rows = session.execute(
        select(Region.id, func.ST_Y(point, type_=Float), func.ST_X(point, type_=Float)).where(
            Region.id.in_(ids), Region.level == "area"
        )
    )
    return {area_id: (lat, lon) for area_id, lat, lon in rows}
