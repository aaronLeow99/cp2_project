"""Keeps the import-linter contracts (T-W1.10) from being deleted or weakened unnoticed.

`lint-imports` checks the code against the contracts; this test checks the contracts themselves
and that the lint targets still run them.
"""

import json
import re
import tomllib
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
PYPROJECT = ROOT / "backend" / "pyproject.toml"


def _contracts() -> dict[str, dict[str, Any]]:
    config = tomllib.loads(PYPROJECT.read_text(encoding="utf-8"))["tool"]["importlinter"]
    assert config["root_package"] == "gatherx"
    assert config["include_external_packages"] is True
    return {contract["id"]: contract for contract in config["contracts"]}


def test_layer_contracts_are_exhaustive() -> None:
    contracts = _contracts()
    top = contracts["top-level-layers"]
    assert top["type"] == "layers"
    assert top["exhaustive"] is True
    assert top["layers"][-1] == "core | ml"
    assert top["layers"].index("modules") < top["layers"].index("integrations")
    assert top["layers"].index("integrations") < top["layers"].index("outbox")

    modules = contracts["module-layers"]
    assert modules["type"] == "layers"
    assert modules["containers"] == ["gatherx.modules"]
    assert modules["exhaustive"] is True
    assert modules["layers"][-1] == "regions"
    assert modules["layers"][-2] == "users"


def test_module_internals_stay_inside_their_module() -> None:
    contracts = _contracts()
    internals = contracts["module-internals"]
    assert internals["type"] == "forbidden"
    assert "gatherx.modules.*" in internals["source_modules"]
    assert {"gatherx.realtime", "gatherx.worker", "gatherx.main"} <= set(
        internals["source_modules"]
    )
    assert {
        "gatherx.modules.*.models",
        "gatherx.modules.*.repository",
        "gatherx.modules.*.state_machine",
    } <= set(internals["forbidden_modules"])

    routers = contracts["routers-in-main"]
    assert routers["type"] == "protected"
    assert routers["protected_modules"] == ["gatherx.modules.*.router"]
    assert routers["allowed_importers"] == ["gatherx.main"]

    adapters = contracts["adapters-public-surface"]
    assert set(adapters["source_modules"]) == {"gatherx.realtime", "gatherx.worker"}
    assert adapters["forbidden_modules"] == ["gatherx.modules.*.exceptions"]


def test_network_libraries_only_in_integrations() -> None:
    network = _contracts()["network-in-integrations"]
    assert network["type"] == "forbidden"
    assert not any(s.startswith("gatherx.integrations") for s in network["source_modules"])
    assert {"gatherx.modules", "gatherx.core", "gatherx.worker"} <= set(network["source_modules"])
    assert {"httpx", "requests", "smtplib"} <= set(network["forbidden_modules"])


BADGES_FORBIDDEN = ("experiment", "prediction", "recommend", "grouping")


def test_badges_cannot_reach_the_experiment_in_any_way() -> None:
    """INV-26, ADR 0011: badges are the same in both arms, so their code never sees an arm."""
    contract = _contracts()["badges-same-in-both-arms"]
    assert contract["type"] == "forbidden"
    assert contract["source_modules"] == ["gatherx.modules.badges"]
    assert contract["allow_indirect_imports"] is False
    forbidden = contract["forbidden_modules"]
    for name in BADGES_FORBIDDEN:
        assert any(entry.startswith(f"gatherx.modules.{name}") for entry in forbidden), name
        if (ROOT / "backend" / "src" / "gatherx" / "modules" / name).is_dir():
            # Once the package exists the bare name is valid and also covers its __init__.
            assert f"gatherx.modules.{name}" in forbidden, name


def test_badge_code_never_mentions_an_arm() -> None:
    """A second net under the contract: no arm or assignment logic inside the badges module."""
    words = {"arm", "assignment", "experiment", "treatment", "control", "intervention"}
    words |= {"variant", "cohort", "grouping", "prediction", "recommend"}
    package = ROOT / "backend" / "src" / "gatherx" / "modules" / "badges"
    files = sorted(package.glob("*.py"))
    assert files
    for path in files:
        tokens = set(re.findall(r"[a-z]+", path.read_text(encoding="utf-8").lower()))
        assert not tokens & words, (path.name, sorted(tokens & words))


def test_lint_targets_run_import_linter() -> None:
    makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
    lint_backend = makefile.split("lint-backend:", 1)[1].split("\n\n", 1)[0]
    assert "lint-imports backend/pyproject.toml" in lint_backend

    scripts = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
    assert "lint-imports backend/pyproject.toml" in scripts["lint:backend"]
