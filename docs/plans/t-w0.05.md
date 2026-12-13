# T-W0.05 Backend alignment

Scope and acceptance: `web-roadmap.md` W0. Input: `t-w0.02.md` §4.3 (key state before this task).

## Goal

Reminder and attendance-finalisation tasks are keyed by the activity's `schedule_version`, as
§10.2 says, without breaking the Android API or the send-time stale check.

## What changed

- Migration `0011_schedule_version`:
  - `activities.schedule_version int NOT NULL DEFAULT 1 CHECK >= 1`.
  - `scheduled_tasks.rsvp_version int NULL`, backfilled from the old reminder keys;
    CHECK `kind NOT IN (t24_standard, t2_standard) OR rsvp_version IS NOT NULL`.
  - Unfinished duplicates (more than one `pending`/`retry_pending`/`processing` task per
    `rsvp_id` + kind, or per `activity_id` for `label_finalise`): the latest `due_at` stays, the
    others become `cancelled` with key suffix `:legacy`.
  - Finished tasks of these kinds get the `:legacy` suffix (history kept, keys freed).
  - Unfinished keys rewritten with `schedule_version` 1. Downgrade restores the old key formats.
  - Run with the worker and Beat stopped.
- `schedule_version` +1 when `time_range` or venue changes (`activities/service.py`
  `update_activity`); title, capacity and other edits leave it alone. A venue-only change now
  calls the RSVP hook: confirmed RSVPs get their reminders moved to the new key, with no RSVP
  version bump and no event.
- Reminder key `{rsvp_id}:{kind}:{schedule_version}`; `rsvp_version` column holds `rsvp.version`.
  Insert conflict rules (`rsvp/repository.py` `schedule_reminders`):

  | Existing status | Result |
  |---|---|
  | `cancelled` | `pending`; `attempts` 0; `last_error`, `locked_until`, `next_attempt_at`, `processed_at` cleared; new `due_at`, `rsvp_version` |
  | `pending`, `retry_pending` | status kept; new `due_at`, `rsvp_version` |
  | `processing`, `succeeded`, `failed` | untouched |

- Reminder cancellation finds tasks by `rsvp_id` + kind + status, not by recomputing keys.
- Worker: `scheduled_tasks.rsvp_version` is the only source of the RSVP version for the
  send-time check. `scheduled_tasks` has no payload column: the claim's `payload` is built from
  the row's columns in the same `UPDATE ... RETURNING` (`outbox/repository.py` `claim_next`),
  so it is a read of the column, not a second copy. The reminder push row then records it in
  `notifications.rsvp_version` (T-5.02), which `send()` checks again before the push.
  Offer expiry still reads its version from its key (unchanged).
- Attendance finalisation key `{activity_id}:label_finalise:v{schedule_version}`; cancellation
  was already by `activity_id` + kind + status. A venue change does not move it (time unchanged).
- Reminder push key gains `:v{rsvp_version}`. A revived task keeps its id, and the push key is
  built from that id, so without the version a push left over from an earlier attempt would
  swallow the revived one. Rule for W5 (T-W5.01): email and in-app notification keys for
  reminders end in `:v{rsvp_version}` too.
- Design: §6.2 (bump on time or venue), §6.4 (`rsvp_version`), §10.2 (`label_finalise` key);
  two lines in ADR 0010 Consequences.

## Validation

- `tests/backend/integration/test_migration_0011.py`: duplicates (including an old key equal to
  the rewritten one), legacy suffixes, `rsvp_version` backfill, CHECK, downgrade, re-upgrade.
- `test_rsvp_transactions.py`:
  - `test_schedule_version_bumps_only_on_time_or_venue_change`
  - `test_reschedule_cancels_old_reminders_and_sends_each_once` (workers run at old and new due
    times; each kind pushed once)
  - `test_rejoin_revives_cancelled_reminder_and_never_resends_sent_one` (T-24h sent, cancel,
    re-join: T-24h not resent; T-2h revived on the same id with the new `rsvp_version`, sent)
  - `test_reminder_key_conflict_rules` (all six statuses)
  - `test_label_finalise_follows_schedule_version` (venue change leaves v1; time change leaves
    exactly one unfinished task, v3)
  - Three existing assertions now expect `schedule_version` keys.
- Shared `scratch` fixture moved to `tests/backend/integration/conftest.py`.

## Checklist

- [x] Migration upgrades from empty DB and round-trips
- [x] Tests green with `GATHERX_RUN_INTEGRATION=1`
- [x] ruff; mypy (only the known `realtime/schemas.py:49` error)
- [x] OpenAPI unchanged; client regenerated with no diff
- [x] Design text and ADR 0010 updated; PLAN.md updated
