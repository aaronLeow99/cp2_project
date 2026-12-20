# T-W6.04 History

## Goal and context

Give signed-in users a History page for past participation and a Hosting tab for managing
their activities. Follow the History sample's month groups and the existing refined-mono
controls. Start implementation from green `main` after the translation split (PR #50) merges.

## Owner decisions

- Hosting moves to `/history?filter=hosting`. Existing `/hosted` links redirect to that tab,
  including links back from activity management. Keep the host list's coverage and management
  links so active activities and drafts stay reachable. Put activities that have yet to start
  first, even when the earlier activities span several result pages.
- Join again opens Explore with the old activity's category and area selected. The user
  chooses a new activity and uses its normal RSVP flow.
- Settings > Dashboard is cancelled. The owner's profile Groups, Calendar and For You already
  cover upcoming activities. History covers the past. The attendance rate belongs on the
  owner's profile once D-09 is confirmed.

## Milestones and validation

- [x] Add the lazy History route and wire the shell navigation. Start with the signed-in user's
  paged profile history and the existing account-scoped hosted query. Group dates by month in
  Malaysia and keep the selected tab in the URL. Verify direct links, browser Back, the old URL,
  loading, empty and error states, and a later page. Use the self view's outcome to distinguish
  hosted entries. Keep the existing profile history behaviour for other viewers.
- [x] Connect Join again to the existing Explore category and region filters. Use the permitted
  activity detail's area ID or a unique area name match in the current region catalogue when
  the detail is unavailable. Verify both filters and a controlled error for unresolved values.
- [x] Connect Host again to Create. Confirm host access through the existing activity response,
  use the existing account-scoped draft, and prefill a small set of activity fields. Start with
  title, category, description and the original visibility. Require a fresh time and review of
  the venue and payment details. A fresh draft starts with an empty guest list. Preserve an
  existing draft unless the user confirms replacement and keep a pending submission intact.
  Verify private sources, account switches, and the ordinary review and publish flow.
- [x] Verify en, zh-CN and ms in the web key checks, with ms strings added to `review.json`.
  Check keyboard, axe, light and dark, and screenshot the History, Hosting and prefilled draft
  flows at mobile and desktop widths. Measure the static entry and route gzip, report the
  change from the translation split and from W5, and flag an entry above 225 kB gzip.
- [ ] Update PLAN.md, push and open the T-W6.04 PR. Wait for green CI and stop local containers.

The current APIs provide the signed-in profile history cursor, the caller's hosted activities,
category codes, and activity detail access. If implementing the filter or fresh draft needs a
public API change or behaviour beyond these decisions, record the gap and ask before changing it.

## Verification results

- The static entry measured 209.74 kB gzip, up 85 bytes from PR #50 and down 27.34 kB from W5
  (computed from the unrounded bytes). The History route measured 2.37 kB gzip. The Create
  route measured 4.75 kB gzip and continues to load on demand.
- Six focused Chromium cases passed, including Malaysia month boundaries, cursor pagination,
  the legacy host route and production CSP. The three-language Vitest suite passed 644 tests.
- Local screenshots are under the git-ignored `frontend/web/screenshots/t-w6.04/` directory.
  Twelve images cover participation, hosting and the prefilled Create draft in zh-CN and ms
  at 390 px and 1440 px.
