# ADR 0011: Attendance badges, gear checklist, group polls

- Status: Accepted 2026-12-10 (owner). Superseded in part by ADR 0026 (badges: decisions 1 and 2, and the badge parts of 6 to 8; gear, polls and verification reminders stay) and by D-45 (owner, 2026-12-26: online pilot experiment arms in decision 7 and T-W8.05 research exports will not be built). The research conditions in Decision 5 are for the project lead
  to decide (owner, 2026-12-24, D-41).
- Changes: `system_design.md` 3.0 -> 3.1 (applied in place), `web_architecture.md`,
  `web-roadmap.md` (T-W3.07, T-W4.05, T-W6.06; T-W3.03, T-W2.03, T-W8.05, T-W8.06 amended).

## Context

The pilot needs reasons to come back and to show up: recognition for attending, a shared list of
what to bring, and a quick way for a group to decide (time, venue, team colours). The owner's
prototype screens (a badge wall, a gear list with claims, a poll card with counts) give the
structure; they are not in the repo.

Constraints:

- RQ2 randomises activities, not users (§14.1). A user-level reward for attending is a
  co-intervention: it must be identical in both arms and must never read the arm.
- Attendance has an evidence chain (§7.3). Only host-verified attendance is trustworthy; an RSVP
  is not attendance, and `unknown` is not a negative (INV-11).
- Chat is plain text (INV-22) and access is derived from RSVP state (INV-19). Polls and the gear
  list must follow the same membership rule.
- Hosts who never verify leave labels `unknown`: no badge, and a missing RQ2 label.

## Decision

1. **Badges count only host-verified attendance.** When a host's verification leaves no
   participant pending, `checkin` emits `attendance.verified` with the activity's full attended
   list (checked-in participants, locked as present, included). A `badges` consumer reconciles
   a ledger (`badge_attendance`, one row per attended RSVP) and awards thresholds: total attended
   1, 5, 10, 25, 50; per category 5 and 20. `user_badges` is unique on (user, badge, category)
   with `NULLS NOT DISTINCT`, so a badge is awarded once whatever the event count. The host's own
   RSVP never counts. Timeout labels (`finalise`) emit nothing. A later correction updates the
   ledger; an awarded badge is never revoked. The catalogue lives in code with a version
   (`badges_v1`).
2. **Badge visibility and notice.** Earned badges show on the profile, following
   `profile_visibility`; progress towards the next badge is shown to the user only (no rate is
   shown, D-09). Each award sends one in-app notification (`notifications`, channel `in_app`,
   available from T-W5.01); no email and no push.
3. **Host verification reminders.** When an activity ends, its host gets an in-app notification
   to verify attendance before the 24 h deadline; if any participant is still pending 4 h before
   the deadline, one more. Two `scheduled_tasks` kinds keyed like `label_finalise`
   (`activity_id:<kind>:v{schedule_version}`); a reminder that finds nobody pending does nothing.
4. **Gear checklist.** One list per activity, edited by its host when creating or editing.
   Items are `personal` (each member ticks their own) or `shared` (one member claims it; a
   database key allows one claimant). Item text is plain text, at most 80 characters, 30 items per
   activity; the kind is fixed once created. Members only (the INV-19 rule). A member who loses
   access releases their claims (outbox consumer of the RSVP change).
5. **Group polls.** Any chat member can start a poll: a chat message of kind `poll` whose body is
   the question (<= 200 chars), with 2 to 6 options (<= 80 chars each) and an optional deadline
   no later than the chat turning read-only. Single choice, one vote per person, changeable until
   the deadline; no early close in v1. Results are counts and the viewer's own vote, never who
   voted for what. A new event `chat.poll_updated` carries aggregate counts only. Poll creation
   counts toward the chat rate limit; at most 5 open polls per activity.
6. **Invariants.** INV-19 covers chat, polls and the gear list. INV-22 is amended: chat bodies,
   poll questions and poll options are plain text on every client; poll structure comes from
   fields, never from parsing text. New INV-26 (badges), INV-27 (one vote per poll and user, none
   after the deadline), INV-28 (one claimant per shared gear item).
