# T-W2.05 Search and area filter

**Approved by the owner on 2026-12-16 (answers below).** Scope: web roadmap
T-W2.05 (`/search?q=`; state then area picker from `/regions`; default home area; optional "Use my
location" with coordinates rounded to about 1 km, raw coordinates never stored, area centroid on
denial; on phone the area chip shows only the area name, with the full name in `aria-label`),
web_architecture §4 (route `/search?q=`), LAYOUT.md "Home" (search pill and region chip on one row)
and ui-spec (Ctrl/Cmd+K focuses search; glass on the search bar; 44 px controls on touch).

## Starting point (main 7b1ec76)

- For You has a disabled search field ("Search activities, groups, people") and a region chip
  that shows the home area as text (T-W2.03, owner Q4). Explore has a read-only area chip (URL
  `area`, else home area, else "All areas") and no search field (T-W2.04).
- `GET /activities` already takes `q` (2 to 80 characters, case-insensitive substring of the
  title, pg_trgm index), `area_id` (any region level; a state includes its areas),
  `category_id`, `price`, `from_at`/`until_at` and `latitude`/`longitude`/`radius_m` (all three
  together). Results are ordered by start time.
- `GET /regions` returns 1 country, 2 states (Kuala Lumpur, Selangor) and 36 areas, with
  `parent_id` and `sort_order`. It does **not** return centroids; the database has them.
- `GET /recommendations` takes **no parameters**: it uses the stored home area (and its areas).
  `PATCH /users/me` can change `home_area_id` (an area only) and `home_point` (stored rounded to 2
  decimals, about 1.1 km; nothing reads it yet).
- For You's Nearby, This weekend and Free tabs and its category sections use `GET /activities`
  with the home area.

## Proposed build

### Search page `/search?q=`

- A lazy route in the signed-in shell (`/a/:slug` and Explore are signed-in too).
- Search field at the top (glass pill), prefilled from `q`. Enter submits and replaces `q` in
  the URL; under 2 characters shows a hint and sends nothing.
- Results: activity cards in the Explore grid, 20 per page with "Load more", from
  `GET /activities?q=&area_id=&from_at=&until_at=&price=`. Same area chip, Filters sheet on phone
  and chips from 768 px as Explore, all in the URL. Hosting and Joined tags as on Explore.
- States: no query yet, loading, no results (with "Clear filters" when filters are set), error
  with Retry. Search records no recommendation impressions or events.
- The For You search field becomes active: Enter goes to `/search?q=`. Ctrl/Cmd+K focuses the
  search field on For You and on `/search` (ui-spec). The placeholder changes to "Search
  activities" (groups and people do not exist yet).

### Area picker

- The area chip on Explore and Search becomes a button that opens a picker: a dialog on desktop,
  a bottom sheet on phone. Step 1 lists the states; step 2 lists the areas of the chosen state
  plus "All of <state>". "All areas" clears the filter. The current choice is marked. Keyboard and
  screen reader friendly (a list of buttons or radios, no custom combobox).
- The choice goes to the URL `area`. Default: the home area, as now.
- On phone the chip shows only the area name ("Petaling Jaya"); `aria-label` carries the full name
  ("Area: Selangor · Petaling Jaya"). A state shows as "All of Selangor".

### "Use my location"

Depends on Q4; not in the build until answered.

### Shared code

- The Explore filter row (area chip, Filters sheet, chips) moves out of `ExploreRoute.tsx` into
  `features/activities/components/` so Search reuses it. New files: `SearchRoute.tsx`, its tests,
  `AreaPicker.tsx` and its tests, an e2e spec `search.spec.ts`. No new dependency.

## Tests

- Unit: search URL round trip, 2-character minimum, Ctrl/Cmd+K, empty and error states, picker
  (state then area, All of state, All areas, focus return), phone chip label and `aria-label`, three
  languages.
- e2e (mocked API): search from For You, filter by area through the picker, reload keeps it; axe
  at 375, 768 and 1440 px in light and dark with the picker open; keyboard-only picker.
- Demo screenshots (local, real API): Search and the open picker at the three widths, both schemes.

## Questions for the owner

1. **What search covers.** The API matches activity titles only, sorted by start time.
   Recommendation: activities only, title match, start-time order, no API change; placeholder
   "Search activities". Or also descriptions (API change), or relevance order (API change)?
