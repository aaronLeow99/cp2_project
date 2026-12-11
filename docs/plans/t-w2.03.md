# T-W2.03 Cards and For You page

**Plan approved by the owner, 2026-12-11 (answers below).** Scope: Web roadmap T-W2.03, the For You artboard of
`docs/design/refs/sample/` (structure binding, colours from `ui-spec.md` and D-14), web_architecture
§8 to §10 and §14, system_design §11.2 and ADR 0014. No code before approval.

## Starting point

- `routes/ForYouRoute.tsx` already draws the sample frame: search pill and region chip (both
  "Coming soon"), four tabs with only For You live, empty main column, right rail with "Your next
  games" (empty) and "Short a player?" (disabled).
- Backend from T-W2.01 and T-W2.02: `GET /recommendations` (up to 10 cards, `impression_id`
  per card), `POST /recommendations/events`, `GET /activities` with `category_id`, `area_id`,
  `price`, `from_at`/`until_at`, `confirmed_count`, `waitlist_count`, `GET /categories` (`icon`,
  `cover_color_key`), `GET /regions`, `GET /users/me` (home area, interests).
- Tokens: `--cover-*-bg/fg` for the 8 cover keys, light and dark (D-14). No category icon map
  exists on the web yet; category `icon` values are lucide names (`goal`, `feather`, `dices`, ...).
- The For You route is eager (in the initial chunk, 189.67 kB gzip today).

## Sample mapping

| Sample | This task |
|---|---|
| Search pill + region chip on one row | Kept. Search stays disabled and region shows the home area as text until T-W2.05 (Q4) |
| Tabs: For You, Nearby, This weekend, Free only | All four live, active tab in the URL (`?tab=`). For You = sections below. Nearby = home area, soonest first. This weekend = home area, coming Sat 00:00 to Mon 00:00 (Asia/Kuala_Lumpur, `lib/time.ts`). Free only = home area, `price=free`. The three list tabs use `GET /activities`, 20 per page with "Load more" |
| Sections with title and "See all" | "Picked for you" (`GET /recommendations`, the only section that reports impressions) then one section per pinned category (`GET /activities?category_id&area_id`, 4 cards). "See all" goes to Explore for that category (Q2) |
| Card grid, `minmax(170px, 1fr)` | Same grid; 2 columns at 375 px |
| Right rail: "Your next games", "Open calendar" | Q5; "Open calendar" hidden until W5 |
| Right rail: "Short a player?" | Hidden until W3 (approved 2026-12-11) |

## ActivityCard (web_architecture §10, D-14)

`components/common/ActivityCard.tsx`, used by For You now and by Explore and search later.

- 16:10 cover in the category's low-saturation tint (`cover_color_key`), with the category
  **icon and translated name always shown on the cover** (the tint never identifies a category
  alone). Unknown icon or category: a neutral icon and the API name.
- Price badge: `FREE` or `RM 12` / `RM 12.50` (formatter from `fee_minor_units` and `currency`,
  no browser API).
- Bottom strip: `6/8 joined` = `confirmed_count` / `max_players`, and the start time.
- Below: title (2 lines, clamped), date. Whole card is one link with an accessible name
  (title, category, date, price, slots); focus ring from tokens.
- Light and dark from tokens only; skeleton variant with the same box.

## Impressions (§11.2)

Only "Picked for you" cards report events; category sections and tabs are plain lists (§11.2:
Explore and search results are not impressions).

- **View:** an `IntersectionObserver` at threshold 0.5; the card must stay at least 50 % visible
  for 1 s continuously while the page is visible (`document.visibilityState`). Leaving the
  viewport or hiding the tab resets the timer. `occurred_at` is the moment the second completes.
  One view per impression per page load.
- **Click:** recorded on activation of the card link (mouse, keyboard, touch), independently of
  any view; never synthesised into a view.
- **Batching:** one in-memory queue; flush every 5 s or at 20 events, at most 50 per request.
  On `visibilitychange` to hidden and on `pagehide`, flush with `fetch(..., { keepalive: true })`
  through the same API client (cookies and CSRF header; `sendBeacon` cannot send the header).
  A click flushes at once (keepalive) because it usually navigates. Failed batches are retried
  on the next flush, up to 3 times; a 422 batch is dropped (server rejects it whole).
