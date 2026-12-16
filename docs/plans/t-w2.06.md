# T-W2.06 Activity page

**Approved by the owner on 2026-12-16; done, merged in PR #8.** Scope: Web roadmap T-W2.06 (`/a/:slug`:
time, area, venue with address and Maps link for members only, price, slots, waitlist, host), the
375 px tab fix, INV-20 and ADR 0013, web_architecture §4, §10 and §11, ui-spec §3 and §4 and the
"Prototype reference: refined-mono" section. Plan written 2026-12-11 and updated after T-W2.07
(PR #4, #5) without changing the scope.

## Starting point (after T-W2.07)

- `GET /activities/{id}` takes the UUID or the `public_slug`, needs a signed-in account, answers
  404 for anything not published unless the caller is the host, and applies INV-20 (ADR 0013):
  non-members get `venue.address = null`, the area centre as coordinates and, since T-W2.07,
  `venue.location_precision = "area"` (`"exact"` only for members whose venue has a point).
- `ActivityView` has title, description, `starts_at`, `ends_at`, `min_players`, `max_players`,
  `waitlist_capacity`, `fee_minor_units`, `currency`, `skill_min`, `skill_max`, `confirmed_count`,
  `waitlist_count`, `status`, `cancelled_at`, `venue` (name, `area_id`, address,
  `location_precision`) and `organiser_id`. It has **no host name and no Maps link** (Q3, Q4) and
  no viewer role or allowed actions (moved to the API in T-W3.02).
- The viewer's own place comes from `GET /users/me/rsvps?activity_id=` (status, `offer_expires_at`).
  The roster (`GET /activities/{id}/rsvps`) is host-only, so the page shows counts, never names
  of other participants (INV-20).
- Cards already link to `/a/:slug`; today that path falls through to `/`. The route table has the
  signed-in group (`RequireAuth`, `RequireOnboarded`, `AppShell`) where the page goes.
- Layout reference: the refined-mono prototype's activity "Detail" view
  (`docs/design/refs/GatherX_Refined_mono.html`, `openActivity`), adapted to a page (Q6).
- web_architecture §11 and web AGENTS rule 13 describe `/a/{slug}` as a public page. The logged-out
  preview is T-W3.05; here a signed-out visitor goes to `/login?next=/a/<slug>` (Q1).
- Initial JS is 207.04 kB gzip (PR #5; budget 250).

## Page (refined-mono "Detail" structure)

Inside `AppShell`, `max-w-5xl`. Phone: one column. From 1024 px: main column and a side panel.

| Block | Content |
|---|---|
| Hero | Category tint (`coverClasses`) with the category icon and translated name (D-14), never a photo; a status badge when it applies: Full, Cancelled, Ended |
| Main: title | `h1` activity title |
| Main: facts | **When**: weekday and date, time range and the time zone (`lib/time.ts`, Asia/Kuala_Lumpur). **Where**: venue name; area name; "Approximate area" when `location_precision` is `area`. **Address** (members only): the address and a "Open in Maps" link (`maps_url`). Non-members: "The address is shown once you have a place". **Level**: "All levels" or the skill range |
| Main: about | `description` as plain text, line breaks kept, never HTML |
| Main: host | Initials avatar and "Hosted by {name}" (`organiser_name`, Q3); no profile link before W6 |
| Side | Price (Free or the amount), `6 / 8 going`, a progress bar, "2 spots left", waitlist count or "No waitlist" or "Waitlist full", and "2 more needed to go ahead" while below `min_players` (Q7). No participant avatars (INV-20) |
| Footer (one state) | Host: "You are hosting". Member: "You're in". Offered: "A place is held for you until 18:30". Waitlisted: "You're on the waitlist". Cancelled: "This activity was cancelled". Ended: "This activity has ended". Started: "This activity has started". Otherwise: price and spots left, or "Full for now". Read-only text, no buttons (Q2); T-W3.02 adds the actions |

States: skeleton in the page's shape; not found (unknown slug, not published, or not visible to
the viewer) with a link home; load error with Retry. All colours from tokens, light and dark,
`prefers-reduced-motion` respected, readable at 375 px with long Malay and Chinese strings.

### Viewer role in one hook

`features/activities/hooks/useViewerRole.ts` is the only place that decides what the viewer is:
`host` (`organiser_id` equals the session user), `member` (confirmed), `offered` (with the
deadline), `waitlisted` or `visitor`, from the session and `GET /users/me/rsvps?activity_id=`.
Components read its result and never compare ids or RSVP statuses themselves (ui-spec "Never").
T-W3.02 replaces its body with the API's role and allowed actions.

## Data and code

- Backend (additive, Android ignores new fields):
  - `ActivityView.organiser_name`: the host's display name, read for all rows of a page in one query.
  - `VenueView.maps_url`: a Google Maps search URL built by the server from venue name and address,
    only when the address is shown (host, confirmed and offered; INV-20); `null` otherwise.
  - `GET /activities/{id}`: a user who holds or held an RSVP may read the activity once it is
    cancelled or completed (Q5); drafts stay host-only; the INV-20 projection is unchanged.
- `features/activities/api.ts`: `useActivity(slug)`; 404 resolves to `null` (not found state).
- `features/rsvp/api.ts`: `useMyRsvpFor(activityId)`.
- `features/activities/activity-facts.ts`: pure functions (seats, waitlist, more needed, phase,
  level) with unit tests; no browser APIs.
- `features/activities/components/ActivityDetails.tsx` and its skeleton; `routes/ActivityRoute.tsx`
  reads the slug and composes; lazy route in the signed-in group.
- i18n: new `activity` namespace in en, zh-CN and ms; ms keys into `review.json`.
- `/dev/ui`: `ActivityDetails` examples (member, visitor, host, offered, full, cancelled, ended).

## Tab fix (375 px)

`components/ui/tabs.tsx`: `TabsList` keeps the active trigger inside its scrolling area on mount
and whenever the active tab changes, by setting the list's `scrollLeft` only (the page never
scrolls). Unit test with mocked geometry; Playwright at 375 px for For You tabs opened from the URL.

