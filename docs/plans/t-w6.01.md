# T-W6.01 Profile API

Status: plan approved 2026-12-19; PR 1 (backend) in progress. Base: main `bd4fff9`.
Why: system design §6.1 (`users.profile_visibility`), §9.1 (profile endpoints), INV-23 and INV-26
(read here only as "what a profile may show"), web roadmap W6 (order and rules), T-W2.06
(`organiser_name`). The profile page itself is T-W6.03; badges are T-W6.06.

## Owner decisions that shape this task (2026-12-19)

1. New module `profiles`, placed above `chat | checkin | gear | notifications | recommend | share`
   in the `module-layers` contract (D-17 addition). It reads other modules only through their
   `service`, `schemas` and `exceptions`.
2. `members` visibility means: the viewer and the subject both held or hosted a seat in the same
   activity, past or upcoming. A signed-in stranger and an anonymous viewer do not qualify.
3. A profile the viewer may not see answers the same 404 as a name that does not exist.
4. Names are hidden only from people **outside** the activity:
   - Inside an activity (chat `sender_name`, gear claimants, host roster, room list) members see
     real names whatever `profile_visibility` says. `Message` gets no `sender_hidden` field.
     This replaces the 2026-12-18 rule that also hid the host's name in chat.
   - `ActivityView.organiser_name` is the real name when the viewer is a member of that activity
     (the host, a live seat, or a seat that kept read access after a cancellation). Otherwise a
     `private` host gives the placeholder `Host` and `organiser_hidden` is true. A `members` host
     gives the real name to anyone who ever shared an activity with the host (decision 2) and the
     placeholder to everyone else. An `everyone` host is always shown.
5. The show-up rate is returned to its owner only. It is `attended / (attended + no_show)`, and
   null under 3 verified outcomes. The UI waits for D-09 (supervisor); the API exists now.
6. `profile_visibility` becomes part of `GET/PATCH /users/me/settings` (additive). The selector UI
   is T-W6.03; the audit and `invite_policy` are T-W7.03.
7. Others see only public ended activities in a history, and heatmap and category counts use
   verified `attended` only.
8. No chart library; no new dependency in this task.

## API (new `profiles` router, registered after `users` so `/users/me` still matches first)

Viewer: anonymous (no token), or signed in. A bad token is a 401 as everywhere; no token is allowed
here. Relation of the viewer to the subject: `self`, `member`, `other` (signed in), `anonymous`.

| Endpoint | Returns |
|---|---|
| `GET /users/{username}` | `display_name`, `username`, `bio`, `avatar_url` and `banner_url` (null until T-W6.02), `member_since`, `home_area_name`, `relation`; for self also `profile_visibility` |
| `GET /users/{username}/stats` | `heatmap`: counts of verified `attended` per Malaysia calendar day for the last 52 weeks; `categories`: verified `attended` count per category; `show_up_rate` (self only, else null) |
| `GET /users/{username}/history` | Keyset cursor. Others: public activities that have ended and were hosted by the subject or attended by them with a verified `attended` label, no outcome. Self: every booking, each with its outcome |

- Gate: `everyone` shows to everyone; `members` to self and members; `private` to self only. The
  gate covers all three endpoints. A deactivated or deleted account, an unknown name and a hidden
  profile give the same `PROFILE_NOT_FOUND` 404 with the same body.
- Never shown to anyone but the owner: show-up rate, `no_show`, `unknown`, cancelled, waitlist or
  removed records, email, home point, consents.
- Username is matched lowercase, as stored.
- `Cache-Control: no-store` (the answer depends on the viewer).

## Placeholder (backend part)

`activities.service._views` decides the host name once per page, with no query per row:

1. Hosts that are the viewer or `everyone` need nothing else.
2. For the other hosts, one query for their visibility (`users`, default `everyone` when no
   settings row), one for the activities of the page where the viewer is a member (`rsvp`:
   live seat or a seat kept after a cancellation, the same rule as `chat_access`), and one for the
   `members` hosts the viewer ever shared an activity with.
3. `ActivityView` gets `organiser_hidden: bool` (default false). `organiser_name` is `Host` when
   hidden. The web translates the word in T-W6.01's web PR; the frozen Android app shows `Host`.

New hooks on `ActivityRsvpHooks`: `member_activities(session, user_id, ids)` and
`shared_hosts(session, user_id, host_ids)`. New `users.service.profile_visibilities(session, ids)`.
Share cards and the `.ics` carry no host name today and stay so (a test pins it).

## Files

