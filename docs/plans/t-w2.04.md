# T-W2.04 Explore

**Approved by the owner on 2026-12-16 (answers below); built, in review.** Scope: web roadmap
T-W2.04 (uses `GET /users/me/category-prefs`; "See all" on For You sections; 3 pinned tabs, `+`
dialog, keyboard reorder (Move up and Move down buttons instead of dnd-kit, owner); filters in the
URL), web_architecture §4 (route
`/explore?cat=&area=&from=&to=&price=`) and §5 (category reorder may be optimistic; Explore is not
an impression), LAYOUT.md "Explore", ui-spec and its refined-mono section, and the W2 exit:
"filter Badminton in Petaling Jaya this weekend, open an activity, reload keeps filters".

## Starting point (main 93a416f)

- Backend is ready; no API change planned.
  - `GET /activities` filters by `category_id`, `area_id` (a state includes its areas), `price`
    (`free`, `paid`), `from_at`, `until_at`, `q`, with a cursor. It already returns only published
    activities that have not started, soonest first.
  - `GET /users/me/category-prefs` gives the 1 to 3 pins in effect (`is_default` when they come
    from the onboarding interests). `PUT /users/me/category-prefs` replaces them (1 to 3, ordered).
- Web:
  - `useActivityFeed` (paged, "Load more"), `ActivityCard`, `useCategories`, `useCategoryPrefs`,
    `useRegions` exist.
  - The shell's Explore item is disabled with "Coming soon" (sidebar, rail, phone bar).
  - For You's category sections have no "See all" yet.
  - `TabsList` keeps the active tab in view at 375 px (T-W2.06).
- dnd-kit is on the pre-approved list (web_architecture §2) but is not installed (Q7).
- The layout sample's Explore artboard is a packed script; the usable references are LAYOUT.md
  ("Categories with pinned three + '+'; list of activities for the chosen category and area") and
  the refined-mono prototype (category chips with a `+` button, a Filters button, a card grid, an
  empty state with "Clear filters").
- Initial JS is 209.32 kB gzip (budget 250).

## Page

`/explore` inside `AppShell`, lazy route.

| Block | Content |
|---|---|
| Head | `h1` "Explore" |
| Category tabs | "All" first (not "For you": Explore is a browse list by start time, not a ranked recommendation), the 3 pins in order, a temporary fourth tab for an unpinned `cat` from the URL, then a `+` button (opens the dialog). The tab list scrolls sideways at 375 px |
| Filters row | **Area**: read-only chip: the URL's `area`, else the home area, else "All areas"; no picker before T-W2.05. **When**: Any time, Today, This weekend, Next 7 days. **Price**: Any, Free, Paid. Changing one keeps the others |
| List | `ActivityCard` grid like For You, 20 per page with "Load more"; a "Hosting" or "Joined" tag on cards the viewer hosts or holds a confirmed place in (no other participants shown); skeleton; empty state with "Clear filters"; error with Retry. No recommendation impressions or click events |

URL holds everything: `/explore?cat=badminton&area=<id>&from=2026-12-19&to=2026-12-21&price=free`
(Q2, Q4). Reload, back and forward restore the same list. Without `area` the home area applies.

### Pins dialog (`+`)

- Lists all active categories with icon and translated name; the user picks 1 to 3; the picked
  ones appear in order with "Move up" and "Move down" buttons (plain buttons, keyboard and screen
  reader friendly; no dnd-kit, no new dependency).
- Save sends `PUT /users/me/category-prefs`. The tabs update at once and roll back with an error
  message if the request fails (web_architecture §5 allows optimistic reorder). Cancel discards.
- Rules come from the API as it is (1 to 3 ids, no duplicates, each an existing category); the web
  adds no rule of its own beyond offering only active categories.
- After saving, For You's sections follow the new pins (same query key).

### For You "See all"

Each pinned category section on For You gets "See all", linking to `/explore?cat=<code>`.

### Shell

The Explore item becomes a link to `/explore` in the sidebar, the icon rail and the phone bar,
with `aria-current` when active.

## Data and code

- `features/explore/` or inside `features/activities/` (Q8): filter parsing and serialising
  (`explore-filters.ts`, pure, unit-tested: URL to API filters, presets to Kuala Lumpur day
  boundaries via `lib/time.ts`, unknown values ignored), the pins mutation in
  `features/activities/api.ts` (`useSaveCategoryPrefs`).
- `routes/ExploreRoute.tsx` composes; `components/PinsDialog.tsx` (lazy).
- i18n: new `explore` namespace in en, zh-CN and ms; ms keys into `review.json`.
- `/dev/ui`: the pins dialog with sample categories.

## Tests

- Unit: filter parsing (each preset at day and week edges in Kuala Lumpur time, unknown `cat`,
  bad dates), pins dialog ordering (pick, unpick, max 3, keyboard reorder).
- Component (MSW): tabs from pins, switching tab and filters updates the URL and the request, "Load
  more", empty state and "Clear filters", error and Retry, save pins success and rollback on error,
  default pins (`is_default`) shown, long ms and zh-CN labels.
- Playwright (mocked API): the W2 exit (Badminton, Petaling Jaya, This weekend, open an activity,
  back, reload keeps the filters); keyboard reorder in the dialog; "See all" from For You; axe at
  375, 768 and 1440 px in light and dark.
