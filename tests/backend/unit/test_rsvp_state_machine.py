from datetime import UTC, datetime, timedelta

import pytest

from gatherx.modules.rsvp.exceptions import (
    ActivityFull,
    InvalidRsvpTransition,
    OfferExpired,
    WaitlistFull,
)
from gatherx.modules.rsvp.state_machine import (
    ACTIVE,
    RsvpEvent,
    RsvpStatus,
    join_status,
    offer_deadline,
    transition,
)

NOW = datetime(2030, 4, 5, tzinfo=UTC)
MINUTE = timedelta(minutes=1)


@pytest.mark.parametrize("previous", [None, RsvpStatus.CANCELLED])
def test_join_uses_a_seat_then_waitlist(previous: RsvpStatus | None) -> None:
    assert (
        join_status(previous, seats_remaining=1, waiting=0, waitlist_capacity=1)
        == "confirmed"
    )
    assert (
        join_status(previous, seats_remaining=0, waiting=0, waitlist_capacity=1)
        == "waitlisted"
    )
    with pytest.raises(ActivityFull):
        join_status(previous, seats_remaining=0, waiting=0, waitlist_capacity=0)
    with pytest.raises(WaitlistFull):
        join_status(previous, seats_remaining=0, waiting=1, waitlist_capacity=1)


@pytest.mark.parametrize("status", sorted(set(RsvpStatus) - {RsvpStatus.CANCELLED}))
def test_join_rejects_existing_rsvps_other_than_cancelled(status: RsvpStatus) -> None:
    with pytest.raises(InvalidRsvpTransition):
        join_status(status, seats_remaining=1, waiting=0, waitlist_capacity=1)


def test_offer_deadline_uses_two_hours_or_the_activity_cutoff() -> None:
    assert offer_deadline(NOW, NOW + 240 * MINUTE) == NOW + 120 * MINUTE
    assert offer_deadline(NOW, NOW + 60 * MINUTE) == NOW + 45 * MINUTE
    assert offer_deadline(NOW, NOW + 15 * MINUTE) is None


def test_inv05_accepts_only_before_the_offer_deadline() -> None:
    deadline = NOW + MINUTE
    assert (
        transition(RsvpStatus.WAITLISTED, RsvpEvent.OFFER, NOW, deadline=deadline)
        == "offered"
    )
    assert (
        transition(RsvpStatus.OFFERED, RsvpEvent.ACCEPT, NOW, deadline=deadline)
        == "confirmed"
    )
    with pytest.raises(OfferExpired):
        transition(RsvpStatus.OFFERED, RsvpEvent.ACCEPT, deadline, deadline=deadline)
    with pytest.raises(InvalidRsvpTransition):
        transition(RsvpStatus.OFFERED, RsvpEvent.EXPIRE, NOW, deadline=deadline)
    assert (
        transition(RsvpStatus.OFFERED, RsvpEvent.EXPIRE, deadline, deadline=deadline)
        == "expired"
    )
    with pytest.raises(OfferExpired):
        transition(RsvpStatus.EXPIRED, RsvpEvent.ACCEPT, deadline)


@pytest.mark.parametrize("status", sorted(ACTIVE))
def test_active_rsvp_can_be_cancelled_or_withdrawn(status: RsvpStatus) -> None:
    assert transition(status, RsvpEvent.CANCEL, NOW) == "cancelled"
    assert transition(status, RsvpEvent.WITHDRAW, NOW) == "withdrawn"


def test_rejects_a_transition_outside_the_state_machine() -> None:
    with pytest.raises(InvalidRsvpTransition):
        transition(RsvpStatus.WAITLISTED, RsvpEvent.ACCEPT, NOW, deadline=NOW + MINUTE)
    with pytest.raises(InvalidRsvpTransition):
        transition(RsvpStatus.CANCELLED, RsvpEvent.WITHDRAW, NOW)


@pytest.mark.parametrize("deadline", [None, NOW, NOW - MINUTE])
def test_offer_requires_a_future_deadline(deadline: datetime | None) -> None:
    with pytest.raises(InvalidRsvpTransition):
        transition(RsvpStatus.WAITLISTED, RsvpEvent.OFFER, NOW, deadline=deadline)
