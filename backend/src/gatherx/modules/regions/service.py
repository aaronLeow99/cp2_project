"""Regions: read-only area reference data (ADR 0012). Imports no other module."""

from uuid import UUID

from sqlalchemy.orm import Session

from gatherx.modules.regions import repository
from gatherx.modules.regions.exceptions import RegionNotFound
from gatherx.modules.regions.schemas import RegionLevel, RegionList, RegionView


def list_regions(session: Session) -> RegionList:
    return RegionList(
        items=[RegionView.model_validate(row) for row in repository.list_regions(session)]
    )


def area_name(session: Session, region_id: UUID) -> str | None:
    return repository.area_name(session, region_id)


def area_names(session: Session, ids: set[UUID]) -> dict[UUID, str]:
    """The names of the areas among `ids`, in one query."""
    return repository.area_names(session, ids) if ids else {}


def is_area(session: Session, region_id: UUID) -> bool:
    """Whether the id is a region of level `area` (the unit users pick)."""
    return repository.level_of(session, region_id) == RegionLevel.AREA


def areas_within(session: Session, region_id: UUID) -> list[UUID]:
    """The ids of the areas in a region: itself for an area, its child areas otherwise."""
    if repository.level_of(session, region_id) is None:
        raise RegionNotFound
    return repository.areas_within(session, region_id)


def areas_in_radius(
    session: Session, latitude: float, longitude: float, metres: float
) -> list[UUID]:
    return repository.areas_in_radius(session, f"SRID=4326;POINT({longitude} {latitude})", metres)


def nearest_area(session: Session, latitude: float, longitude: float) -> UUID:
    """The area whose centroid is closest to a WGS84 point."""
    return repository.nearest_area(session, f"SRID=4326;POINT({longitude} {latitude})")


def area_centroids(session: Session, ids: set[UUID]) -> dict[UUID, tuple[float, float]]:
    return repository.area_centroids(session, ids) if ids else {}
