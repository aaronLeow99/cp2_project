import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.modules.users import service
from gatherx.modules.users.models import User
from gatherx.modules.users.schemas import ProfilePatch

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("GATHERX_RUN_INTEGRATION") != "1", reason="Requires PostgreSQL"
    ),
]


@pytest.fixture
def users() -> Iterator[list[UUID]]:
    ids = [uuid4() for _ in range(8)]
    with Session(get_engine()) as session, session.begin():
        session.add_all(
            User(id=id_, email=f"{id_.hex}@example.com", password_hash="x", display_name="Race")
            for id_ in ids
        )
    try:
        yield ids
    finally:
        with Session(get_engine()) as session, session.begin():
            session.execute(delete(User).where(User.id.in_(ids)))


def test_concurrent_onboarding_with_one_name_gives_one_owner(users: list[UUID]) -> None:
    name = f"race_{uuid4().hex[:8]}"
    barrier = Barrier(len(users))

    def claim(user_id: UUID) -> str:
        barrier.wait()
        with Session(get_engine()) as session:
            try:
                service.patch_profile(session, user_id, ProfilePatch(username=name))
            except service.UsernameTaken:
                return "taken"
        return "ok"

    with ThreadPoolExecutor(len(users)) as pool:
        results = list(pool.map(claim, users))
    assert sorted(results) == ["ok"] + ["taken"] * (len(users) - 1)
    with Session(get_engine()) as session:
        owners = session.scalars(select(User.id).where(User.username == name)).all()
    assert len(owners) == 1
