"""Award the badges earned before badges existed (T-W6.06).

Run it from `backend/`: `uv run python scripts/backfill_badges.py`.

Not a migration. It applies the live rule (INV-26, one function in `checkin`) to every finished
host verification on record, oldest first, in one transaction: the ledger is reconciled and every
threshold reached is inserted with `awarded_at` set to the original verification time. No
`badge.awarded` event is queued, so nobody gets a notice for an old badge.

Safe to run again: a second run, or a live `attendance.verified` for an activity it already did,
inserts nothing.
"""

import argparse
import sys
from collections.abc import Sequence

from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.modules.badges import service as badges
from gatherx.modules.checkin import service as checkin


def backfill(session: Session, *, request_id: str = "backfill-badges") -> tuple[int, int]:
    """Apply every finished verification in the caller's transaction; (activities, badges)."""
    events = checkin.verified_events(session)
    awarded = sum(
        badges.apply_verified(session, event, notify=False, request_id=request_id)
        for event in events
    )
    return len(events), awarded


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.parse_args(argv)
    with Session(get_engine()) as session, session.begin():
        activities, awarded = backfill(session)
    print(f"Applied {activities} verified activities; awarded {awarded} new badges.")


if __name__ == "__main__":
    main(sys.argv[1:])
