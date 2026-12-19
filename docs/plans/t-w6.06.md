# T-W6.06 Attendance badges, backend half

Status: plan approved 2026-12-19 (W6 week plan, owner questions 9 and 10) and the owner's
requirements of 2026-12-20; backend PR in progress. Base: main `132ddfe`.
Why: ADR 0011 decisions 1, 2 and 7, system design §6.12 and §7.3, INV-26, web roadmap T-W6.06.
The web half (BadgeWall, `GET /users/{username}/badges`, the notification text) comes after
T-W6.03.

## What this PR does

1. **Tables** (migration 0032): `badge_attendance` (the ledger, one row per host-verified attended
   RSVP) and `user_badges` (`UNIQUE NULLS NOT DISTINCT (user_id, badge_code, category_id)`), as in
   §6.12. One additive column, `notifications.badge_id`, so a badge notice knows which badge it is
   about (see "Decisions I took inside the plan").
2. **`checkin` emits `attendance.verified`.** In the same transaction as the labels that finish a
   verification, `verify_attendance` (one person, or "mark remaining present") writes the event to
   the outbox. It is written only when no booking is left without a host or check-in label and the
   activity has at least one booking, even if nobody attended (owner Q10). A correction made
   afterwards writes it again. `finalise` (the 24 h timeout) writes nothing. The dispatcher
   publishes only after the commit, as for every outbox event.
3. **`badges` module** (catalogue `badges_v1`: total 1, 5, 10, 25, 50; per category 5 and 20;
   the code, not the database, holds it). The consumer reconciles the activity's ledger rows with
   the event's attended list, counts the user's ledger, inserts every threshold reached with
   `ON CONFLICT DO NOTHING`, and queues one `badge.awarded` per row it really inserted. Badges are
   never revoked; a correction changes only the ledger.
4. **`notifications` turns `badge.awarded` into one in-app notice** (`badge_awarded`: in-app only,
   not critical, no email, no push). The inbox item gets an optional `badge` (code and category).
5. **Backfill script** `backend/scripts/backfill_badges.py`: repeatable, same rule as live, no
   notice, `awarded_at` = the original verification time.
6. **Import contract** that keeps `badges` away from `experiment`, `prediction`, `recommend` and
   `grouping`, directly and indirectly, switched on in the commit that creates the module.

## INV-26: what counts

An RSVP is attended for badges only if its latest label is `attended` and a host or a check-in set
it. Nothing else counts:

| Case | Why it is out |
|---|---|
| The host's own seat | `attendance_bookings` never lists `is_organiser` seats |
| `removed_by_host` | never listed either |
| `unknown` from the 24 h timeout | `finalise` emits nothing, and a timeout label is not verified |
| A cancelled activity | verification needs a published activity; cancelling writes `not_applicable` |
| An RSVP alone, or a check-in nobody confirmed | no event until the host's verification leaves nobody pending |

A host who verified some people and let the rest time out gets no event, so nobody earns a badge
from that activity (ADR 0011 decision 1: "when verification leaves no participant pending").

## Same in both arms

`badges` imports only `users` (and `core`). The `forbidden` contract in `backend/pyproject.toml`
bans `experiment`, `prediction`, `recommend` and `grouping`, direct and indirect, and a unit test
asserts it. A second test scans the badge code for arm and assignment words. The real two-arm run
stays in T-W8.06.

## Events

- `attendance.verified`: `activity_id`, `category_id`, `verified_at`, `revision`, `attended` (a list
  of `rsvp_id` and `user_id`). Key `{activity_id}:attendance.verified:{revision}`, where `revision`
  is the sum of the label versions of the activity's bookings: it grows with every label written,
  so a correction is a new event and a retried request is not.
- The payload carries user ids, so these events are **not** broadcast on the activity channel: they
  are left out of the default drain and have their own (`drain_badges`).
- `badge.awarded`: `user_id`, `badge_id`, `activity_id`, `rsvp_id`; key `badge-awarded:{badge_id}`;
  its own drain too. Only the live path queues it.
- A second delivery of the same event inserts nothing and queues nothing. The consumer ignores
  an older revision when the ledger still holds a newer revision for the activity. The empty
  ledger case is described under the known limit below.

## Backfill rule

An activity qualifies if it is not cancelled, has at least one booking in `attendance_bookings`, and
every such booking has a latest label from the host or a check-in (so none is pending and none is a
timeout). That is the rule the live code uses (one function in `checkin`). The script walks
qualifying activities oldest verification first, applies the same reconcile with notices off, and
sets `awarded_at` to the latest `verified_at` among the activity's labels. Run twice, it changes
nothing the second time; a live event for an activity it already did changes nothing.

