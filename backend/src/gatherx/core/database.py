from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session
from sqlalchemy.types import UserDefinedType

from gatherx.core.config import get_settings


class Base(DeclarativeBase):
    pass


class GeographyPoint(UserDefinedType[str]):
    """Map a WGS84 PostGIS point through psycopg's text representation."""

    cache_ok = True

    def get_col_spec(self, **_kwargs: object) -> str:
        return "geography(Point,4326)"


@lru_cache
def get_engine() -> Engine:
    return create_engine(
        get_settings().database_url,
        pool_pre_ping=True,
        connect_args={
            "connect_timeout": 2,
        },
    )


def get_session() -> Iterator[Session]:
    with Session(get_engine()) as session:
        yield session
