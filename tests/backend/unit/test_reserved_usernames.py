import re
from pathlib import Path

from gatherx.modules.users.reserved import RESERVED_USERNAMES
from gatherx.modules.users.schemas import USERNAME_PATTERN

ROOT = Path(__file__).resolve().parents[3]
OWNER_LIST = {
    "admin",
    "administrator",
    "root",
    "gatherx",
    "support",
    "help",
    "official",
    "staff",
    "moderator",
    "system",
    "api",
    "null",
    "undefined",
}


def _first_segments(text: str, pattern: str) -> set[str]:
    return {match.replace("-", "_") for match in re.findall(pattern, text)}


def test_owner_list_is_reserved() -> None:
    assert OWNER_LIST <= RESERVED_USERNAMES


def test_every_web_first_segment_is_reserved() -> None:
    router = (ROOT / "frontend/web/src/app/router.tsx").read_text(encoding="utf-8")
    planned = (ROOT / "docs/architecture/web_architecture.md").read_text(encoding="utf-8")
    segments = _first_segments(router, r'path: "/([a-z][a-z-]*)') | _first_segments(
        planned, r"`/([a-z][a-z-]*)"
    )
    usable = {segment for segment in segments if USERNAME_PATTERN.fullmatch(segment)}
    assert {"login", "signup", "settings", "onboarding"} <= usable
    assert usable - RESERVED_USERNAMES == set()


def test_reserved_names_are_valid_usernames() -> None:
    # A name the pattern rejects anyway would never be checked: keep the list meaningful.
    assert all(USERNAME_PATTERN.fullmatch(name) for name in RESERVED_USERNAMES)