- Code: `features/recommend/api.ts` (no browser APIs), `features/recommend/hooks/useImpressions.ts`
  (observer, timers, queue).

## Fetch policy (ADR 0014)

`useQuery(["recommendations"])` with `staleTime` 10 min, `gcTime` 30 min,
`refetchOnWindowFocus: false`, `refetchOnReconnect: false`, `refetchInterval: false`, no retry
(the app default). Returning to `/` within 10 minutes reuses the same list and impression ids, so
no new request row is written. No manual refresh control in this task.

## §11.1 exclusions (Q1, needs your decision)

Today v0 can recommend an activity the user hosts or has already joined. Proposal if you want it
now: exclude activities where the user is the organiser or holds an active RSVP (confirmed,
offered or waitlisted), as a candidate filter before ranking.

- `ranker_version` becomes `chronological-v1` and the config gains the rule, so the config hash
  changes. Rows from v0 and v1 stay distinguishable; analysis filters by `ranker_version` and
  config hash.
- RQ1 data: no pilot data exists yet (only local test and demo rows), so nothing real is mixed.
  Excluded activities are not candidates, so they are not in the candidate snapshot; the request
  context records how many were excluded. Both RQ1 arms share §11.1 step 1, so bringing the rule
  forward makes v0 closer to Baseline A as it will run in the pilot.
- Not included unless you say so: the other §11.1 filters (time overlap with confirmed/offered
  RSVPs, skill range, seat or waitlist available, blocked users). They arrive with T-W8.01.
- Backend commit with tests; client regenerated (no API shape change).

## Proposed commits

1. (If Q1 = yes) `feat(recommend): exclude hosted and joined activities (chronological-v1)`.
2. (If Q5 = a) `feat(rsvp): upcoming filter for my RSVPs`.
3. `feat(web): ActivityCard` with category visuals, price and slot formatting, skeleton; tests.
4. `feat(web): For You sections and tabs` (queries, sections, tabs in URL, load more, empty,
   error, skeleton); i18n en, zh-CN, ms and `review.json`.
5. `feat(web): recommendation view and click events` (tracker, queue, keepalive flush).
6. `test(web): For You e2e and demo screenshots`; PLAN.md.

## Tests

- Vitest: card always shows category icon and name, price and slot formats, link target and
  accessible name; For You with MSW: happy, empty (no pins, no matches), error with retry, tabs
  in the URL, load more; tracker with a fake `IntersectionObserver` and fake timers: view after
  1 s at 50 %, none under 1 s or while hidden, reset on leaving, one view per impression, click
  without view, batches of at most 50, keepalive flush on `pagehide`, retry and drop rules; the
  recommendations query does not refetch on window focus.
- Playwright (mocked API, in CI): For You renders cards and posts view events; keyboard reaches
  every card and tab; axe at 375, 768 and 1440 in light and dark.
- Backend (if Q1 or Q5): integration tests on real PostgreSQL.
- Checks: lint, typecheck, test, build, bundle size, mobile typecheck, gen-client drift, CI.

## Screenshots with demo data (Q6)

375, 768 and 1440 px, light and dark, of `/` (For You) and the three list tabs, from the local
stack with `make seed-demo` data, into `frontend/web/screenshots/<hash>/`.

## Initial JS estimate

The For You route stays eager because it is the landing page. Card, tracker, 11 lucide icons
and the new strings add about 6 to 10 kB gzip: initial JS about **196 to 200 kB** (budget 250).
Lazy-loading the route would keep it near 190 kB at the cost of a second request on first load;
not proposed.

## Questions (outside the roadmap text, or choices)

1. **§11.1 exclusions now?** Hosted and joined activities, `chronological-v1` (above).
2. **Pinned category sections need the effective pins.** `GET /users/me/category-prefs` is in
   T-W2.04. Options: (a) move that endpoint into T-W2.03 (recommended; T-W2.04 then only uses
   it); (b) rebuild the default rule on the client from `/users/me` interests (duplicates D-19);
   (c) no category sections until T-W2.04. "See all" points to `/explore?category=`, which
   T-W2.04 builds: show it now, or hide it until T-W2.04?
