# T-W8.05: server commands

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Status: in review. D-30, D-45; [ADR 0026](../adr/0026-one-user-type-categories-levels.md) decision 2
and its amendment of 2026-12-28. Plan approved by the owner on 2026-12-28. How to run the commands on
the server is in the [runbook](../../infra/deploy/runbook.md), section 12.

## What is built

`python -m gatherx.cli`, with no web page, no new dependency and no HTTP endpoint:

| Command | What it does |
|---|---|
| `deactivate-account <username or email>` | Refuses the account everywhere at once (INV-30), takes down what it hosts and has not started, gives up its places in activities that have not started |
| `restore-account <username or email>` | Lets the person sign in again with the same password |
| `take-down-activity <code>` | Before the end: cancels it. After the end: deletes the photo and closes it to everyone but the host and the confirmed members |
| `attendance <code>` | Shows each person's records: result, when, who confirmed it, corrections and their reasons |

- The first three show what they would do and go on only when the username or the code is typed. The
  impact is read again under the lock; if it changed, nothing is done and the new impact is shown.
- Every run that does something, and every look at attendance, writes `audit_logs` in the same
  transaction: ids, counts and yes or no, never a name, an email or a title (INV-16). `actor_id` is
  empty, because the owner on the server has no account.
- Deactivating is one transaction for the account, then one for each activity (L1). If it stops part
  way, the account is already refused, and the same command finishes the rest.
- `modules/operations` holds the rules and the audit table; `gatherx/cli.py` only asks and prints.
- Migration 0047: `audit_logs` and `activities.taken_down_at`.

## Owner's decisions (2026-12-28)

1. Deactivating a host takes down the activities that have not started, in the same confirmation,
   which lists each one with the number of people. A running one is left alone.
2. A takedown sends **no email**, to nobody, also when the activity goes with its host's account. The
   in-app notice and the push stay as they are, with their texts. A host's own cancellation is still
   emailed. (Settled in the review: a first version sent an email with its own text.)
3. A host with an active account gets the in-app notice too, whether they play or not.
4. An ended activity loses its photo and keeps its bookings and attendance. Nobody but its host and
   its confirmed members can open it.

Both confirmations say that restoring an account does not bring back activities or places, and that
the members are told in the app and on the website only.

## Details settled while building

- An ended activity that is taken down sends no notice: nothing changes for its members.
- Others no longer see it in a member's profile history. The profile statistics do not change, because
  they rest on the attendance, which stays.
- Its host cannot move it to a new time, which would bring it back, or cancel it, which would change
  the attendance.
- A running activity that is taken down records `not_applicable` for everyone, so nobody is absent.
- A deleted account cannot be restored, and a deactivated person cannot delete their account
  themselves: restore it first.

## Two gaps in the INV-29 test (from #81)

- A level under another field name is now found by its type in the response models and by its value in
  the answers. A level turned into a number or put inside a sentence is still not found.
- A write route without a response model is now reported unless it answers 204. No route did this.

## Acceptance

`tests/backend/integration/test_server_commands.py` runs each command through `cli.main`: impact and
confirmation, a change before the answer, a run that stops part way, restoring, who is told and that
no email is made (a host's own cancellation still makes one), the photo (404 also with
`If-None-Match`), ended activities for each kind of viewer, and attendance. `test_inv30.py`
deactivates through the same code as the command. `test_migration_0047.py` upgrades from an empty
database and from 0046, and goes down again.
