import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from threading import Barrier, Event
from time import monotonic, sleep
from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.modules.users import repository, service
from gatherx.modules.users.models import User, UsernameHistory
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


def _onboard(user_id: UUID, name: str) -> None:
    with Session(get_engine()) as session:
        service.patch_profile(session, user_id, ProfilePatch(username=name))


def _change(user_id: UUID, name: str) -> str:
    with Session(get_engine()) as session:
        try:
            service.change_username(session, user_id, name)
        except service.UsernameTaken:
            return "taken"
    return "ok"


def _wait_until_blocked() -> None:
    """Until a connection to this test's database waits for a lock."""
    deadline = monotonic() + 10
    with get_engine().connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        while not conn.execute(
            text(
                "SELECT count(*) FROM pg_stat_activity"
                " WHERE datname = current_database() AND wait_event_type = 'Lock'"
            )
        ).scalar_one():
            assert monotonic() < deadline, "nothing waited for the change in progress"
            sleep(0.02)


def test_concurrent_changes_to_one_name_give_one_owner(users: list[UUID]) -> None:
    names = [f"race_{uuid4().hex[:8]}" for _ in users]
    for user_id, name in zip(users, names, strict=True):
        _onboard(user_id, name)
    wanted = f"race_{uuid4().hex[:8]}"
    barrier = Barrier(len(users))

    def claim(user_id: UUID) -> str:
        barrier.wait()
        return _change(user_id, wanted)

    with ThreadPoolExecutor(len(users)) as pool:
        results = list(pool.map(claim, users))
    assert sorted(results) == ["ok"] + ["taken"] * (len(users) - 1)
    # Those refused keep their name, and their change for the next 30 days.
    winner = results.index("ok")
    with Session(get_engine()) as session:
        rows = {row.id: row for row in session.scalars(select(User).where(User.id.in_(users)))}
        given_up = session.scalars(
            select(UsernameHistory.old_username).where(UsernameHistory.user_id.in_(users))
        ).all()
        for index, user_id in enumerate(users):
            row, won = rows[user_id], index == winner
            assert row.username == (wanted if won else names[index])
            assert (row.username_changed_at is not None) == won
    assert given_up == [names[winner]]


def test_a_name_being_given_up_cannot_be_taken_by_another_account(
    users: list[UUID], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The old name is free in `users` only from the commit that also reserves it."""
    owner, other = users[:2]
    old, new = f"race_{uuid4().hex[:8]}", f"race_{uuid4().hex[:8]}"
    _onboard(owner, old)
    reserved, release = Event(), Event()
    record = repository.record_username_change

    def pause(session: Session, user_id: UUID, given_up: str, taken: str, now: datetime) -> None:
        record(session, user_id, given_up, taken, now)
        session.flush()
        reserved.set()
        assert release.wait(20)

    monkeypatch.setattr(repository, "record_username_change", pause)

    def take_old_name() -> str:
        assert reserved.wait(20)
        try:
            _onboard(other, old)
        except service.UsernameTaken:
            return "taken"
        return "ok"

    with ThreadPoolExecutor(2) as pool:
        change = pool.submit(_change, owner, new)
        take = pool.submit(take_old_name)
        try:
            _wait_until_blocked()
        finally:
            release.set()
        assert change.result() == "ok"
        assert take.result() == "taken"


def test_two_accounts_asking_for_each_others_name_both_keep_their_own(users: list[UUID]) -> None:
    pair = users[:2]
    names = [f"race_{uuid4().hex[:8]}" for _ in pair]
    for user_id, name in zip(pair, names, strict=True):
        _onboard(user_id, name)
    barrier = Barrier(2)

    def swap(index: int) -> str:
        barrier.wait()
        return _change(pair[index], names[1 - index])

    with ThreadPoolExecutor(2) as pool:
        assert list(pool.map(swap, range(2))) == ["taken", "taken"]
