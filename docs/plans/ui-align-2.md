# UI align 2

Status: in review. Base: main `e4271b7` (PR #24). Branch: `fix/ui-align-2`.

## Goal

Apply the seven approved Refined Mono findings using the GatherX layout and
visual tokens. The original comparison is the review reference. This task
runs before T-W4.04. C01 and C11 remain in the PLAN.md Backlog.

## C10 — Activity details

Files:
- `frontend/web/src/features/activities/components/ActivityDetails.tsx` for the
  cover, summary, details, host placement and matching loading skeleton.
- `frontend/web/src/features/activities/activity-facts.ts` for the minimum
  headcount display rule, and `frontend/web/src/routes/ActivityRoute.tsx` to
  refresh the display time at the start/end boundary.
- `frontend/shared/i18n/{en,zh-CN,ms}/activity.json` and
  `frontend/shared/i18n/review.json` for any new summary labels and plural forms.
- `frontend/web/src/routes/ActivityRoute.test.tsx` and
  `frontend/web/e2e/activity-page.spec.ts` for display, privacy and live data.

Use the dark brand-panel tokens and existing category icon and name for a
black cover with category artwork. Overlay the title and Malaysian calendar
date in the cover. Allow a long title to wrap in normal layout flow. Keep
the current share control available where the route already permits it.
Use contrast-safe styles in both themes.

Show these three cards on every loaded signed-in activity view, including
readable cancelled, ended and host draft views. Use the returned values and the existing lifecycle status badge. Show matching skeleton
shapes while loading.

| Card | Value and display condition |
|---|---|
| Time | Scheduled start in Malaysia time. Keep the full start/end interval in the details group, including both dates if it spans midnight. |
| Places | Confirmed count / maximum, including a confirmed host seat. A waitlist place or offer does not add to the confirmed numerator. |
| Price | Localized Free at zero or the formatted fee per person when paid. Payment instructions stay in the authorized details. |

Below the cards, show the existing minimum-headcount message while the activity
is published, the Malaysia start instant is still in the future and
`min_players - confirmed_count` is positive. Hide it at kickoff or when the
minimum is reached. Do the same for drafts, cancelled and ended activities.
The activity card and detail read the same API-confirmed count and capacity, including
any confirmed host place. Test both surfaces for the same activity. Reuse `moreNeeded`
for the existing minimum count calculation. Use a one-shot clock update
for the phase boundary. Continue using the T-W4.02 activity and invite query
keys and `useActivityRealtime`. A seat or activity invalidation updates the
existing view, including the count and warning. Revocation and cancellation
reset the private projection before refresh. Maintain the browser-focus REST
fallback. Test crossing the minimum in both directions after an authorized
event, cancellation, revocation and the start boundary.

At 390 px, stack the cover, one row of three cards, warning and grouped facts.
Allow the card text to wrap. Use one inline host row below the facts. Keep the existing measured RSVP bar. At 1024 px and above, span the cover and summary
across the two-column detail. Put the host first in the right column and keep
payment and waitlist information in their eligible sections. The location
projection remains server-owned. Exercise the member and visitor projections
for address, Maps and approximate area, plus the keyboard focus and mobile
bar clearance. Show counts without a participant roster.

## Shell and For You

- **C03 — Desktop account handle.** Update
  `frontend/web/src/app/layouts/AppShell.tsx` and
  `frontend/web/src/app/layouts/AppShell.test.tsx`. At 1440 px the sidebar
  trigger displays `@username` beneath the name. For a null or missing username, show
  only the display name. Retain the tablet avatar,
  desktop menu header and phone drawer's existing account information.
  Include a null username and a long handle in verification.
- **C05 — Create prompt.** Update `frontend/web/src/routes/ForYouRoute.tsx`
  and `frontend/web/e2e/for-you.spec.ts`. Add a desktop card beneath Your next
  games in the existing 1280 px and wider rail. Reuse `home:short.title` and
  `home:short.action` with a keyboard-accessible link to `/create`. Those
  title and action will render in en, zh-CN and ms. Keep both Malay keys in `review.json`. At 390 px users
  reach Create through the standard bottom bar. Test desktop navigation and
  the phone layout.

## Shared Explore and Search results

- **C07 — Desktop cards.** Update
  `frontend/web/src/features/activities/components/ActivityResults.tsx` and
  `frontend/web/e2e/explore.spec.ts`. Use a single shared browse grid for loaded
  cards and placeholders. At 390 px use two columns. At 1440 px use three
  wider, bounded columns. One or two results retain the same column width and
  align to the start. Confirm both Explore and Search with single and multiple
  results. The For You recommendations use their own grid.
- **C08 — Count summary.** Update the same `ActivityResults.tsx` and
  `frontend/web/e2e/explore.spec.ts`, plus
  `frontend/shared/i18n/{en,zh-CN,ms}/explore.json` and `review.json`.
  Put the count immediately above the cards at both widths. Publish it in a
  polite status region for pagination, then verify that Load more preserves
  focus. Count the rendered activities across the loaded pages. A remaining
  cursor means a partial count. A successful final page gives a complete
  count. A failed next page preserves the existing cards and partial summary.
  The existing first-load skeleton, initial error and empty message cover those
  states. Use the existing response cursor without any new count request.

| Locale | More pages, singular / plural | Complete, singular / plural |
|---|---|---|
| en | Showing {{count}} activity / Showing {{count}} activities | {{count}} activity / {{count}} activities |
| zh-CN | `已显示 {{count}} 场活动` | `共 {{count}} 场活动` |
| ms | Memaparkan {{count}} aktiviti | Jumlah {{count}} aktiviti |

Keep the locale key sets in sync. Put the added Malay count keys in
`frontend/shared/i18n/review.json`. Verify singular and plural for en,
post-pagination count changes, next-page errors, new filters, and both
non-English locales.

## Create and Settings

- **C12 — Skill range.** Update
  `frontend/web/src/features/create/components/CreateFields.tsx` and
  `CreatePage.tsx` in the same directory, with
  `frontend/web/src/routes/CreateRoute.test.tsx` and
  `frontend/web/e2e/create.spec.ts` for checks. Opt the create page into a
  two-column minimum/maximum row at 390 px. At 1440 px keep two columns
  in the form beside the preview. Both labels can wrap and retain their
  association with 44 px controls and validation messages. Check keyboard
  order and an invalid range with a long translation. The shared edit form
  keeps its current responsive layout.
- **C13 — Home area.** Update
  `frontend/web/src/features/settings/components/AccountSettings.tsx` and
  `frontend/web/e2e/settings.spec.ts`. At 390 px let the name and help text
  use the whole content row and put the existing Change control below it.
  At 1440 px keep the action beside the text. Preserve one keyboard trigger,
  sheet focus return, service validation and the saved status. Verify a
  long area label and the long help translations.

## Screenshots and checks

Capture the before images on exact main `e4271b7` and the after images on the
review head with the same Playwright fixture data, browser, language, viewport
and theme. For every item, provide side-by-side before/after pairs at 390 and
1440 CSS px in English, plus at least one zh-CN and one ms pair per item.
Use the same widths for the additional locales. Include the phone account
drawer for C03 and the phone For You view for C05 to document the expected
responsive scope. Include Explore and Search for the shared results. Include
a member and visitor for C10 and an extra dark pair with a long title.
Link the images from the PR and store them outside the repository. Use
synthetic identities and venues.

Run the relevant route unit tests, Playwright regression suite and axe for all
affected routes in light and dark at 390 and 1440. Exercise localized labels,
keyboard focus and horizontal overflow. Run lint, type checks, encoding and client regeneration. Rerun the W3 real-stack
journey for the activity route and record its result in the PR. Run the normal
CI jobs and `pnpm --filter web build` followed by `pnpm --filter web size`.
Report first-screen JS, require it to be strictly below **250 kB gzip** and
compare it with the main baseline of **228.99 kB gzip**. Verify activity details and the realtime client
remain lazy-loaded.

## Checklist

- [x] Get owner approval.
- [x] Capture the baseline and implement the approved changes.
- [x] Verify accessibility, screenshot pairs, live refresh and JS budget.
- [ ] Confirm both CI jobs on the review head.
