# Phase 4 ExecPlan — RSVP and waitlist

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

**Status:** T-4.01 through T-4.06 implemented and under owner review on
2026-12-08. See the [T-4.02 evidence](t-4.02.md) and local checks below.

## Goal and context

Participants can join, waitlist, accept an offer and cancel. Organisers can
see their own roster. Every mutation preserves seat capacity, prevents
overlaps and records history. An activity cancellation or reschedule keeps
its RSVPs consistent. Activity fees are informational under the existing
product scope.

Use the frozen design [data model](../architecture/system_design.md#6-data-model),
[RSVP rules](../architecture/system_design.md#72-rsvp-and-waitlist),
[invariants](../architecture/system_design.md#8-invariants) and
[API conventions](../architecture/system_design.md#9-api-contract). The activity service
already locks the activity row for versioned writes, and the current schema
uses UTC half-open ranges. PostGIS and `btree_gist` are part of DB setup.

## Milestones and validation

| Task | Scope and files | Acceptance and planned validation |
|---|---|---|
| T-4.01 | New `database/migrations/versions/0005_rsvps.py`, `backend/src/gatherx/modules/rsvp/models.py` and `tests/backend/integration/test_rsvp_model.py`. Model `rsvps` and `rsvp_status_history` with unique activity/user, partial PostgreSQL EXCLUDE on user/time for confirmed and offered, foreign keys, finite half-open ranges and a `pending` attendance cache default. | Upgrade an empty PostgreSQL database with the dev extensions and upgrade a database at `0004_activities`. Run `pytest -c backend/pyproject.toml tests/backend/integration/test_rsvp_model.py` with `GATHERX_RUN_INTEGRATION=1`. Prove the DB rejects duplicate and overlapping occupied records, accepts adjacent ranges, and permits overlapping non-occupying waitlist records. |
| T-4.02 | `modules/rsvp/{state_machine,service,repository,schemas,router,exceptions}.py`, API wiring in `main.py` and new RSVP transition tests. Introduce transaction-owned persistence for replay keys, history and side effects following the accepted sequencing decision. | Unit test each allowed and rejected transition with a controlled clock. On PostgreSQL verify bearer and browser authorization, idempotent create/accept, key reuse with a different request, offer deadlines, status history and rolled-back side effects. Regenerate and check the OpenAPI and TypeScript contract after endpoint approval. |
| T-4.03 | `tests/backend/concurrency/test_rsvp.py` and real PostgreSQL fixtures. Each worker uses a separate connection or request. | Run `pytest -c backend/pyproject.toml tests/backend/concurrency/test_rsvp.py` against PostgreSQL. Drive 100 requests for the last seat and assert the final persisted occupied count. Cover duplicate joins, time overlap across activities, cancelled-seat promotion, accept versus expiry, history consistency and idempotency under parallel retry. Name invariant tests `test_inv01_*` through `test_inv05_*`. |
| T-4.04 | Approved outbox/schema work, `backend/src/gatherx/outbox/` and `backend/src/gatherx/worker/`. Build transactional producers and a lease-based dispatcher according to the approved order. | Prove transactional rollback, duplicate delivery handling, lease recovery and retention while Redis is unavailable. Run worker/outbox integration cases with the full backend suite. |
| T-4.05 | `modules/activities/service.py`, RSVP service and composition wiring, offer expiry handler and activity-change tests. Existing organiser ownership and version checks continue to apply. | Verify time, cancellation and capacity changes under the shared activity lock. Cover live offers, overlap withdrawal, stale versions, repeated expiry and concurrent edits. Verify history and scheduled/outbox rows commit together with the activity and RSVP changes. |
| T-4.06 | `frontend/mobile/src/app/activities/`, an RSVP client feature, and the Web organiser roster. Use the generated contract and existing bearer or cookie/CSRF adapters. | Typecheck both frontends, run Mobile tests, build Web and export Android. Check participant join, waitlist, accept and cancel plus organiser-only roster. Record automated API evidence separately from deferred Android device acceptance. |

Run Ruff, strict mypy, both frontend type checks, the existing backend and
Mobile suites and generated-contract comparison at each relevant milestone.
No RSVP coverage is credited until its tests are implemented and executed.

## Decisions for activity changes and delivery

1. **Capacity with active offers.** The owner approved rejecting a decrease below `confirmed + offered`
   and preserve reserved offers. With eight confirmed and two offered spots,
   a reduction from ten to nine would be rejected. The existing design defines
   `CAPACITY_BELOW_CONFIRMED` for fewer than eight. Use `CAPACITY_BELOW_OCCUPIED`
   when existing offers account for the difference. Reject a waitlist limit below
   the queued count with `WAITLIST_FULL`.
2. **Activity changes and module ownership.** Join, accept, cancel, promotion,
   expiry and organiser changes must serialize on the same activity row. Keep
   `rsvp → activities` as the direct feature dependency. Wire an
   application-level coordinator through the composition root for mutations that
   need both services in one transaction. Preserve ownership checks, stale-version
   handling and atomic history.
3. **Time changes and deadlines.** Apply the frozen rule to withdraw bookings
   that would overlap after rescheduling. The owner approved capping each
   surviving offer at the new cutoff without extending its original deadline,
   with the resulting expiry and promotion handled under the same activity lock.
4. **Delivery and reads.** The owner approved `celery[redis]` and the approved
   participant and organiser read routes. A Redis outlet publishes versioned
   events after commit. Push notification delivery and WebSocket access remain
   Phase 5 work.

## Accepted decision for T-4.01

The owner chose `pending` as `rsvps.attendance_status` at creation. This is
the cache state before a label exists. `attendance_labels` remains authoritative
when that feature is implemented, and the broader D-02 review stays on its
existing approval path.

## Progress

- [x] Cross-check Phase 4 against the frozen architecture and Guardrails audit.
- [x] Draft milestones, failure cases and validation commands.
- [x] Record the local Phase 4 entry evidence.
- [x] Record the owner's initial attendance cache choice.
- [x] Implement and validate T-4.01.
- [x] Implement and validate T-4.02. The owner approved advancing scheduled-task,
  outbox and replay persistence while leaving dispatch and delivery in scope
  for their planned milestones.
- [x] T-4.03 verified the 100-request last-seat race and four additional
  invariant races against PostgreSQL.
- [x] Implement and validate T-4.04 lease processing and Celery wiring.
- [x] Implement and validate T-4.05 expiry, capacity and rescheduling.
- [x] Implement and build T-4.06 participant and organiser flows.

## T-4.03 verification

`GATHERX_RUN_INTEGRATION=1 pytest -c backend/pyproject.toml tests/backend/concurrency/test_rsvp.py`
passed five cases against PostgreSQL. The 100 concurrent API requests
produced one confirmation and 99 `ACTIVITY_FULL` responses. Additional races
covered duplicate join replay, overlapping activities, cancellation history
and accepting an expired offer during expiry processing.

## T-4.04 through T-4.06 verification

- Backend pytest with `GATHERX_RUN_INTEGRATION=1` passed 90 tests. Worker
  coverage verifies bounded retry, broker outage retention, expired-lease
  reclaim, stale lease rejection and duplicate publish suppression. The
  scheduled consumer processed a due offer and a rerun found no duplicate.
- The existing `uv` environment installed and locked Celery 5.7.0. The app
  registers the `default`, `notifications` and `compute` queues and two
  one-minute Beat entries. A temporary Celery solo worker executed a task via
  the real loopback Redis broker. The temporary queue namespace was cleared.
- The API checks confirm capacity increases promote the waitlist, capacity
  reductions preserve outstanding offers, conflicting reschedules withdraw
  the reservation with `time_changed`, and a shortened offer replaces its
  expiry job. The roster and own-booking reads enforce owner access and use
  cursor paging.
- Edge loaded the organiser workspace and showed confirmed and waitlisted
  synthetic participants from the running local API. The isolated browser
  profile and test records were removed after the smoke check.
- Web production build and Android Hermes export passed. The latter is
  retained under the ignored `C:\Users\User\Documents\GitHub\cp2_project-1\frontend\mobile\dist\phase4-rsvp-android`
  directory. Android device use and current-branch remote CI are pending.
- The empty PostgreSQL migration through `0006_rsvp_transactions` passed
  again with the current source. Both client type checks and the generated
  contract comparison passed. Ruff, strict mypy and the 12 Mobile Node tests
  also passed.

## Entry verification on 2026-12-08

- Backend pytest passed 37 tests with loopback PostgreSQL and Redis. Ruff,
  strict mypy and both frontend type checks passed.
- `pnpm --filter mobile test` passed 12 tests, including MYR, JPY, KWD and
  free activity display. OpenAPI and the generated TypeScript contract matched.
- A new isolated local database was provisioned with the two project
  extensions and migrated from empty to `0004_activities`. It was removed
  after verification.
- The Web production build passed in memory. Expo exported the Android Hermes
  bundle offline using `--max-workers 1`. The ignored output is retained at
  `C:\Users\User\Documents\GitHub\cp2_project-1\frontend\mobile\dist\rsvp-preflight-android`.
- Current-branch CI and Android device flows still need separate evidence.

## T-4.01 verification on 2026-12-08

- The Alembic chain with PostGIS and `btree_gist` upgraded an empty test
  database to `0005_rsvps`. A separate `0004_activities` test database kept its
  existing user record after upgrade. Both isolated databases were removed.
- The full pytest run with `GATHERX_RUN_INTEGRATION=1` passed 53 tests,
  including 16 new RSVP constraint and default cases. The tests cover both
  occupied statuses, duplicate rows, adjacent ranges, waiting rows, promotion
  to an overlapping offer, foreign keys and invalid state data.
- The regular local GatherX database advanced to `0005_rsvps` and the
  existing API readiness check reported both DB and Redis ready.
- Ruff, strict mypy, both frontend type checks and read-only OpenAPI/client
  comparison passed. All 12 Mobile tests passed using
  `node --test --test-isolation=none tests/mobile/*.test.mjs` on Windows.
  Make is unavailable locally, so the underlying commands were used.
