"""Repositories never end a transaction (system_design 5.1: repository.py flushes, never commits).

Services own the transaction (`with session.begin():`). A repository that commits, rolls back,
opens its own transaction or closes the session would split one unit of work in two. Savepoints
(`begin_nested`) stay allowed: they end inside the caller's transaction.
"""

import ast
from pathlib import Path

SRC = Path(__file__).resolve().parents[3] / "backend" / "src" / "gatherx"
FORBIDDEN = frozenset({"commit", "rollback", "begin", "close"})


def _transaction_calls(tree: ast.AST) -> list[tuple[int, str]]:
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in FORBIDDEN
        ):
            found.append((node.lineno, node.func.attr))
    return sorted(found)


def repository_transaction_calls(root: Path = SRC) -> list[str]:
    found: list[str] = []
    for path in sorted(root.rglob("repository*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for line, name in _transaction_calls(tree):
            found.append(f"{path.relative_to(root).as_posix()}:{line}: .{name}()")
    return found


def test_repositories_do_not_end_transactions() -> None:
    assert repository_transaction_calls() == []


def test_scanner_finds_transaction_calls() -> None:
    tree = ast.parse(
        "session.commit()\n"
        "self.session.rollback()\n"
        "with session.begin():\n    pass\n"
        "session.close()\n"
        "with session.begin_nested():\n    pass\n"
        "session.flush()\n"
    )
    names = [name for _, name in _transaction_calls(tree)]
    assert names == ["commit", "rollback", "begin", "close"]


def test_scanner_covers_every_repository_module() -> None:
    assert len(list(SRC.rglob("repository*.py"))) >= 10
