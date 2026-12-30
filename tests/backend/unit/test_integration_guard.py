from pathlib import Path

import pytest

CONFTEST = Path(__file__).parents[1] / "conftest.py"
SKIPPED_INTEGRATION = """
import pytest

pytestmark = [pytest.mark.integration, pytest.mark.skipif(True, reason="no database")]


def test_needs_database():
    pass
"""


def _suite(pytester: pytest.Pytester, body: str) -> None:
    pytester.makeconftest(CONFTEST.read_text(encoding="utf-8"))
    pytester.makeini("[pytest]\nmarkers =\n    integration: requires PostgreSQL and Redis\n")
    pytester.makepyfile(test_suite=body)


def test_skipped_integration_test_fails_when_required(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GATHERX_REQUIRE_INTEGRATION", "1")
    _suite(pytester, SKIPPED_INTEGRATION)
    result = pytester.runpytest()
    assert result.ret == pytest.ExitCode.TESTS_FAILED
    result.stdout.fnmatch_lines(["*1 integration test(s) skipped while*", "*test_needs_database*"])


def test_skipped_integration_test_is_allowed_locally(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("GATHERX_REQUIRE_INTEGRATION", raising=False)
    _suite(pytester, SKIPPED_INTEGRATION)
    assert pytester.runpytest().ret == pytest.ExitCode.OK


def test_other_skips_are_allowed_when_required(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GATHERX_REQUIRE_INTEGRATION", "1")
    _suite(
        pytester,
        "import pytest\n\n\n@pytest.mark.skip(reason='not integration')\ndef test_x():\n    pass\n",
    )
    assert pytester.runpytest().ret == pytest.ExitCode.OK
