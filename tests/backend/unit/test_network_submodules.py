"""Network submodules stay in gatherx.integrations (system_design 5.3).

import-linter forbids only top-level external names, so `urllib` and `http` cannot be listed
there without also forbidding `urllib.parse` and `http.HTTPStatus`. This test scans the source
for the network submodules themselves.
"""

import ast
from pathlib import Path

SRC = Path(__file__).resolve().parents[3] / "backend" / "src" / "gatherx"
INTEGRATIONS = SRC / "integrations"
NETWORK_SUBMODULES = frozenset({"urllib.request", "http.client", "http.server"})


def _imported_modules(tree: ast.AST) -> set[str]:
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module)
            # `from urllib import request` and `from http import client`
            names.update(f"{node.module}.{alias.name}" for alias in node.names)
    return names


def _network_submodule(name: str) -> str | None:
    for sub in NETWORK_SUBMODULES:
        if name == sub or name.startswith(f"{sub}."):
            return sub
    return None


def network_imports_outside_integrations(root: Path = SRC) -> list[str]:
    found: set[str] = set()
    for path in sorted(root.rglob("*.py")):
        if path.is_relative_to(INTEGRATIONS):
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for name in _imported_modules(tree):
            sub = _network_submodule(name)
            if sub is not None:
                found.add(f"{path.relative_to(root).as_posix()}: {sub}")
    return sorted(found)


def test_network_submodules_only_in_integrations() -> None:
    assert network_imports_outside_integrations() == []


def test_scanner_finds_every_import_form() -> None:
    tree = ast.parse(
        "import urllib.request\n"
        "from http import client\n"
        "from http.server import HTTPServer\n"
        "from urllib.parse import urlsplit\n"
        "from http import HTTPStatus\n"
    )
    found = {_network_submodule(name) for name in _imported_modules(tree)} - {None}
    assert found == {"urllib.request", "http.client", "http.server"}
