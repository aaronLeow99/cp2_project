# ADR 0026: One user type, 12 broad categories, activity and RSVP levels, no badges

- Status: Accepted 2026-12-22 (owner, D-30). Supersedes in part ADR 0010 and ADR 0011. Superseded in
  part by ADR 0030 (2026-12-25): decision 6 on match results and online ratings, and INV-09 in
  decision 9. Superseded in part by D-45 (owner, 2026-12-26): T-W8.05 experiment freeze and
  pseudonymised research exports in decision 2, and the online pilot control arm in INV-13
  (decision 9), will not be built; operational server CLI commands (deactivate account, take down
  activity, attendance audit) stay.
- Changes: `system_design.md` 3.20 -> 3.21 (applied in place), `PLAN.md`, `web-roadmap.md`,
  `web_architecture.md`, `docs/plans/a1.md`, `docs/design/ui-spec.md` 2.0, `README.md`.

## Context

The design still carries account roles (participant, organiser, researcher, admin), a role-gated
`/admin` web area with SQLAdmin, twelve narrow seeded categories with three pilot ones, a
self-rated skill per interest, a skill range on activities, attendance badges, and an online
OpenSkill rating loop for RQ3. In practice there is one kind of user: the host is only the creator
of one activity (D-12), the research work is done by the owner on the server, and the planned tester
round is short. The roles, the admin UI and the badges add code and screens that nobody needs, the
narrow categories do not cover what people organise, and per-interest skill does not describe a
given activity.

## Decision

1. **One user type.** Account roles, the `user_roles` table and `Profile.roles` are removed. Every
   signed-in user with a verified email can create and join activities. "Host" is a relation to one
   activity: its creator. Permissions are checked per object and named Anonymous, Signed-in user,
   Member and Host, never as account types. The field names `organiser_id`, `organiser_name`,
   `organiser_hidden`, `is_organiser`, `sender_is_organiser` and the attendance label source value
   `organiser` are kept as they are; they mean the host.
2. **No admin UI; a server CLI instead.** The `/admin` web area and SQLAdmin (never installed) are
   removed from the design. T-W8.05 becomes a command-line tool that the owner runs on the server.
   It does exactly five things: deactivate an account, take down an activity, audit attendance,
   freeze an experiment configuration, and write a pseudonymised export. Every run is logged.
   There is no reporting or blocking of users: both are removed from the design (no such tables
   exist).
3. **Twelve broad categories.** They replace the current seeded categories, with no subtypes:
   Sports, Tabletop Games, Video Games, Outdoor & Adventure, Fitness & Wellness, Music &
   Performance, Arts & Crafts, Food & Drink, Learning & Workshops, Social & Meetups, Volunteering,
   Culture & Trips. Each category carries an API flag saying whether it asks for a level
   (`ui-spec.md` section 7.3). The pilot categories are Sports and Tabletop Games. The mapping of
   the old categories and their activities, interests and pins is planned in PR 5.
4. **Levels.** The host chooses the activity level: All levels, Beginner, Intermediate or Advanced.
   It replaces `skill_min` and `skill_max`. A participant gives their own level when joining or
   entering the waitlist, stored on that RSVP, only when the category asks for a level. The choice
   is pre-filled with their last level in that category, can be changed, and a mismatch with the
   activity level shows a note but never blocks joining. Only the participant and the host see it.
   `user_interests.self_skill` is removed; onboarding asks no level.
5. **No badges.** The `badges` module, its tables (`badge_attendance`, `user_badges`), the
   `badge.awarded` event and its notification, `GET /users/{username}/badges`, the profile badge
   section and the badge catalogue version are removed. Host verification of attendance and the
   verification reminders stay (ADR 0011 decision 3). Gear checklists and polls stay.
6. **RQ3 online uses RSVP levels.** T-W8.04 forms teams with snake-start local search (D-22) from
   the RSVP levels of the confirmed members and their past teammate records. There are no match
   results and no online ratings; OpenSkill stays in offline research only (`system_design.md`
   section 13.4). Teams exist only where the host turns on teams: the switch is shown when the
   category asks for a level and the activity allows at least 4 players, and the host can change it
   in the edit page until the start. The host generates, adjusts and confirms; members see teams
   only after confirmation.