- Demo screenshots of `/explore` (pinned tab, a filter set, empty state, the dialog) at the three
  widths, light and dark.
- Bundle: initial JS stays under 250 kB; the pins dialog loads in its own chunk (no dnd-kit, Q7).

## Commits

1. `docs(plan)`: this plan, approved
2. `feat(web)`: Explore filters in the URL (pure, Kuala Lumpur dates)
3. `feat(web)`: Explore page
4. `feat(web)`: pins dialog with Move up and Move down
5. `feat(web)`: Explore in the shell and "See all" on For You
6. `test(web)`: Explore e2e, W2 exit journey and demo screenshots
7. `docs(plan)`: close T-W2.04 (T-W2.06 done; order T-W2.04, fonts, T-W2.05)

## Questions for the owner

1. **"All" tab.** LAYOUT.md shows only the 3 pins and `+`. Should Explore also have a first "All"
   tab (every category, same filters)? I recommend yes: without it a user cannot browse a category
   they have not pinned, and the 12-category catalogue is only reachable through the dialog.
2. **Category in the URL.** `cat=badminton` (the category code, readable in shared links) or the
   category id? I recommend the code. And when `cat` names a category that is not pinned (a shared
   link, or a pin removed later): show it as a fourth, temporary tab, or fall back to "All"? I
   recommend the temporary tab, not saved as a pin.
3. **Area before T-W2.05.** The state-then-area picker is T-W2.05. In T-W2.04 the area is the home
   area, or the `area` from the URL, shown as a read-only chip. The W2 exit names Petaling Jaya, so
   it needs either that URL parameter or the picker. Keep the picker in T-W2.05 (my
   recommendation), or pull a simple area picker into T-W2.04?
4. **Date filter.** Presets only (Any time, Today, This weekend, Next 7 days), stored as `from` and
   `to` days in the URL as web_architecture §4 names them? I recommend presets, no calendar picker
   (FullCalendar is W5, and a date input adds little here). "This weekend" uses the same rule as For
   You (Saturday and Sunday in Kuala Lumpur).
5. **Joined and hosted activities.** For You leaves out what you host or joined (§11.1). Explore is
   a plain browse list: show them too? I recommend showing them; the card does not mark them yet.
6. **Saving pins from Explore.** The dialog saves for real (`PUT`), so For You changes too. OK? The
   alternative is a dialog that only changes Explore's tabs until saved elsewhere, which I do not
   recommend.
7. **dnd-kit.** Install `@dnd-kit/core`, `@dnd-kit/sortable` and `@dnd-kit/utilities` (pre-approved
   in web_architecture §2; loaded only with the dialog). Confirm, since it is the first new web
   dependency since W1.
8. **Folder.** Put Explore's pure helpers and hooks in `features/activities/` (Explore only lists
   activities and edits category pins, both already there) rather than a new `features/explore/`.
   I recommend `features/activities/`.
9. **Order with the fonts task.** PLAN.md lists the system CJK fonts task before T-W2.04; you named
   T-W2.04 as next. I will swap them in PLAN.md (T-W2.04, then the fonts task, then T-W2.05) unless
   you want the fonts task first.

## Owner answers (2026-12-16)

1. "All" tab first, labelled "All", never "For you". Explore records no recommendation impressions
   and sends no recommendation events.
2. `cat` is the category code. An unpinned code shows as a temporary fourth tab, not saved. An
   unknown code falls back to All and is removed from the URL.
3. Area: read-only chip from the URL's `area`, else the home area, else "All areas". The picker
   stays in T-W2.05.
4. Presets only (Any time, Today, This weekend, Next 7 days) as `from`/`to` days in the URL, always
   in Asia/Kuala_Lumpur, never the browser zone. "This weekend" is the coming Saturday 00:00 to
   Sunday 23:59; on Saturday or Sunday it starts today. Tests cover the edges.
5. Show hosted and joined activities with a small "Hosting" or "Joined" tag; no other participants.
6. Pins are saved for real; For You follows. Rules are the API's; report them, add none.
7. No dnd-kit: Move up and Move down buttons.
8. `features/activities/`.
9. Order: T-W2.04, then the Noto removal, then T-W2.05. T-W2.06 is marked done in the closing
   commit.

## Decision and progress log

- 2026-12-16: plan written from main 93a416f, nothing built.
- 2026-12-16: built. Decisions inside the approved scope:
  - `area` in the URL is a region id (as planned); an unknown one leaves the URL and the home area
    applies at once, so no request carries it. Same for an unknown `cat` (All) and a bad price or
    day range.
  - Days that match no preset (an old shared link) still filter; no preset shows as pressed.
  - "Joined" means a confirmed place; offered and waitlisted get no tag. Roles for the list come
    from `useViewerRoles` in `useViewerRole.ts` (one upcoming-RSVPs request, up to 100).
  - "Clear filters" clears When, Price and the URL area; the category tab stays.
  - The dialog opens without a Radix trigger, so focus is returned to `+` by hand.
- Checks: 449 web unit tests, 95 Playwright tests (10 new for Explore, axe at 375, 768 and 1440 in
  light and dark, dialog open), the W2 exit against the real API with demo data, initial JS
  211.18 kB gzip (209.32 before; Explore chunk 3.32 kB, dialog 1.64 kB).
