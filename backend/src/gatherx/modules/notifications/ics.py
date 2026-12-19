"""An iCalendar (RFC 5545) file for one activity, built from an allowlist of fields (INV-20).

It is an export, nothing more: a calendar app that imported an earlier file does not learn of a
later change by itself. The UID is stable per activity and SEQUENCE is the activity's
`schedule_version`, so a file sent after a change replaces the older event when the person
imports it. There is no LOCATION, GEO, DESCRIPTION, ORGANIZER or ATTENDEE: the venue address,
coordinates, payment details and other people stay on the activity page (INV-20, D-08).
"""

import re
from datetime import UTC, datetime
from uuid import UUID

_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]")
_LINE_OCTETS = 75


def escape_text(value: str) -> str:
    """Escape a TEXT value (RFC 5545 section 3.3.11); control characters are dropped."""
    value = _CONTROL.sub("", value.replace("\r\n", "\n").replace("\r", "\n"))
    return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line: str) -> str:
    """Fold a content line at 75 octets without splitting a UTF-8 character (section 3.1)."""
    parts: list[str] = []
    current: list[str] = []
    size = 0
    # A continuation line starts with one space, which counts towards its 75 octets.
    limit = _LINE_OCTETS
    for char in line:
        width = len(char.encode())
        if size + width > limit:
            parts.append("".join(current))
            current, size, limit = [], 1, _LINE_OCTETS
        current.append(char)
        size += width
    parts.append("".join(current))
    return "\r\n ".join(parts)


def _utc(value: datetime) -> str:
    return value.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def build(
    *,
    activity_id: UUID,
    title: str,
    starts_at: datetime,
    ends_at: datetime,
    schedule_version: int,
    url: str,
    host: str,
    now: datetime,
) -> str:
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//GatherX//Activity//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:{activity_id}@{host}",
        f"DTSTAMP:{_utc(now)}",
        f"SEQUENCE:{schedule_version}",
        f"DTSTART:{_utc(starts_at)}",
        f"DTEND:{_utc(ends_at)}",
        f"SUMMARY:{escape_text(title)}",
        f"URL:{_CONTROL.sub('', url)}",
        "STATUS:CONFIRMED",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "".join(fold(line) + "\r\n" for line in lines)
