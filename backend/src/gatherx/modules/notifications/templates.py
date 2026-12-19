"""Notification emails in en, zh-CN and ms (T-W5.01, ADR 0022).

The backend image is built from `backend/` alone and cannot read `frontend/shared/i18n`, so the
email text lives here. Every ms string is machine-drafted and listed in
`frontend/shared/i18n/review.json` under `ms_email` until a reviewer approves it (T-W7.04); a test
keeps the two in step.

Plain text only. A message names the activity and its time (Malaysia time) and links to the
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
    "rsvp_confirmed": {
        "en": (
            "You are in: {title}",
            'Your place in "{title}" is confirmed.\n\nWhen: {when}\n\nActivity page: {link}\n\n'
            "A calendar file (.ics) is attached. It is a copy: if the time changes, we email you "
            "a new one, but your calendar does not update by itself.",
        ),
        "zh-CN": (
            "已确认参加：{title}",
            "你在“{title}”中的名额已确认。\n\n时间：{when}\n\n活动页面：{link}\n\n"
            "邮件附有日历文件（.ics）。它只是一份副本：时间变更时我们会再发一份，"
            "但你的日历不会自动更新。",
        ),
        "ms": (
            "Anda disahkan: {title}",
            'Tempat anda dalam "{title}" telah disahkan.\n\nMasa: {when}\n\n'
            "Halaman aktiviti: {link}\n\n"
            "Fail kalendar (.ics) dilampirkan. Ia hanya salinan: jika masa berubah, kami akan "
            "menghantar yang baharu, tetapi kalendar anda tidak dikemas kini sendiri.",
        ),
    },
    "rsvp_offer": {
        "en": (
            "A place opened up: {title}",
            'A place opened up in "{title}" and it is yours if you want it.\n\nWhen: {when}\n\n'
            "Open the activity page and accept before the offer ends. It does not last long: "
            "{link}",
        ),
        "zh-CN": (
            "有空位了：{title}",
            "“{title}”有了空位，你想要的话就是你的。\n\n时间：{when}\n\n"
            "请在邀请结束前打开活动页面并接受，时间不长：{link}",
        ),
        "ms": (
            "Ada tempat kosong: {title}",
            'Ada tempat kosong dalam "{title}" dan ia milik anda jika anda mahu.\n\n'
            "Masa: {when}\n\nBuka halaman aktiviti dan terima sebelum tawaran tamat. "
            "Tawaran ini tidak lama: {link}",
        ),
    },
    "rsvp_changed": {
        "en": (
            "Your booking changed: {title}",
            'Something changed in "{title}", which you joined.\n\nTime now: {when}\n\n'
            "Check your booking on the activity page: {link}",
        ),
        "zh-CN": (
            "你的预订有变化：{title}",
            "你参加的“{title}”有变化。\n\n现在的时间：{when}\n\n请在活动页面查看你的预订：{link}",
        ),
        "ms": (
            "Tempahan anda berubah: {title}",
            'Ada perubahan pada "{title}" yang anda sertai.\n\nMasa sekarang: {when}\n\n'
            "Semak tempahan anda di halaman aktiviti: {link}",
        ),
    },
    "venue_changed": {
        "en": (
            "The place changed: {title}",
            'The place of "{title}" changed.\n\nTime: {when}\n\n'
            "See the new place on the activity page: {link}",
        ),
        "zh-CN": (
            "地点有变化：{title}",
            "“{title}”的地点有变化。\n\n时间：{when}\n\n请在活动页面查看新地点：{link}",
        ),
        "ms": (
            "Tempat berubah: {title}",
            'Tempat "{title}" telah berubah.\n\nMasa: {when}\n\n'
            "Lihat tempat baharu di halaman aktiviti: {link}",
        ),
    },
    "rsvp_removed": {
        "en": (
            "You were removed: {title}",
            'The host removed you from "{title}".\n\nTime: {when}\n\nActivity page: {link}',
        ),
        "zh-CN": (
            "你已被移出：{title}",
            "主办人已将你移出“{title}”。\n\n时间：{when}\n\n活动页面：{link}",
        ),
        "ms": (
            "Anda telah dikeluarkan: {title}",
            'Tuan rumah telah mengeluarkan anda daripada "{title}".\n\nMasa: {when}\n\n'
            "Halaman aktiviti: {link}",
        ),
    },
    "activity_cancelled": {
        "en": (
            "Cancelled: {title}",
            '"{title}" was cancelled by the host.\n\nIt was due: {when}\n\nActivity page: {link}',
        ),
        "zh-CN": (
            "已取消：{title}",
            "主办人取消了“{title}”。\n\n原定时间：{when}\n\n活动页面：{link}",
        ),
        "ms": (
            "Dibatalkan: {title}",
            '"{title}" telah dibatalkan oleh tuan rumah.\n\nAsalnya: {when}\n\n'
            "Halaman aktiviti: {link}",
        ),
    },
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
    "t2_standard": {
        "en": (
            "Starting soon: {title}",
            '"{title}" starts within 2 hours.\n\nWhen: {when}\n\nActivity page: {link}',
        ),
        "zh-CN": (
            "即将开始：{title}",
            "“{title}”将在 2 小时内开始。\n\n时间：{when}\n\n活动页面：{link}",
        ),
        "ms": (
            "Bermula tidak lama lagi: {title}",
            '"{title}" bermula dalam masa 2 jam.\n\nMasa: {when}\n\nHalaman aktiviti: {link}',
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

# Added to the emails the setting can switch off, so the person knows where to do it.
_OPTIONAL_FOOTER = {
    "en": "You can turn these emails off in Settings. Offers, cancellations, schedule changes "
    "and standard reminders for activities you joined are always sent.",
    "zh-CN": "你可以在设置中关闭这类邮件。你所参加活动的空位邀请、取消、时间或地点变更和标准提醒"
    "始终会发送。",
    "ms": "Anda boleh mematikan e-mel ini dalam Tetapan. Tawaran, pembatalan, perubahan jadual "
    "dan peringatan standard untuk aktiviti yang anda sertai sentiasa dihantar.",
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