3. **Card link before the activity page.** `/a/:slug` is T-W2.06. Link now (the route shows the
   not-found page until T-W2.06), or render cards without a link until then? A click event
   needs a link to activate.
4. **Search and region chip.** The roadmap lists "search bar, area picker" in both T-W2.03 and
   T-W2.05. Proposal: T-W2.03 keeps search disabled and shows the home area as plain text in the
   chip; T-W2.05 makes both work. Or build the area picker here?
5. **"Your next games".** `GET /users/me/rsvps` is ordered by RSVP id and includes past and
   cancelled RSVPs. Options: (a) add an optional `upcoming=true` filter (active statuses, start in
   the future, ordered by start; additive API change); (b) keep the empty card until W5
   (calendar); (c) hide the card until then.
6. **Demo screenshots need a signed-in user on the real stack.** Proposal: a new Playwright spec,
   `e2e/demo-screenshots.spec.ts`, skipped unless `DEMO_SCREENSHOTS=1` and not run in CI; it
   registers a throwaway local account through the API, onboards it into a seeded area with
   futsal, badminton and board-game interests, runs `seed-demo --join-as` for the right rail,
   and captures the pages. The account stays in the local database (removed by `--reset` only
   if its email is a demo address; otherwise by hand).
7. **Full activities.** Show "Full" (and waitlist count) on the card when `confirmed_count`
   reaches `max_players`? Not in the sample.
8. **Card in `/dev/ui`.** Add ActivityCard (all cover keys, light and dark) to the UI gallery for
   your colour review?

## Owner answers (2026-12-11)

1. Bring the §11.1 exclusion of hosted and joined activities forward: `chronological-v1`.
2. (a) `GET /users/me/category-prefs` moves into this task (roadmap updated). "See all" stays
   hidden until T-W2.04.
3. Cards link to `/a/:slug` now and record clicks. Order: T-W2.03, then T-W2.06 (activity page),
   then T-W2.04 and T-W2.05.
4. Search disabled; the region chip shows the home area as text; T-W2.05 wires both.
5. (a) `GET /users/me/rsvps?upcoming=true` (additive); the right rail shows the next 3.
6. `e2e/demo-screenshots.spec.ts`, only with `DEMO_SCREENSHOTS=1`, not in CI.
7. Full cards show "Full" and the waitlist count (en, zh-CN, ms).
8. ActivityCard in `/dev/ui`: all 8 cover keys, free and paid, open and full, light and dark.

## Decision and progress log

- [x] Read the For You artboard, LAYOUT.md, web_architecture §10, D-14, current `ForYouRoute`,
  recommendation and activity endpoints; drafted this plan.
- [x] Owner answered Q1 to Q8 and approved.
- [x] Backend: `chronological-v1` exclusions, `GET /users/me/category-prefs`,
  `GET /users/me/rsvps?upcoming=true` (separate commits).
- [x] ActivityCard and `/dev/ui` gallery (all 8 covers, free and paid, open and full).
- [x] For You sections and tabs; right rail; demo screenshots spec (`DEMO_SCREENSHOTS=1`, with
  optional `DEMO_API_ORIGIN`). The demo account lives in Cheras, the busiest demo area (Petaling
  Jaya has 2 demo activities, none this weekend or free).
- [x] Card fix found in demo screenshots: the seat strip covered the category name on 2-column
  phone cards; the cover now keeps icon and name above the strip.
- [x] View and click events (`useImpressions`), mocked e2e (events, keyboard, axe at 375/768/1440
  light and dark).
- Bundle: 206.88 kB gzip, above the 196 to 200 kB estimate (card, icons, sections and the
  impression tracker are in the eager For You route); within the 250 kB budget.
- Known issues raised: INV-03 concurrency test deadlock (pre-existing join path), active tab not
  scrolled into view at 375 px.
