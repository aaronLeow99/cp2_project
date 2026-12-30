"""Label attribution (T-6.08 protocol). Runs after snapshots are frozen and hashed.

A confirmation is attributed once, to the latest request of the same user that came before it
within the label window and had the activity among its candidates. A confirmation with no such
request is a positive outside the snapshot of the latest request in the window.
"""

from bisect import bisect_left
from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from research.rq1 import model as m
from research.rq1.config import LABEL_WINDOW


@dataclass(frozen=True)
class RequestLabels:
    positives: frozenset[UUID] = frozenset()  # primary: confirmed within the window
    verified: frozenset[UUID] = frozenset()  # supplementary: and verified as attended
    outside: int = 0  # confirmations in the window for activities outside the snapshot


def first_confirmations(observed: m.Observed) -> dict[tuple[UUID, UUID], datetime]:
    """The first member confirmation of each user and activity. The host's seat is excluded."""
    first: dict[tuple[UUID, UUID], datetime] = {}
    for event in observed.events:
        if (
            event.kind == m.CONFIRMED
            and event.value != "host"
            and event.user_id
            and event.activity_id
        ):
            first.setdefault((event.user_id, event.activity_id), event.at)
    return first


def final_outcomes(observed: m.Observed) -> dict[tuple[UUID, UUID], str]:
    """The latest recorded attendance label of each user and activity."""
    outcome: dict[tuple[UUID, UUID], str] = {}
    for event in observed.events:
        if event.kind == m.ATTENDANCE and event.user_id and event.activity_id:
            outcome[(event.user_id, event.activity_id)] = str(event.value)
    return outcome


def attribute(
    observed: m.Observed, candidates: Mapping[UUID, frozenset[UUID]]
) -> dict[UUID, RequestLabels]:
    """Labels by request ID, from the candidate IDs frozen for every request."""
    activities = {a.id: a for a in observed.activities}
    outcomes = final_outcomes(observed)
    by_user: dict[UUID, list[m.Request]] = defaultdict(list)
    for request in observed.requests:
        by_user[request.user_id].append(request)
    times = {user: [r.at for r in requests] for user, requests in by_user.items()}
    positives: dict[UUID, set[UUID]] = defaultdict(set)
    verified: dict[UUID, set[UUID]] = defaultdict(set)
    outside: dict[UUID, int] = defaultdict(int)
    for (user, activity), moment in first_confirmations(observed).items():
        if user not in by_user or moment >= activities[activity].starts_at:
            continue
        low = bisect_left(times[user], moment - LABEL_WINDOW)
        high = bisect_left(times[user], moment)
        window = by_user[user][low:high]
        eligible = [r for r in window if activity in candidates[r.id]]
        if eligible:
            target = eligible[-1].id
            positives[target].add(activity)
            if outcomes.get((user, activity)) == "attended":
                verified[target].add(activity)
        elif window:
            outside[window[-1].id] += 1
    return {
        request.id: RequestLabels(
            frozenset(positives[request.id]), frozenset(verified[request.id]), outside[request.id]
        )
        for request in observed.requests
    }
