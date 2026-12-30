"""Suite-wide pytest hooks and the test database.

With GATHERX_REQUIRE_INTEGRATION=1 (set in CI), a skipped test marked `integration` fails the run,
so a missing database or a missing GATHERX_RUN_INTEGRATION=1 cannot turn CI green silently.

Integration tests (GATHERX_RUN_INTEGRATION=1) run on a database of their own: created and migrated
when the session starts, dropped when it ends, on the same server as DATABASE_URL. They never read
or write the database `make dev` fills, so demo data, test accounts and the Docker worker cannot
change a result, and a run leaves nothing behind there.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import URL, create_engine, make_url, text

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine

pytest_plugins = ["pytester"]

REQUIRE_INTEGRATION = "GATHERX_REQUIRE_INTEGRATION"
ROOT = Path(__file__).parents[2]


class _IntegrationGuard:
    def __init__(self) -> None:
        self.skipped: list[str] = []

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        if report.skipped and "integration" in report.keywords:
            self.skipped.append(report.nodeid)

    def pytest_sessionfinish(self, session: pytest.Session) -> None:
        if self.skipped and session.exitstatus == pytest.ExitCode.OK:
            session.exitstatus = pytest.ExitCode.TESTS_FAILED

    def pytest_terminal_summary(self, terminalreporter: pytest.TerminalReporter) -> None:
        if not self.skipped:
            return
        terminalreporter.write_line(
            f"{len(self.skipped)} integration test(s) skipped while {REQUIRE_INTEGRATION}=1; "
            "set GATHERX_RUN_INTEGRATION=1 and start PostgreSQL and Redis:",
            red=True,
        )
        for nodeid in self.skipped:
            terminalreporter.write_line(f"  {nodeid}", red=True)


def pytest_configure(config: pytest.Config) -> None:
    if os.environ.get(REQUIRE_INTEGRATION) == "1":
        config.pluginmanager.register(_IntegrationGuard(), "gatherx-integration-guard")


def _migrate(url: URL) -> None:
    """The init extensions, then every migration, as `make migrate` does for a real database."""
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            init = (ROOT / "database" / "init" / "01_extensions.sql").read_text(encoding="utf-8")
            for statement in filter(str.strip, init.split(";")):
                conn.execute(text(statement))
            conn.commit()
            config = Config(str(ROOT / "backend" / "alembic.ini"))
            config.attributes["connection"] = conn
            command.upgrade(config, "head")
            conn.commit()
    finally:
        engine.dispose()


@pytest.fixture(scope="session", autouse=True)
def _test_database(request: pytest.FixtureRequest) -> Iterator[None]:
    """Point the app at a throwaway database before the first integration test touches one.

    Autouse and session scoped, but only set up once a test really runs: a run of unit tests, or
    of tests that are all skipped (see test_integration_guard.py), never creates a database.
    """
    needed = os.environ.get("GATHERX_RUN_INTEGRATION") == "1" and any(
        item.get_closest_marker("integration") for item in request.session.items
    )
    if not needed:
        yield
        return
    base = make_url(get_settings().database_url)
    name = f"{base.database}_test_{uuid4().hex[:8]}"
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    saved = os.environ.get("DATABASE_URL")
    try:
        with admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{name}"'))
        url = base.set(database=name)
        _migrate(url)
        os.environ["DATABASE_URL"] = url.render_as_string(hide_password=False)
        get_settings.cache_clear()
        get_engine.cache_clear()
        try:
            yield
        finally:
            get_engine().dispose()
            get_engine.cache_clear()
    finally:
        if saved is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = saved
        get_settings.cache_clear()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


DRAIN_PASSES = 20
"""How many dispatch calls `drain_until_idle` makes before it fails the test (25 rows a call)."""

type Drain = Callable[[Callable[[], object], str], None]


def _due_outbox_rows(kind: str) -> int:
    """Rows of `kind` that a dispatch call would claim now (committed rows, as the API writes)."""
    with get_engine().connect() as conn:
        return int(
            conn.execute(
                text(
                    "SELECT count(*) FROM outbox_events WHERE event_type = :kind"
                    " AND status IN ('pending', 'retry_pending') AND available_at <= :now"
                ),
                {"kind": kind, "now": datetime.now(UTC)},
            ).scalar_one()
        )


@pytest.fixture
def drain_until_idle() -> Drain:
    """Call `step` (one dispatch call) until no outbox row of `kind` is due.

    One dispatch call handles one batch, oldest rows first, and rows that earlier tests left due
    come before this test's own; so a single call may not reach them. The count a call returns
    is no stop signal either: it leaves out rows whose consumer failed. Past `DRAIN_PASSES` the
    test fails with the reason instead of looping forever.
    """

    def drain(step: Callable[[], object], kind: str) -> None:
        for _ in range(DRAIN_PASSES):
            step()
            if not _due_outbox_rows(kind):
                return
        pytest.fail(
            f"{_due_outbox_rows(kind)} {kind!r} outbox rows are still due after {DRAIN_PASSES}"
            " dispatch calls: rows left behind by other tests, or a consumer that keeps adding"
            " rows of the same kind"
        )

    return drain
