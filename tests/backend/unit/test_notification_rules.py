"""The notification rules table, templates and `.ics` builder (T-W5.01, ADR 0022)."""

import json
import re
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

import pytest

from gatherx.modules.notifications import ics, templates
from gatherx.modules.notifications.rules import RULES, kind_for_update

ROOT = Path(__file__).resolve().parents[3]
# INV-24 (system_design §8) with the host's removal of a member added by ADR 0022, as kind -> the
# phrase the invariant uses for it. Reconfirmation requests are a kind of T-W8.02: the table gets
# `reconfirm_request` then, and this test must list it as critical at that point.
INV24_CRITICAL = {
    "rsvp_offer": "offers",
    "rsvp_changed": "time",
    "venue_changed": "venue",
    "rsvp_removed": "removal",
    "activity_cancelled": "cancellation",
    "t24_standard": "T-24h",
    "t2_standard": "T-2h",
}
INV24_LATER = {"reconfirm_request": "reconfirmation requests"}


def _inv24_text() -> str:
    doc = (ROOT / "docs/architecture/system_design.md").read_text(encoding="utf-8")
    return next(line for line in doc.splitlines() if line.startswith("| INV-24 |"))


def test_the_critical_kinds_are_the_inv24_list() -> None:
    critical = {kind for kind, rule in RULES.items() if rule.critical}
    assert critical == set(INV24_CRITICAL)
    line = _inv24_text()
    for phrase in [*INV24_CRITICAL.values(), *INV24_LATER.values()]:
        assert phrase in line, f"INV-24 no longer mentions {phrase!r}"


def test_a_critical_kind_is_never_switched_off_by_the_email_setting() -> None:
    for kind, rule in RULES.items():
        if rule.critical:
            assert not rule.email_optional, kind
        if rule.email_optional:
            assert "email" in rule.channels, kind
    assert {kind for kind, rule in RULES.items() if rule.email_optional} == {
        "rsvp_confirmed",
        "user_reminder",
    }
    assert RULES["user_reminder"].channels == {"email", "in_app"}


def test_every_rule_has_a_channel_and_every_email_kind_a_template() -> None:
    email_kinds = {kind for kind, rule in RULES.items() if "email" in rule.channels}
    assert all(rule.channels for rule in RULES.values())
    assert email_kinds == templates.email_kinds()
    # Reminders are re-checked before sending, and so are offers and confirmations.
    assert {kind for kind, rule in RULES.items() if rule.stale_check == "reminder"} == {
        "t24_standard",
        "t2_standard",
        "user_reminder",
    }
    assert RULES["rsvp_offer"].stale_check == "offer"
    assert RULES["rsvp_confirmed"].stale_check == "confirmed"


def test_a_badge_notice_is_in_app_only_and_not_critical() -> None:
    rule = RULES["badge_awarded"]
    assert rule.channels == {"in_app"}
    assert not rule.critical
    assert not rule.email_optional


@pytest.mark.parametrize(
    ("status", "reason", "kind"),
    [
        ("confirmed", "join", "rsvp_confirmed"),
        ("confirmed", "accept", "rsvp_confirmed"),
        ("confirmed", "host_plays", None),
        ("waitlisted", "join", None),
        ("offered", "offer", "rsvp_offer"),
        ("offered", "time_changed", "rsvp_changed"),
        ("confirmed", "time_changed", "rsvp_changed"),
        ("waitlisted", "time_changed", "rsvp_changed"),
        ("expired", "time_changed", "rsvp_changed"),
        ("confirmed", "venue_changed", "venue_changed"),
        ("withdrawn", "removed_by_host", "rsvp_removed"),
        ("withdrawn", "withdraw", "activity_cancelled"),
        ("withdrawn", "time_changed", "rsvp_changed"),
        ("expired", "expire", "rsvp_expired"),
        ("cancelled", "cancel", None),
    ],
)
def test_rsvp_updates_map_to_one_kind(status: str, reason: str, kind: str | None) -> None:
    assert kind_for_update({"status": status, "reason": reason}) == kind
    assert kind is None or kind in RULES


def test_the_notification_code_never_reads_an_experiment_arm() -> None:
    """RQ2 messages are kinds of their own, sent by the intervention code (INV-26 in spirit)."""
    source = ROOT / "backend/src/gatherx/modules/notifications"
    words = re.compile(r"experiment|assignment|\barm\b|risk_|intervention_group", re.IGNORECASE)
    for path in source.glob("*.py"):
        text = re.sub(r'""".*?"""', "", path.read_text(encoding="utf-8"), flags=re.DOTALL)
        text = re.sub(r"#.*", "", text)
        assert not words.search(text), path.name


def test_the_ms_email_strings_are_listed_for_review() -> None:
    review = json.loads((ROOT / "frontend/shared/i18n/review.json").read_text(encoding="utf-8"))
    assert review["ms_email"] == templates.ms_keys()


START = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
END = datetime(2026, 12, 21, 13, 30, tzinfo=UTC)


def _placeholders(text: str) -> set[str]:
    return set(re.findall(r"\{(\w+)\}", text))


@pytest.mark.parametrize("kind", sorted(templates.email_kinds()))
def test_every_template_exists_in_the_three_languages_with_the_same_placeholders(
    kind: str,
) -> None:
    texts = templates._TEXT[kind]
    assert set(texts) == set(templates.LOCALES)
    assert {frozenset(_placeholders(part)) for pair in texts.values() for part in pair[:1]} == {
        frozenset(_placeholders(texts["en"][0]))
    }
    bodies = {frozenset(_placeholders(pair[1])) for pair in texts.values()}
    assert len(bodies) == 1 and {"title", "when", "link"} >= set(next(iter(bodies)))
    assert "{link}" in texts["en"][1]


