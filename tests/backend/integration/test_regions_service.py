import os
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.modules.regions import service as regions
from gatherx.modules.regions.exceptions import RegionNotFound
from gatherx.modules.regions.models import Region

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1",
        reason="Set GATHERX_RUN_INTEGRATION=1 with a migrated PostgreSQL database",
    ),
]


def _id(session: Session, code: str) -> UUID:
    return session.scalars(select(Region.id).where(Region.code == code)).one()


def test_areas_within_a_state_are_its_child_areas() -> None:
    with Session(get_engine()) as session:
        state = _id(session, "my-sgr")
        expected = set(
            session.scalars(
                select(Region.id).where(Region.parent_id == state, Region.level == "area")
            )
        )

        assert set(regions.areas_within(session, state)) == expected
        assert _id(session, "my-sgr-petaling-jaya") in expected
        assert _id(session, "my-kl-bangsar") not in expected


def test_areas_within_the_country_are_every_area() -> None:
    with Session(get_engine()) as session:
        areas = set(session.scalars(select(Region.id).where(Region.level == "area")))

        assert set(regions.areas_within(session, _id(session, "my"))) == areas


def test_areas_within_an_area_is_the_area_itself() -> None:
    with Session(get_engine()) as session:
        area = _id(session, "my-sgr-petaling-jaya")

        assert regions.areas_within(session, area) == [area]


def test_areas_within_an_unknown_region_raises() -> None:
    with Session(get_engine()) as session, pytest.raises(RegionNotFound):
        regions.areas_within(session, uuid4())


def test_is_area_only_for_area_level() -> None:
    with Session(get_engine()) as session:
        assert regions.is_area(session, _id(session, "my-kl-bangsar"))
        assert not regions.is_area(session, _id(session, "my-kl"))
        assert not regions.is_area(session, _id(session, "my"))
        assert not regions.is_area(session, uuid4())


def test_nearest_area_uses_centroids() -> None:
    with Session(get_engine()) as session:
        # A point beside the Bangsar centroid (101.6710, 3.1300).
        assert regions.nearest_area(session, 3.1302, 101.6712) == _id(session, "my-kl-bangsar")
