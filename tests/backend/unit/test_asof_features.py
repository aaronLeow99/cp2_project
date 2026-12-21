import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def test_inv10_and_inv11_point_in_time_research_contracts() -> None:
    result = subprocess.run(
        [sys.executable, "-m", "unittest", "research.tests.test_asof_features"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
