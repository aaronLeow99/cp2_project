# ADR 0010: Web-first client, share links, map-free locations

- Status: Accepted 2026-12-10. D-08, D-09, D-10 awaited supervisor confirmation; D-09 was confirmed on 2026-12-21, and D-08 and D-10 are now for the project lead to decide (owner, 2026-12-24, D-41). Superseded in part by ADR 0026 (the role-gated `/admin` and SQLAdmin in decision 1, the online `skill` module in decision 11, the `user_roles` note on D-12), and by D-45 (owner, 2026-12-26: QR/GPS check-in in decision 6 and online experiment arms in decision 7 will not be built).
- Changes: `system_design.md` 2.1 -> 3.0 (applied in place).

## Context

Backend Phases 2 to 5 and a web organiser console exist. The Android app has discovery, RSVP and
push code but device checks are deferred. The full participant experience is faster to finish and
demo on the web. New needs: share links for activities and profiles, no map or paid map API,
user-chosen reminders by email.

## Decision

1. The web app becomes the full client (participants, hosts, role-gated `/admin`), built by
   refactoring the existing console. SQLAdmin moves to `/sqladmin/`.
2. Android is frozen (no edits). After the web track it is rebuilt from the finished web on the
   same API. Web-track API changes are additive; `/ws/activities/{id}` and bearer auth stay. (D-07)
3. Architecture unchanged. INV-01 to INV-18 stand; INV-19 to INV-25 added.
4. Share links `/a/{public_slug}`, `/u/{username}` with an Open Graph renderer; previews hide
   address, payment note, participants and chat (INV-20). Invite-only uses hashed revocable tokens. (D-08)
5. Locations: seeded `regions` + venue address; no map UI; Maps search link for members; RQ1
   distance from venue point else area centroid.
6. Web check-in: host shows rotating QR, participants scan with the phone camera, host verifies
   the rest. GPS returns with Android.
7. User reminders (30, 60, 180 min) add to the standard reminders, identical in both arms, logged
   separately; critical notifications never suppressed (INV-24).
8. Show-up rate visible only to the user (avoids a reputation effect on RQ2). (D-09)
9. Fees are information only. (D-10)
10. Chat access derived from RSVP state, no membership table (INV-19). Leave chat = cancel RSVP.
11. Correction: `skill` no longer imports `grouping`; it consumes `formation.result_finalised` events (§5.3).

## Alternatives rejected

Parallel web and Android (doubles work); embedded maps (keys, cost); chat membership table
(drifts from RSVPs); web push (email and in-app suffice for the pilot).

## Consequences

One client to finish before the pilot; free reach through share links. Push, camera and GPS are
delayed; distance precision falls to area level for venues without a point. Larger public surface,
covered by INV-19 to INV-25 and the W7 audit.

- T-W0.05: `activities.schedule_version` is bumped when `time_range` or venue changes (§6.2,
  as §7.2); reminder tasks store the RSVP version in `scheduled_tasks.rsvp_version` (§6.4).
- T-W0.05: the attendance finalisation key is `activity_id:label_finalise:v{schedule_version}`
  (§10.2); `label_version` stays the per-label counter in `attendance_labels`.
- D-12: there is no organiser account role and no organiser UI. Every signed-in user can create
  and join activities; the host is per activity (the creator, `organiser_id`). The `organiser`
  value stays in `user_roles` only for old rows, never granted or checked (§1, §6.1, §7, §15.2);
  the backend role checks are replaced by creator checks in T-W3.01.
