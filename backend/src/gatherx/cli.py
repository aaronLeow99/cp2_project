"""The owner's server commands (ADR 0026 decision 2, T-W8.05): `python -m gatherx.cli --help`.

They run inside the api container; `infra/deploy/runbook.md` section 12 has the exact lines. A
command that changes something first shows what it would do and goes on only when the username or
the activity code is typed again. Every run is written to `audit_logs`.
"""

import argparse
import re
import sys
from collections.abc import Callable, Sequence
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy.orm import Session

from gatherx.core.database import get_engine
from gatherx.main import app
from gatherx.modules.activities.service import ActivityRsvpHooks
from gatherx.modules.operations import service as operations
from gatherx.modules.operations.service import (
    ActivityImpact,
    AttendanceAudit,
    CommandRefused,
    DeactivationImpact,
    ImpactChanged,
    TakedownImpact,
)
from gatherx.modules.users.service import OperatorAccount

DONE, REFUSED = 0, 1
TOLD = "The members are told in the app and on the website only. No email is sent."
NOT_RESTORED = "Restoring an account later does not bring back activities or places."
_MYT = timezone(timedelta(hours=8))
# People choose names, titles and reasons. No control character of theirs may reach the terminal.
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]+")


def _plain(value: str) -> str:
    return _CONTROL.sub(" ", value).strip()


def _time(value: datetime) -> str:
    return f"{value.astimezone(_MYT):%Y-%m-%d %H:%M}"


def _account_line(account: OperatorAccount) -> str:
    name = f"@{account.username}" if account.username else "no username yet"
    return f"{_plain(account.display_name)} ({name}, {account.email}), now {account.status}"


def _activity_line(row: ActivityImpact) -> str:
    activity = row.activity
    return (
        f'  {activity.public_slug}  {_time(activity.starts_at)}  "{_plain(activity.title)}":'
        f" {row.seated} with a place, {row.waiting} waiting"
    )


def _show_deactivation(impact: DeactivationImpact) -> None:
    print(f"DEACTIVATE ACCOUNT  {_account_line(impact.account)}")
    print("It is refused everywhere at once and every device is signed out.")
    if impact.taken_down:
        people = sum(row.seated + row.waiting for row in impact.taken_down)
        print(
            f"Taken down with it: {len(impact.taken_down)} hosted, not started,"
            f" {people} bookings end."
        )
        print(TOLD)
    else:
        print("It hosts nothing that has not started.")
    for row in impact.taken_down:
        print(_activity_line(row))
    if impact.running:
        print(f"Left as they are, already started: {len(impact.running)}. Nobody can manage them.")
        for row in impact.running:
            print(_activity_line(row))
    print(f"Places given up in activities of others that have not started: {len(impact.places)}")
    print(NOT_RESTORED)


def _show_takedown(impact: TakedownImpact) -> None:
    activity = impact.impact.activity
    print(f"TAKE DOWN ACTIVITY  hosted by {_plain(impact.host)}")
    print(_activity_line(impact.impact))
    photo = "will be deleted" if activity.has_cover else "none"
    print(f"Ends {_time(activity.ends_at)}. Photo: {photo}.")
    if impact.ended:
        print("It has ended. The activity and its attendance stay, and nobody is told.")
        print("Only the host and the confirmed members can still open it.")
    else:
        print(f"It is cancelled. {TOLD}")
        print("The host is told in the same way if the account is active.")
    print("This cannot be undone. " + NOT_RESTORED)


def _show_restoration(account: OperatorAccount) -> None:
    print(f"RESTORE ACCOUNT  {_account_line(account)}")
    print("The person can sign in again with the same password.")
    print("Restoring an account does not bring back activities or places.")


def _show_attendance(found: AttendanceAudit) -> None:
    activity = found.activity
    print(f'ATTENDANCE  {activity.public_slug}  "{_plain(activity.title)}", {activity.status}')
    print(f"{_time(activity.starts_at)} to {_time(activity.ends_at)}. {len(found.people)} people.")
    for person, records in found.people:
        print(f"  {_plain(person)}: {records[-1].label if records else 'pending'}")
        for record in records:
            by = f" by {_plain(found.verifiers[record.verified_by])}" if record.verified_by else ""
            why = (
                f', reason "{_plain(record.correction_reason)}"' if record.correction_reason else ""
            )
            print(
                f"    {record.version}. {_time(record.at)} {record.label}, {record.source}{by}{why}"
            )


def _confirmed(expected: str) -> bool:
    try:
        typed = input(f"Type {expected} to go on, or press Enter to stop: ")
    except EOFError:
        typed = ""
    return typed.strip() == expected


def _ask_and_do[T](
    read: Callable[[], T],
    show: Callable[[T], None],
    token: Callable[[T], str],
    do: Callable[[T], None],
) -> int:
    while True:
        impact = read()
        show(impact)
        if not _confirmed(token(impact)):
            print("Stopped. Nothing was changed.")
            return REFUSED
        try:
            do(impact)
        except ImpactChanged:
            print("\nSomething changed in the meantime, so nothing was done. This is it now:\n")
            continue
        print("Done.")
        return DONE


def _account_token(account: OperatorAccount) -> str:
    return account.username or account.email


def _run(session: Session, command: str, target: str, request_id: str) -> int:
    hooks: ActivityRsvpHooks = app.state.activity_rsvp_hooks
    if command == "deactivate-account":
        return _ask_and_do(
            lambda: operations.preview_deactivation(session, target),
            _show_deactivation,
            lambda impact: _account_token(impact.account),
            lambda impact: operations.deactivate(session, impact, hooks, request_id),
        )
    if command == "restore-account":
        return _ask_and_do(
            lambda: operations.preview_restoration(session, target),
            _show_restoration,
            _account_token,
            lambda account: operations.restore(session, account, request_id),
        )
    if command == "take-down-activity":
        return _ask_and_do(
            lambda: operations.preview_takedown(session, target),
            _show_takedown,
            lambda impact: impact.impact.activity.public_slug,
            lambda impact: operations.take_down(session, impact, hooks, request_id),
        )
    _show_attendance(operations.audit_attendance(session, target, request_id))
    return DONE


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m gatherx.cli", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name, target, help_text in (
        ("deactivate-account", "account", "refuse an account everywhere (username or email)"),
        ("restore-account", "account", "let a deactivated account sign in again"),
        ("take-down-activity", "activity", "take an activity down (the code in its link)"),
        ("attendance", "activity", "show the attendance records of an activity"),
    ):
        command = commands.add_parser(name, help=help_text)
        command.add_argument("target", metavar=target)
    return parser


def main(arguments: Sequence[str] | None = None) -> int:
    options = _parser().parse_args(arguments)
    request_id = f"cli-{uuid4().hex}"
    try:
        with Session(get_engine()) as session:
            return _run(session, options.command, options.target, request_id)
    except CommandRefused as refusal:
        print(refusal)
        return REFUSED
    except Exception:
        # Each step is a transaction of its own, so what is done stays done.
        print(
            f"It stopped part way ({request_id}). Run the same command again to finish it.",
            file=sys.stderr,
        )
        raise


if __name__ == "__main__":
    sys.exit(main())
