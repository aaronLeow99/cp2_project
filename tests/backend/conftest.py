"""Suite-wide pytest hooks.

With GATHERX_REQUIRE_INTEGRATION=1 (set in CI), a skipped test marked `integration` fails the run,
so a missing database or a missing GATHERX_RUN_INTEGRATION=1 cannot turn CI green silently.
"""

import os

import pytest

pytest_plugins = ["pytester"]

REQUIRE_INTEGRATION = "GATHERX_REQUIRE_INTEGRATION"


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