@pytest.mark.parametrize("locale", [*templates.LOCALES, None, "fr"])
def test_render_fills_the_values_in_malaysia_time(locale: str | None) -> None:
    rendered = templates.render(
        "t24_standard",
        locale,
        title="Friday futsal",
        starts_at=START,
        ends_at=END,
        link="https://example.test/a/AbCdEfGhIj",
        optional=False,
    )
    assert "Friday futsal" in rendered.subject + rendered.body
    assert "2026-12-21 20:00–21:30 (UTC+8)" in rendered.body
    assert "https://example.test/a/AbCdEfGhIj" in rendered.body
    assert "{" not in rendered.body and "{" not in rendered.subject


def test_render_uses_the_requested_language_and_falls_back_to_english() -> None:
    def subject(locale: str | None) -> str:
        return templates.render(
            "t2_standard",
            locale,
            title="T",
            starts_at=START,
            ends_at=END,
            link="https://x.test",
            optional=False,
        ).subject

    assert subject("zh-CN") == "即将开始：T"
    assert subject("ms") == "Bermula tidak lama lagi: T"
    assert subject("en") == subject(None) == subject("fr") == "Starting soon: T"


def test_render_adds_the_settings_footer_only_to_optional_kinds() -> None:
    def body(optional: bool, locale: str) -> str:
        return templates.render(
            "rsvp_confirmed",
            locale,
            title="T",
            starts_at=START,
            ends_at=END,
            link="https://x.test",
            optional=optional,
        ).body

    for locale in templates.LOCALES:
        assert body(True, locale) != body(False, locale)
        assert body(True, locale).startswith(body(False, locale))


def test_a_title_is_one_plain_line_so_it_cannot_inject_a_header() -> None:
    title = "Fri\r\nBcc: someone@example.com\x00 <b>x</b> " + "y" * 200
    rendered = templates.render(
        "rsvp_changed",
        "en",
        title=title,
        starts_at=START,
        ends_at=END,
        link="https://x.test",
        optional=False,
    )
    assert "\n" not in rendered.subject and "\r" not in rendered.subject
    assert "\x00" not in rendered.subject and " " not in rendered.subject
    assert "<b>x</b>" in rendered.subject  # plain text: nothing is interpreted (INV-22)
    assert len(rendered.subject) < 140


def test_a_multi_day_activity_shows_both_dates() -> None:
    assert (
        templates.when_text(START, datetime(2026, 12, 22, 5, 0, tzinfo=UTC))
        == "2026-12-21 20:00–2026-12-22 13:00 (UTC+8)"
    )


ACTIVITY = UUID("11111111-2222-3333-4444-555555555555")


def _calendar(title: str = "Futsal", version: int = 1) -> str:
    return ics.build(
        activity_id=ACTIVITY,
        title=title,
        starts_at=START,
        ends_at=END,
        schedule_version=version,
        url="https://gatherx.test/a/AbCdEfGhIj",
        host="gatherx.test",
        now=datetime(2026, 12, 19, 8, 0, 5, tzinfo=UTC),
    )


def _unfold(calendar: str) -> list[str]:
    return calendar.replace("\r\n ", "").split("\r\n")[:-1]


def test_the_calendar_file_has_the_allowed_fields_only() -> None:
    lines = _unfold(_calendar())
    assert lines == [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//GatherX//Activity//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:{ACTIVITY}@gatherx.test",
        "DTSTAMP:20261219T080005Z",
        "SEQUENCE:1",
        "DTSTART:20261221T120000Z",
        "DTEND:20261221T133000Z",
        "SUMMARY:Futsal",
        "URL:https://gatherx.test/a/AbCdEfGhIj",
        "STATUS:CONFIRMED",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    names = {line.split(":", 1)[0].split(";", 1)[0] for line in lines}
    assert names.isdisjoint({"LOCATION", "GEO", "DESCRIPTION", "ORGANIZER", "ATTENDEE", "COMMENT"})


def test_the_uid_stays_and_the_sequence_follows_the_schedule_version() -> None:
    first, second = _unfold(_calendar(version=1)), _unfold(_calendar(version=4))
    uid = f"UID:{ACTIVITY}@gatherx.test"
    assert uid in first and uid in second
    assert "SEQUENCE:1" in first and "SEQUENCE:4" in second


def test_text_is_escaped_and_control_characters_dropped() -> None:
    lines = _unfold(_calendar(title="A, B; C\\D\nE\x00F "))
    assert r"SUMMARY:A\, B\; C\\D\nEF" in lines
    assert ics.escape_text("x\r\ny\rz") == "x\\ny\\nz"


def test_long_lines_fold_at_75_octets_without_splitting_a_character() -> None:
    title = "活动" * 60 + "é" * 50 + "x" * 100
    calendar = _calendar(title=title)
    assert calendar.endswith("\r\n") and "\n" not in calendar.replace("\r\n", "")
    for line in calendar.split("\r\n")[:-1]:
        assert len(line.encode()) <= 75, line
    assert all(line.startswith(" ") for line in calendar.split("\r\n") if line[:1] == " ")
    # Unfolding gives the original back, and every piece is whole characters.
    assert f"SUMMARY:{title}" in _unfold(calendar)
    assert "\ufffd" not in calendar


def test_a_short_line_is_not_folded() -> None:
    assert ics.fold("SUMMARY:short") == "SUMMARY:short"
    exact = "X" * 75
    assert ics.fold(exact) == exact
    assert ics.fold("X" * 76) == "X" * 75 + "\r\n X"
