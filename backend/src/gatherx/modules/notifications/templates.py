"""Notification emails and pushes in en, zh-CN and ms (T-W5.01, ADR 0022).

The backend image is built from `backend/` alone and cannot read `frontend/shared/i18n`, so the
text lives here. Every ms string is machine-drafted and listed in
`frontend/shared/i18n/review.json` under `ms_email` or `ms_push` until a reviewer approves it
(T-W7.04); a test keeps them in step.

Plain text only. An email names the activity and its time (Malaysia time) and links to the
activity page. It never carries the address, coordinates, payment instructions, other people's
names or a cancellation reason (INV-20, D-08): the page shows those to people entitled to them.
"""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

LOCALES = ("en", "zh-CN", "ms")
DEFAULT_LOCALE = "en"
# Malaysia has one offset all year, so a fixed offset is exact.
_MYT = timezone(timedelta(hours=8))
_TITLE_LIMIT = 80
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f  ]+")

# kind -> locale -> (subject, body). Placeholders: {title}, {when}, {link}.
_TEXT: dict[str, dict[str, tuple[str, str]]] = {
    "t24_standard": {
        "en": (
            "Tomorrow: {title}",
            '"{title}" starts within 24 hours.\n\nWhen: {when}\n\nActivity page: {link}',
        ),
        "zh-CN": (
            "明天的活动：{title}",
            "“{title}”将在 24 小时内开始。\n\n时间：{when}\n\n活动页面：{link}",
        ),
        "ms": (
            "Esok: {title}",
            '"{title}" bermula dalam masa 24 jam.\n\nMasa: {when}\n\nHalaman aktiviti: {link}',
        ),
    },
    "user_reminder": {
        "en": (
            "Your reminder: {title}",
            '"{title}" is coming up.\n\nWhen: {when}\n\nActivity page: {link}',
        ),
        "zh-CN": (
            "你的自选提醒：{title}",
            "“{title}”即将开始。\n\n时间：{when}\n\n活动页面：{link}",
        ),
        "ms": (
            "Peringatan anda: {title}",
            '"{title}" akan bermula tidak lama lagi.\n\nMasa: {when}\n\nHalaman aktiviti: {link}',
        ),
    },
}

# message -> locale -> the whole text of a push. No placeholders: a push passes through Expo and
# Google and shows on a locked phone, so it names no activity, place, time or person (D-29).
_PUSH_TEXT: dict[str, dict[str, str]] = {
    "offer": {
        "en": "A place is being held for you. Open GatherX soon to see it.",
        "zh-CN": "有一个空位留给你，请尽快打开查看。",
        "ms": "Ada satu tempat disimpan untuk anda. Sila buka GatherX segera.",
    },
    "changed": {
        "en": "An activity you joined has changed.",
        "zh-CN": "你参加的活动有变动。",
        "ms": "Ada perubahan pada aktiviti yang anda sertai.",
    },
    "cancelled": {
        "en": "An activity you joined was cancelled.",
        "zh-CN": "你参加的活动取消了。",
        "ms": "Aktiviti yang anda sertai telah dibatalkan.",
    },
    "removed": {
        "en": "There is a change to your booking.",
        "zh-CN": "你的报名有变动。",
        "ms": "Ada perubahan pada tempahan anda.",
    },
    "starts_soon": {
        "en": "An activity you joined starts soon.",
        "zh-CN": "你参加的活动快开始了。",
        "ms": "Aktiviti yang anda sertai akan bermula tidak lama lagi.",
    },
    "own_reminder": {
        "en": "This is the activity reminder you set.",
        "zh-CN": "这是你设的活动提醒。",
        "ms": "Ini peringatan aktiviti yang anda tetapkan.",
    },
}
_PUSH_MESSAGE = {
    "rsvp_offer": "offer",
    "rsvp_changed": "changed",
    "venue_changed": "changed",
    "rsvp_removed": "removed",
    "activity_cancelled": "cancelled",
    "t24_standard": "starts_soon",
    "t2_standard": "starts_soon",
    "user_reminder": "own_reminder",
}

# Added to the emails the setting can switch off, so the person knows where to do it.
_OPTIONAL_FOOTER = {
    "en": "You can turn these emails off in Settings. The reminder a day before an activity you "
    "joined is always emailed.",
    "zh-CN": "你可以在设置中关闭这类邮件。你所参加活动开始前一天的提醒邮件始终会发送。",
    "ms": "Anda boleh mematikan e-mel ini dalam Tetapan. E-mel peringatan sehari sebelum aktiviti "
    "yang anda sertai bermula sentiasa dihantar.",
}


@dataclass(frozen=True)
class Rendered:
    subject: str
    body: str


def email_kinds() -> frozenset[str]:
    return frozenset(_TEXT)


def ms_keys() -> list[str]:
    """The ms strings awaiting review, as `kind.subject` and `kind.body` (review.json)."""
    keys = [f"{kind}.{part}" for kind in _TEXT for part in ("subject", "body")]
    return sorted([*keys, "footer.optional"])


def push_kinds() -> frozenset[str]:
    return frozenset(_PUSH_MESSAGE)


def ms_push_keys() -> list[str]:
    """The ms push texts awaiting review, by message (review.json)."""
    return sorted(_PUSH_TEXT)


def push_text(kind: str, locale: str | None) -> str:
    return _PUSH_TEXT[_PUSH_MESSAGE[kind]][locale_or_default(locale)]


def locale_or_default(locale: str | None) -> str:
    return locale if locale in LOCALES else DEFAULT_LOCALE


def clean_title(title: str) -> str:
    """One line of plain text: control characters and line breaks become spaces."""
    text = _CONTROL.sub(" ", title).strip()
    return text if len(text) <= _TITLE_LIMIT else text[: _TITLE_LIMIT - 1] + "…"


def when_text(starts_at: datetime, ends_at: datetime) -> str:
    start, end = starts_at.astimezone(_MYT), ends_at.astimezone(_MYT)
    same_day = start.date() == end.date()
    end_text = end.strftime("%H:%M" if same_day else "%Y-%m-%d %H:%M")
    return f"{start:%Y-%m-%d %H:%M}–{end_text} (UTC+8)"


def render(
    kind: str,
    locale: str | None,
    *,
    title: str,
    starts_at: datetime,
    ends_at: datetime,
    link: str,
    optional: bool,
) -> Rendered:
    chosen = locale_or_default(locale)
    subject, body = _TEXT[kind][chosen]
    values = {"title": clean_title(title), "when": when_text(starts_at, ends_at), "link": link}
    text = body.format(**values)
    if optional:
        text += "\n\n" + _OPTIONAL_FOOTER[chosen]
    return Rendered(subject.format(**values), text)
