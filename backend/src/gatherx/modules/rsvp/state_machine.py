from datetime import datetime, timedelta
from enum import StrEnum

from gatherx.modules.rsvp.exceptions import (
    ActivityFull,
    InvalidRsvpTransition,
    OfferExpired,
    WaitlistFull,
)


class RsvpStatus(StrEnum):
    WAITLISTED = "waitlisted"
    OFFERED = "offered"
    CONFIRMED = "confirmed"
    CANCELLED = "cancelled"
    EXPIRED = "expired"
    WITHDRAWN = "withdrawn"


class RsvpEvent(StrEnum):
    OFFER = "offer"
    ACCEPT = "accept"
    EXPIRE = "expire"
    CANCEL = "cancel"
    WITHDRAW = "withdraw"


OCCUPIED = frozenset({RsvpStatus.CONFIRMED, RsvpStatus.OFFERED})
ACTIVE = OCCUPIED | {RsvpStatus.WAITLISTED}
# A place that ended can be asked for again, on the same row and with no priority. The one
# exception, a removal by the host, is a reason and not a status: the service checks it.
ENDED = frozenset({RsvpStatus.CANCELLED, RsvpStatus.EXPIRED, RsvpStatus.WITHDRAWN})
_TRANSITIONS = {
    (RsvpStatus.WAITLISTED, RsvpEvent.OFFER): RsvpStatus.OFFERED,
    (RsvpStatus.OFFERED, RsvpEvent.ACCEPT): RsvpStatus.CONFIRMED,
    (RsvpStatus.OFFERED, RsvpEvent.EXPIRE): RsvpStatus.EXPIRED,
    **{(status, RsvpEvent.CANCEL): RsvpStatus.CANCELLED for status in ACTIVE},
    **{(status, RsvpEvent.WITHDRAW): RsvpStatus.WITHDRAWN for status in ACTIVE},
}


def join_status(
    current: RsvpStatus | None, *, seats_remaining: int, waiting: int, waitlist_capacity: int
) -> RsvpStatus:
    if current is not None and current not in ENDED:
        raise InvalidRsvpTransition
    if seats_remaining > 0:
        return RsvpStatus.CONFIRMED
    if waitlist_capacity == 0:
        raise ActivityFull
    if waiting >= waitlist_capacity:
        raise WaitlistFull
    return RsvpStatus.WAITLISTED


def offer_deadline(now: datetime, starts_at: datetime) -> datetime | None:
    deadline = min(now + timedelta(hours=2), starts_at - timedelta(minutes=15))
    return deadline if deadline > now else None


def transition(
    current: RsvpStatus, event: RsvpEvent, now: datetime, *, deadline: datetime | None = None
) -> RsvpStatus:
    if event == RsvpEvent.ACCEPT and current == RsvpStatus.EXPIRED:
        raise OfferExpired
    target = _TRANSITIONS.get((current, event))
    if target is None:
        raise InvalidRsvpTransition
    if event in {RsvpEvent.OFFER, RsvpEvent.ACCEPT, RsvpEvent.EXPIRE} and deadline is None:
        raise InvalidRsvpTransition
    if deadline is not None:
        if event == RsvpEvent.ACCEPT and now >= deadline:
            raise OfferExpired
        if (event == RsvpEvent.OFFER and now >= deadline) or (
            event == RsvpEvent.EXPIRE and now < deadline
        ):
            raise InvalidRsvpTransition
    return target