7. **One-time exception to additive API changes.** Breaking API changes are allowed only in PR 3 to
   PR 6 of this batch (roles, badges, categories, levels). From T-W8.04 on, API changes are
   additive again. The breaking changes are:
   - Removed: `GET /users/{username}/badges`; the schemas `EarnedBadge`, `ProfileBadges`,
     `NotificationBadge`, the field `NotificationItem.badge`; `Profile.roles` and the `Role` enum.
   - Changed: `Interest.self_skill` removed, so `PUT /users/me/interests` takes categories only;
     `skill_min` and `skill_max` on activity create, patch and view replaced by `level`; all
     category ids and codes replaced; joining or entering the waitlist takes a `level`, required
     when the category asks for one.
   - Added: the "asks for a level" flag on categories.
   Each of those PRs updates the web and the Android code on `main` in the same PR, so the
   mobile checks keep passing.
8. **Data.** Removing roles, badges, `self_skill`, the skill range and the old categories deletes
   or rewrites data. Each PR backs up the database, rehearses the migration on a copy, and upgrades
   from an empty database and from the previous revision. Merged migrations are not
   edited; new migrations do the change.
9. **Invariants.** INV-09 (skill updates applied once) is retired, with its number kept. INV-13 now
   reads: no UI or API shows an individual's attendance probability or risk; the host sees only an
   activity-level shortfall warning, in words and never as a percentage, and not when so few people
   have joined that it would point to one person (the T-W8.02 plan proposes the threshold); in a
   pilot control arm no risk information is shown. INV-26 loses its badge sentences. INV-29 is
   new: an RSVP level is seen only by its participant and the activity's host (decision 4).

## Implementation

Everything below is built.

| Change | PR |
|---|---|
| Roles, `user_roles`, `Profile.roles`; web zustand removed | PR 3 |
| Badges removed | PR 4 |
| Twelve categories, pilot categories, profile statistics (always shown, twelve radar axes) | PR 5 |
| Activity and RSVP levels; onboarding without levels | PR 6 |
| Server CLI | T-W8.05 ([plan](../plans/t-w8.05.md)) |
| Teams from RSVP levels | T-W8.04 |

## Alternatives rejected

- Keep the roles but never grant them: dead code, and the labels still suggest account types.
- Category subtypes (for example badminton under Sports): more choices than the tester round needs;
  the activity title already says what is played.
- Keep self-rated skill per interest: it goes stale and says nothing about one activity.
- Keep the badges: a co-intervention for RQ2 and extra scope for no research benefit.
- OpenSkill online: it needs match results that hosts would have to enter, and a short tester round
  has too few games to move ratings.
- A web admin area: the owner is the only operator and already has the server.

### 2026-12-24 amendment to decision 3

Activities may carry up to five distinct codes from a curated tag catalogue. Each tag applies to
one or more of the existing categories. Tags are optional search labels and never create new
categories or a hierarchy. They carry no skill level and do not collect sensitive traits.

### 2026-12-28 amendment to decision 2 (owner)

The server commands are: deactivate an account, **restore a deactivated account**, take down an
activity, and look at the attendance records. (The other two of decision 2 will not be built, D-45.)

- A command that changes something shows its impact first and needs a typed confirmation. Every run is
  written to `audit_logs`.
- Deactivating refuses the account at once (INV-30), takes down the activities it hosts that have not
  started, and gives up its places in activities that have not started, as a deletion does (ADR 0028).
  Started and ended activities, bookings and attendance stay.
- Taking down before the end cancels the activity. The members, and a host with an active account, are
  told in the app and on the website, and the members by push. **No email is sent**, also when the
  activity goes with its host's account. This is an exception to INV-24's three channels (ADR 0022
  addendum); a host's own cancellation is still emailed. (Superseded by the ADR 0022 addendum of
  2026-12-30: a host's own cancellation is no longer emailed either.)
- Taking down after the end deletes the photo and keeps the bookings and the attendance. Only the host
  and the confirmed members can still open the activity.
- Restoring gives back the login. Activities, places and photos do not come back.

## Consequences

- Research: RQ1 runs on the twelve categories and RQ3 on three levels (plus All levels). Each gets a
  supplementary offline experiment, planned with the PR 5 and PR 6 plans, before T-W8.01 and
  T-W8.04. Published configs, data and results are not changed; new runs get new version names.
- The Android app on `main` (A1.01, A1.02) is fixed in each of PR 3 to PR 6; the unmerged A1.03
  branch is reconciled when it resumes.
- Translations of the removed features are deleted in all three languages; new text goes into the
  review list.
- ADR 0010 (decision 1's role-gated `/admin` and SQLAdmin, decision 11's online `skill` module, the
  D-12 note on `user_roles`) and ADR 0011 (decisions 1 and 2, and the badge parts of 6 to 8) are
  superseded in part.
