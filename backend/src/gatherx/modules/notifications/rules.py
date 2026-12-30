"""The one table that says how each notification kind is sent (ADR 0022, system_design §6.4).

Consumers, the sender and the settings behaviour read this table; nothing else decides which
channels a kind uses, whether a setting can switch its email or push off, or how long its push
lives. INV-24: a `critical` kind is never suppressed by a setting, so it is never `email_optional`
or `push_optional`.

Few things are emailed (owner, 2026-12-30): the T-24h reminder and the reminders a person set.
Every other kind stays in the app and, where it has one, on the phone. Verification and password
reset are not notifications and are not in this table.

The table never reads an experiment assignment or an arm (INV-26 applies in spirit): a message
that belongs to the RQ2 intervention is a kind of its own, added by T-W8.02, and sent by the
intervention code through the same channels.
"""

from dataclasses import dataclass
from typing import Literal

Channel = Literal["push", "email", "in_app"]
StaleCheck = Literal["reminder", "offer"]
# When a push stops being useful, read from the activity or the offer when it is sent:
# `offer_ends`; `t2_reminder`, when the next standard reminder takes over; `start`; and
# `start_or_hour`, the start of the activity or one hour from now, whichever is later. No kind
# lives longer than Firebase allows, 28 days (`expo_push.MAX_TTL`).
PushUntil = Literal["offer_ends", "t2_reminder", "start", "start_or_hour"]


@dataclass(frozen=True)
class Rule:
    channels: frozenset[Channel]
    # INV-24: offers, cancellation, time or venue change, removal, standard T-24h and T-2h.
    critical: bool
    # `email_notifications = false` stops this kind's email. Never true for a critical kind.
    email_optional: bool
    # Re-checked against live data just before sending, so an outdated message is not sent.
    stale_check: StaleCheck | None = None
    # `push_notifications = false` stops this kind's push. Never true for a critical kind.
    push_optional: bool = False
    push_until: PushUntil | None = None
    # Only the host causes these: a host who plays too gets the in-app notice, but no push about
    # what they just did (owner, 2026-12-27).
    push_to_host: bool = True

    def __post_init__(self) -> None:
        optional = self.email_optional or self.push_optional
        assert not (self.critical and optional), "a critical kind cannot be optional"
        assert ("push" in self.channels) == (self.push_until is not None), "a push needs an end"


def _rule(
    channels: tuple[Channel, ...],
    *,
    critical: bool,
    email_optional: bool = False,
    stale_check: StaleCheck | None = None,
    push_optional: bool = False,
    push_until: PushUntil | None = None,
    push_to_host: bool = True,
) -> Rule:
    return Rule(
        frozenset(channels),
        critical,
        email_optional,
        stale_check,
        push_optional,
        push_until,
        push_to_host,
    )


RULES: dict[str, Rule] = {
    # Booking confirmation: not critical, the person just did it themselves.
    "rsvp_confirmed": _rule(("in_app",), critical=False),
    "rsvp_offer": _rule(
        ("push", "in_app"), critical=True, stale_check="offer", push_until="offer_ends"
    ),
    # The schedule changed (and an offer or seat may have lapsed with it).
    "rsvp_changed": _rule(
        ("push", "in_app"), critical=True, push_until="start_or_hour", push_to_host=False
    ),
    "venue_changed": _rule(
        ("push", "in_app"), critical=True, push_until="start_or_hour", push_to_host=False
    ),
    "rsvp_removed": _rule(("push", "in_app"), critical=True, push_until="start_or_hour"),
    "activity_cancelled": _rule(
        ("push", "in_app"), critical=True, push_until="start_or_hour", push_to_host=False
    ),
    # An offer that lapsed unanswered: the person is told in the app only.
    "rsvp_expired": _rule(("in_app",), critical=False),
    "t24_standard": _rule(
        ("push", "email", "in_app"),
        critical=True,
        stale_check="reminder",
        push_until="t2_reminder",
    ),
    "t2_standard": _rule(
        ("push", "in_app"), critical=True, stale_check="reminder", push_until="start"
    ),
    "user_reminder": _rule(
        ("push", "email", "in_app"),
        critical=False,
        email_optional=True,
        push_optional=True,
        stale_check="reminder",
        push_until="start",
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
