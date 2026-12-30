# PR 6: activity and RSVP levels

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Status: in review. Base: main `8e5d888` (#80). Branch: `feat/activity-levels`.
ADR 0026 decision 4; PLAN.md D-30, D-31, D-34. Owner decisions of 2026-12-23 below.

## Goal

The host gives every activity one level: All levels, Beginner, Intermediate or Advanced. A
participant gives their own level when joining or entering the waitlist, only in a category that
asks for a level. A mismatch shows a note and never blocks joining, the waitlist, promotion or
accepting an offer. `skill_min`, `skill_max` and `user_interests.self_skill` are removed.

## Decisions (owner, 2026-12-23)

1. A member's level is seen only by that member and the host (new invariant, `test_inv29_*`).
2. A host's change of the activity level posts one chat system notice: unread, no push, no email.
3. A participant can change their own level after joining, until the start; the host is not told.
4. Accepting an offer asks nothing: the level given on the waitlist stays.
5. The choice is pre-filled with the user's last level in the same category.
6. The Android app cannot join a level-asking activity before U4; it shows one line. The server
   still requires the level.
7. The activity level is never null; the default is All levels (system_design corrected).
8. Behaviour and words only; the gold LevelBadge comes in U1 (ui-spec amended).
9. Old recommendation records stay as they are; new records use features `rq1-candidate-v2`.
10. Research code: the smallest change that keeps it running, research tests run on their own.
    replay-v2 is not in this PR; it is a prerequisite of T-W8.01. Published results unchanged.
11. replay-v2 matches the last level against the activity level, plus an ablation without it.
12. A level sent for a category that asks none: 422.
13. The same idempotency key with a different level: 409.
14. See 1.
15. The host's own playing level is not asked (T-W8.04).

Also: old activities become All levels, old RSVPs keep a null level ("Not set"), nobody's level is
guessed. Three languages, the current look.

## Steps

1. Branch head, one commit each: chat "not sent" (scroll after measuring, jump button), a unique
   W6 activity title per run, the PLAN.md line for "share, edit profile and settings".
2. Backend: migration 0037, models, schemas, services, chat notice, recommendation features v2,
   tests (privacy across every place that returns RSVP data, concurrency with accept, removal and
   the start).
3. Research: the smallest change; research tests on their own.
4. Web: create and edit, card and detail, the join dialog, the mismatch note, "Your level", the
   host's roster; remove the interest levels.
5. Android: onboarding without levels; a line instead of joining a level-asking activity.
6. Docs: system_design (schema, INV-29), ui-spec, web roadmap (T-W8.01), a1.md, PLAN.md.
7. Rehearsal on gatherx_rehearsal (up, down, up) and from an empty database; checks, research
   tests, W3 to W6, the emulator, screenshots.

Migration 0036 and this migration are deployed together, never 0036 alone (D-34).

## Notes from the build

- The level labels live in `common:levels.*`, not `activity:levels.*`: For You, Explore and Search
  do not load the `activity` namespace, and the card shows the level there.
- The App's one line is `activity:bar.levelOnWeb`; it shows instead of Join only where the
  category asks, and only before the start. An offer is still accepted in the App.
- A join retried with a new key after `IDEMPOTENCY_CONFLICT` keeps the chosen level.
- Rehearsal on gatherx_rehearsal from the 0036 backup: row counts in all 39 tables equal at 0036,
  after up, after down and after up again; 58 activities became All levels; 310 RSVPs keep no
  level. Down sets every interest to self-rated level 3 (9 rows; they were 1, 2, 3 and 4) and every
  activity to levels 1 to 5, as the migration says.