2. **Search page filters.** Recommendation: area, When and Price as on Explore, no category tabs
   (search is across categories). Add a category filter too?
3. **Area picker on For You.** "Picked for you" comes from `GET /recommendations`, which only uses
   the stored home area. Options:
   - (a) For You's chip opens the picker and the choice **changes the home area**
     (`PATCH /users/me`), so every For You section follows; the picker says so. Areas only, no
     state.
   - (b) For You keeps the home area as text; the picker is on Explore and Search only; changing
     the home area waits for settings (T-W1.07).
   - (c) Add an `area_id` parameter to `GET /recommendations` (additive API change; it enters the
     recommendation snapshot and the 10-minute reuse key).
   Recommendation: (b), the smallest change that keeps For You and its research data as they are.
4. **"Use my location".** `GET /recommendations` takes no coordinates and `/regions` returns no
   centroids, so the roadmap wording cannot be met without API changes. Options:
   - (a) Leave it out of T-W2.05 and keep it in the backlog.
   - (b) Explore and Search only: a "Near me" choice sends the position rounded to 2 decimals
     (about 1.1 km) as `latitude`/`longitude` with a fixed `radius_m` to `GET /activities`; nothing
     is stored; if the user denies or it fails, the list stays on the chosen area and says why.
     No change to For You.
   - (c) As the roadmap: `GET /recommendations` takes rounded coordinates, with the area centroid
     as the fallback (API change, research snapshot change).
   Recommendation: (a). If (b), which radius (proposal 5 km)?
5. **State choice.** Recommendation: allow "All of <state>" on Explore and Search (the API
   includes its areas). The country level is not offered ("All areas" covers it).
6. **Search while typing.** Recommendation: submit on Enter only (no request per keystroke, no
   recent-searches list, nothing in local storage).
7. **Where search lives on phone.** For You has the field at the top; the phone bar has no Search
   item. Recommendation: keep it that way (For You field plus `/search`); no search field on
   Explore.
8. **Commits and plan.** The first commit of this PR moves "Inactive categories" to the backlog
   (owner, 2026-12-16). The plan file is the second commit.

## Owner answers (2026-12-16)

1. Titles only, start-time order, no API change; placeholder "Search activities". Confirm and
   test: the term reaches SQL as a bound parameter with `%` and `_` escaped; it is trimmed;
   length capped at 100 (see the log: the API caps it at 80); an empty term shows a guide and
   sends no request.
2. Search filters: area, When and Price. No category.
3. (b): For You shows the home area read-only. The picker is on Explore and Search only. Changing
   the home area waits for T-W1.07.
4. (a): "Use my location" goes to the backlog, noting that it involves location data (ethics
   application) and touches the no-maps, no-coordinates decision. The roadmap row changes.
5. "All of <state>" on Explore and Search; no country level.
6. Search on Enter only; no recent searches; nothing in local storage. Phone input
   `enterkeyhint="search"`. The term never appears in a log or an analytics event.
7. Phone search entry stays as it is.
- Both API limits go into PLAN.md Known issues.

## Decision and progress log

- Length cap: the owner asked for 100 characters, but `GET /activities` refuses more than 80
  (422) and the API must not change. The web caps at the API's 80 with one constant and asks the
  owner in the PR.
- "All areas" needs a URL value, because no `area` means the home area: `area=all`.
- The picker opens on the state of the current choice (or the state list for All areas); focus
  moves to the first button after each step. The search field has no autofocus (jsx-a11y).
- Search drops `cat` and any unknown area from its URL; Clear keeps `q`.
- Search strings live under `explore:search.*`; Search e2e lives in `explore.spec.ts` to share
  its mocked API.
- Backend: the term was already a bound parameter with `%`, `_` and `\` escaped and stripped;
  the access log already omits query strings. Added tests: a quote, `' OR '1'='1`, a backslash
  and the access log without the term.
- Screenshot review found the search field 320 px high on Search (the For You row's flex basis
  in a column layout); the caller now sets the sizing and the Search axe test checks the height.
- Checks: 304 backend, 460 web unit, 105 e2e; lint, typecheck, Prettier; initial JS 212.70 kB
  gzip (211.44 before), CSS 10.44 kB.
