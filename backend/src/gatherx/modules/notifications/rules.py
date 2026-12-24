"""The one table that says how each notification kind is sent (ADR 0022, system_design §6.4).

Consumers, the sender and the settings behaviour read this table; nothing else decides which
channels a kind uses or whether the email setting can switch it off. INV-24: a `critical` kind is
never suppressed by a setting, and a critical kind is never `email_optional`.

The table never reads an experiment assignment or an arm (INV-26 applies in spirit): a message
that belongs to the RQ2 intervention is a kind of its own, added by T-W8.02, and sent by the
intervention code through the same channels.
"""

from dataclasses import dataclass
from typing import Literal

Channel = Literal["push", "email", "in_app"]
StaleCheck = Literal["reminder", "offer", "confirmed"]


@dataclass(frozen=True)
class Rule:
    channels: frozenset[Channel]
    # INV-24: offers, cancellation, time or venue change, removal, standard T-24h and T-2h.
    critical: bool
    # `email_notifications = false` stops this kind's email. Never true for a critical kind.
    email_optional: bool
    # Re-checked against live data just before sending, so an outdated message is not sent.
    stale_check: StaleCheck | None = None
    # The email carries the activity as an `.ics` file (no address or coordinates, INV-20).
    attach_ics: bool = False

    def __post_init__(self) -> None:
        assert not (self.critical and self.email_optional), "a critical kind cannot be optional"


def _rule(
    channels: tuple[Channel, ...],
    *,
    critical: bool,
    email_optional: bool = False,
    stale_check: StaleCheck | None = None,
    attach_ics: bool = False,
) -> Rule:
    return Rule(frozenset(channels), critical, email_optional, stale_check, attach_ics)


RULES: dict[str, Rule] = {
    # Booking confirmation: not critical, the person just did it themselves.
    "rsvp_confirmed": _rule(
        ("email", "in_app"),
        critical=False,
        email_optional=True,
        stale_check="confirmed",
        attach_ics=True,
    ),
    "rsvp_offer": _rule(("push", "email", "in_app"), critical=True, stale_check="offer"),
    # The schedule changed (and an offer or seat may have lapsed with it).
    "rsvp_changed": _rule(("push", "email", "in_app"), critical=True, attach_ics=True),
    "venue_changed": _rule(("email", "in_app"), critical=True),
    "rsvp_removed": _rule(("push", "email", "in_app"), critical=True),
    "activity_cancelled": _rule(("push", "email", "in_app"), critical=True),
    # An offer that lapsed unanswered: the person is told in the app, not by email.
    "rsvp_expired": _rule(("in_app",), critical=False),
    "t24_standard": _rule(("push", "email", "in_app"), critical=True, stale_check="reminder"),
    "t2_standard": _rule(("push", "email", "in_app"), critical=True, stale_check="reminder"),
    "user_reminder": _rule(
        ("email", "in_app"), critical=False, email_optional=True, stale_check="reminder"
    ),
    # To the host, while someone's attendance is not confirmed: when the activity ends, and 4 h
    # before the 24 h deadline (ADR 0011).
    "verify_reminder": _rule(("in_app",), critical=False),
    "verify_last_call": _rule(("in_app",), critical=False),
}
REMINDER_KINDS = tuple(kind for kind, rule in RULES.items() if rule.stale_check == "reminder")


def kind_for_update(payload: dict[str, object]) -> str | None:
    """The notification kind an `rsvp.updated` event calls for, or None if it calls for none."""
    status, reason = payload.get("status"), payload.get("reason")
    if reason == "time_changed":
        return "rsvp_changed"
    if reason == "venue_changed":
        return "venue_changed"
    if status == "offered":
        return "rsvp_offer"
    if status == "withdrawn":
        if reason == "removed_by_host":
            return "rsvp_removed"
        return "activity_cancelled" if reason == "withdraw" else "rsvp_changed"
    if status == "confirmed" and reason in ("join", "accept"):
        return "rsvp_confirmed"
    if status == "expired":
        return "rsvp_expired"
    return None