## Commits

1. `docs(design)`: ui-spec decisions on heading type and permission logic (owner, before T-W2.06)
2. `docs(plan)`: this plan, updated and approved
3. `fix(web)`: keep the active tab in view
4. `feat(activities)`: host name, maps link, past activities for their participants
5. `feat(web)`: activity data, viewer role and display facts
6. `feat(web)`: activity page
7. `test(web)`: activity page e2e and demo screenshots
8. `docs(roadmap)`: maps link moves from T-W3.01 to T-W2.06
9. `docs(roadmap)`: private host profiles show "Host" (W6)
10. `docs(plan)`: Noto Sans SC removal task after T-W2.06
11. `docs(plan)`: close T-W2.06

## Tests

- Backend: `maps_url` is `null` for non-members, waitlisted and cancelled users, present for the
  host and for confirmed and offered participants; it encodes name and address; `organiser_name`
  equals the host's display name on detail and list; past activities readable by former
  participants and still 404 for others; drafts still 404 for non-hosts.
- Web unit: `activity-facts`, `useViewerRole`, tabs scroll; component tests with MSW for member,
  visitor, host, offered, full, cancelled, ended, not found, server error and retry, long strings;
  the address and Maps link never render when `address` is null.
- Playwright (mocked API, `e2e/activity-page.spec.ts`): open from a For You card, reload keeps the
  page, signed-out visit goes to login, keyboard order, axe at 375, 768 and 1440 px, light and dark.
- Bundle: `pnpm --filter web size` stays under 250 kB; the page is a lazy chunk.

## Screenshots with demo data

`demo-screenshots.spec.ts` gets the activity page (member view, visitor view, full) at 375, 768
and 1440 px, light and dark, in `frontend/web/screenshots/<commit>/` (git-ignored).

## Owner answers (2026-12-16)

1. Signed-in only; the logged-out preview stays in T-W3.05.
2. Option A plus B: no button; a read-only footer state.
3. Add `organiser_name` (approved API change). When W6 adds `profile_visibility`, a private host
   shows as "Host"; written into the W6 acceptance.
4. Server-built `maps_url`, members only (approved API change); the T-W3.01 line is removed.
5. Former participants may read cancelled or completed activities (approved API change).
6. Layout follows the prototype "Detail" structure; `location_precision = "area"` shows
   "Approximate area".
7. Keep "N more needed to go ahead".
8. Counts only, no participant list.
- Also: fix the 375 px tab auto-scroll; follow the new ui-spec section; viewer-role logic in one
  hook (until T-W3.02 moves it to the API).

## Decision and progress log

- 2026-12-11: plan written, nothing built.
- 2026-12-16: owner approved with the answers above; plan updated after T-W2.07; work started on
  `web/t-w2.06` from `main` 8936448.
- 2026-12-16: built in commits 3 to 10. 302 backend, 410 web unit, 85 e2e tests green; gen-client
  leaves no diff; initial JS 209.32 kB gzip (207.04 before: about 1.8 kB is the activity strings in
  three languages, which the i18n package loads up front), page chunk 3.50 kB. Demo screenshots
  in `frontend/web/screenshots/2449d68/`. Open: `venues.maps_url` column in §6.2 (PLAN Known issues).