## Research (documentation only, no export here)

`user_badges` goes into the T-W8.05 research export, for users who consented, pseudonymised.
Recorded in the roadmap row of T-W8.05. Nothing is exported in this PR.

## Decisions I took inside the plan (please check)

- `notifications.badge_id` and the inbox `badge` field: the notice needs to say which badge. Additive.
- The `revision` guard against a late older event (above).
- The two new outbox kinds have their own drains and Celery tasks, because their payloads must not
  go to the activity socket.
- `badges` sits in the same layer as `activities | auth`, below `notifications`, so the inbox may
  read a badge; `badges` imports nothing above `users`.

## Tests

One per INV-26 case (host seat, `removed_by_host`, timeout `unknown`, cancelled activity, RSVP or
check-in alone); duplicate event awards once; an empty list is accepted; a correction updates the
ledger and revokes nothing; thresholds (1, 5, 10, 25, 50; per category 5 and 20); the event is in
the outbox in the verification's transaction and not published before commit; two arms give the
same badges; the import contract and a deliberate violation; the backfill twice, with a live event
afterwards, with no notice, and with the original `awarded_at`; the migration up and down.

## As built (backend PR)

- **Event.** `checkin.verify_attendance` queues `attendance.verified` after the labels in the same
  transaction: "mark remaining present" only when it wrote at least one label, a single label
  always. `finalise` (timeout) queues nothing. The rule lives in one function,
  `checkin.service._verified_event`, which `verified_events` (the backfill) also calls; the
  backfill also skips cancelled activities.
- **Consumer.** `badges.service.apply_verified` runs in the caller's transaction under a
  per-activity advisory lock, ignores an event older than the ledger's revision, reconciles the
  ledger, inserts thresholds with `ON CONFLICT DO NOTHING` and queues `badge.awarded` only for rows
  it inserted (live path only). `worker.drain_badges` and `worker.drain_badge_notices` run every
  30 s from Celery beat (`gatherx.badges.dispatch`, `gatherx.badges.notices`).
- **Notice.** `notifications.enqueue_badge_awarded` writes one in-app row per badge (key
  `badge-notification:{badge_id}`); `GET /notifications` items have `badge {code, category_id}`,
  null on every other kind. The web text for `badge_awarded` comes in the web half.
- **Backfill.** `backend/scripts/backfill_badges.py` (`backfill(session)` returns
  `(activities, badges awarded)`); run from `backend/` with `uv run python scripts/backfill_badges.py`.
- **Import contract.** `badges-same-in-both-arms` in `backend/pyproject.toml`: source
  `gatherx.modules.badges`, forbidden `gatherx.modules.experiment.**`, `prediction.**`,
  `recommend`, `grouping.**`, `allow_indirect_imports = false`. The packages that do not exist yet
  are named with `.**` because import-linter rejects a bare name that is not a module; a unit test
  requires the bare name as soon as the package appears. A second unit test scans the badge code
  for arm and assignment words.
- **Deliberate violations (both reverted).**
  - Direct: `badges.service` importing `gatherx.modules.recommend.service` made `lint-imports`
    report the contract BROKEN (`gatherx.modules.badges.service -> gatherx.modules.recommend.service`).
  - Indirect: a temporary `gatherx.modules.grouping` package imported by `users`, with `badges`
    importing `users`, made it BROKEN too (5 kept, 2 broken: the layer contract also objected).
  - After reverting: 7 contracts kept, 0 broken.
- **Research.** `user_badges` is already listed in the T-W8.05 export row of the roadmap
  (consenting users only, pseudonymised). Nothing is exported here.
- **Tests.** `tests/backend/integration/test_badges.py` (14): the event queued with the
  verification and left alone by the default drain and the socket; rolled back with it; an empty
  list; a second delivery; a correction (new key, ledger moved, badge kept, late older event
  ignored); one test per INV-26 case (host seat, `removed_by_host`, timeout `unknown`, cancelled
  activity, RSVP or partial verification alone); thresholds 1 to 50 and per category; the same
  attendance gives the same badges; the in-app notice with `badge`; the backfill twice, then the
  live events, with the original `awarded_at` and no notice. Unit: the contract, the word scan, the
  `badge_awarded` rule. Migration 0032 up and down. One existing assertion now lists `badge` among
  the inbox item fields.
- **Known limit (owner accepted, 2026-12-20).** If a correction empties the ledger, a late older
  verification can temporarily restore attendance rows from the earlier verification. The owner
  accepted keeping badges earned from those rows. The earlier verification could already have
  earned them in order, and badges remain permanent after a correction. The next verification
  event reconciles the ledger with the current attendance.