- New: `profiles/{__init__,router,schemas,service,exceptions}.py`; tests.
- Edited: `users` (settings field, subject lookup, visibilities), `activities` (hosts and view),
  `rsvp` (member and shared reads, history page), `checkin` (verified-outcome reads for the
  profile), `core/security.py` (an `optional_user_id` dependency), `main.py` (router and hooks),
  `pyproject.toml` (layer), the generated OpenAPI and client.
- `Select`-returning helpers follow the existing style (`ActivityRsvpHooks`); no module reads
  another module's tables.

## Tests

- 3 visibilities x 4 viewer kinds x 3 endpoints, including the anonymous viewer.
- The 404 body is byte-identical for unknown, deactivated and hidden profiles.
- The same private host: real name in the chat of their own activity (as a member), `Host` on an
  Explore card and on the activity page opened by a stranger, and real name for a member of that
  activity. A `members` host: real name for someone who shared another activity, `Host` for a
  stranger.
- `.ics` and share card never carry the host name.
- Others never see `no_show`, `unknown`, cancelled or waitlist records; the show-up rate is
  self-only and null under 3 verified.
- Heatmap counts only verified `attended` and uses the Malaysia date; categories likewise.
- History pagination (no gap, no repeat), public and ended only for others.
- The number of queries does not grow with the page size (names, history, stats).
- Existing fields of `ActivityView`, settings and chat are unchanged (additive only).
- `profile_visibility` in settings: default, patch, rejected values.
- Import-linter: `profiles` in the layer contract, the contract suite green.
- OpenAPI regenerated; the client has the new types.

## PR split

1. Backend (this PR): everything above.
2. Web: `organiser_hidden` and the three-language word for the placeholder, regenerated client,
   tests, first-screen measurement. The profile page is T-W6.03.

## As built (PR 1)

- Layer: `profiles` is the top layer of `module-layers`; it reads `users`, `activities`, `rsvp`,
  `checkin` and `regions` through their services. All 6 import contracts hold.
- History for others (owner accepted, 2026-12-19) is narrower than "held a seat": only
  activities the subject hosted, or attended with a verified `attended` label (host or check-in)
  and a seat still confirmed. A person who booked and then did not come never shows as having
  been there. The owner sees every booking with an outcome.
- Outcomes (owner only): `hosted`, `going`, `pending` (ended, no label yet), `attended`,
  `no_show`, `unknown`, `excused`, `not_applicable`, `waitlisted`, `offered`, `cancelled`,
  `withdrawn`, `expired`, `removed`.
- A timeout `unknown`, a `system` label and a host's own seat never count in stats.
- `core.security.optional_user_id` is new: no token means anonymous, a token that does not verify
  is still a 401. Accepted by the owner (2026-12-19). A unit test walks every route, lists those
  that use it and compares with an allow-list of the three profile reads; an integration test
  checks that other signed-in endpoints still answer 401 without a token.
- New reads outside `profiles`: `users.profile_visibilities` and `find_profile_subject`;
  `rsvp.member_activities`, `shared_activity_users`, `user_bookings`; `activities.public_ended_activities`
  and `history_activities`; `checkin.current_labels` and `verified_attended_bookings`;
  `regions.area_names`. Two hooks on `ActivityRsvpHooks`.
- Host name per page costs at most four queries whatever the page size (a test pins it).
- A stranger cannot open a cancelled activity, so the placeholder only matters for published
  ones; a member of a cancelled activity keeps the real name through `cancelled_with_seat`.
- The generated client changed (additive: `organiser_hidden`, `profile_visibility`, three
  endpoints). Two web fixtures got `organiser_hidden: false` so the web typecheck stays green;
  the placeholder text itself is PR 2.
- `me` is not a reserved username; `/users/me` is matched first, so a profile named `me` cannot be
  opened. Left as is (a name of 2 letters cannot exist: usernames have 3 to 20 characters).

## As built (PR 2)

- `ActivityDetails` shows "Host (name kept private)" (zh-CN "发起人（名字未公开）", ms "Penganjur
  (nama tidak didedahkan)") when `organiser_hidden` is true, instead of "Hosted by {name}" (key
  `activity:host.hidden`, ms in `review.json`). The avatar takes its initial from the same words.
- Nothing else shows the host's name outside the activity: Explore, For You and Search cards do
  not show it, and the chat room and info panel are only for members, who get the real name.
  Those views are unchanged.
- Tests: unit (en, zh-CN, ms), a mocked Playwright test per language, size and scheme with axe at
  390 and 1440 px, and 12 screenshots (`host-hidden-*`).
- Initial JS 237.13 kB gzip (237.08 before; budget 250, W6 cap +4 kB).