7. **Research conditions.** Badges, badge notifications and host verification reminders are on
   for every user from the first pilot day, identical in both arms, and written into the
   protocol's conditions (§14.3). Badge logic never reads `experiment_assignments` or any arm: an
   import-linter contract forbids `badges` to import `experiment`, `prediction`, `recommend` or
   `grouping`. Reminder and intervention texts never mention badges. The badge catalogue is frozen
   for the pilot and recorded in the manifest (`badge_catalog_version`).
8. **Modules.** New `badges` (ledger, awards, catalogue) and `gear` modules; polls belong to
   `chat`. All backend changes are additive; existing endpoints and `/ws/activities/{id}` keep
   working for the Android app.

## Alternatives rejected

- Badges from RSVPs or check-in alone: rewards signing up (seat holding), or rewards evidence the
  host has not confirmed.
- Computing badges at read time: no durable "awarded once" fact, no award moment to notify.
- Randomising badges: a second user-level factor would confound RQ2.
- Revoking badges after corrections: rare, and taking a reward back harms trust more than an
  occasional extra badge harms the data (the ledger stays exact).
- Gear list as pinned chat text: no per-member state, no claim conflict handling.
- Polls in markdown or as a separate feature outside chat: breaks INV-22, or adds a second
  membership surface.
- Multiple-choice polls, early close, voter lists, gear item notes: deferred.

## Consequences

Members get recognition, a shared list and quick decisions; hosts are reminded to verify, which
raises RQ2 label completeness. Badges may lower the baseline no-show rate in both arms, so the
25% control assumption of §14.4 may be optimistic (sensitivity reported). A host who never
verifies still leaves no badges; badge farming needs a cooperating host (accepted for the pilot).

- T-W3.03: host verification UI made explicit (deadline, locked check-ins, mark remaining present,
  corrections with a reason) and the two verification reminders.
- T-W3.07: gear checklist. T-W4.05: group polls. T-W6.06: badges (after T-W5.01 and T-W5.02).
- T-W8.05: research exports include `user_badges` (pseudonymised). T-W8.06: badge catalogue
  frozen with the configs; the dry run checks badges behave the same in both arms.
- T-0.05: the research protocol restates the badge and reminder conditions.

## Addendum (T-W4.05, owner decisions 2026-12-18)

Decision 5 stands: single choice, always anonymous, no early close, 2 to 6 options. Three things
are added.

- **A vote can be withdrawn.** `DELETE /activities/{id}/polls/{message_id}/vote` removes the
  member's vote, with the same limits as voting (not after the deadline, not in a read-only
  chat). Nothing is recorded. A sixth open poll is refused with `POLL_LIMIT_REACHED` (409).
- **A vote counts only while its voter holds a seat.** A member who leaves, is removed by the
  host or whose offer expires loses their vote in every poll that has not ended. A poll that has
  ended (its deadline has passed, the activity is cancelled, or the chat is read-only) keeps the
  result it had.
  - The worker consumes `rsvp.updated` with status `cancelled`, `withdrawn` or `expired` (the
    consumer that already clears gear claims). In one transaction under the activity lock it
    deletes that member's votes made before their current seat began, adds 1 to the revision of
    each poll it changed and queues `chat.poll_updated`. A second delivery finds nothing to delete,
    so it changes nothing.
  - Reading does not wait for the worker. In a poll that has not ended a vote is counted only
    if its voter is the host or holds a live seat now (confirmed, or an offer with
    `offer_expires_at > now`) that began no later than the vote. So an offer that has just
    expired is not counted before the worker has run, and a vote left over from an earlier seat
    is never counted again after a rejoin.
  - A member who rejoins starts with no vote and can vote again. A delayed worker run never
    deletes a vote made after the rejoin.
  - The host's own vote is never dropped: the host does not hold a seat to lose.
  - Known limit: a poll that ends in the seconds between a seat ending and the worker running
    keeps that vote, because an ended poll is no longer changed. Closing the gap would need the
    time the seat ended in the `rsvp.updated` payload.
- **Revision.** Each poll carries a `revision` that goes up by 1 whenever its counts change.
  `chat.poll_updated` carries the revision with the counts, and a client ignores an event older
  than the revision it holds.

Alternatives rejected: keeping a leaver's vote (a person who is no longer coming still decides
the time and the place); dropping votes from ended polls too (the result a group saw at the
deadline would change afterwards); counting votes at read time only, without deleting them (the
vote would return when a member rejoins and could not be told from a new one).
