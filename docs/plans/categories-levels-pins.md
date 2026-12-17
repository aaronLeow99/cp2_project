# Categories, levels and pins

Status: review.
Base: main `1ae998f` after PR #15. Branch: `web/categories-levels-pins`.

## Goal

One category preferences dialog from Explore and For You. It shows every active category.
A signed-in user can add an interest with a level from 1 to 5, change the level, remove an
interest, and order one to three pins drawn from their interests. Onboarding keeps its 1 to 5
interest limit. Non-pinned Explore links continue to open a temporary tab.

## Decisions

- Keep at least one interest and one pin. The final pin control is disabled with an explanation.
- Active legacy pins with no interest show a missing level. Saving drops unresolved pins and
  names them in a toast. Choosing a level keeps the pin in its current order. Inactive categories
  stay hidden.
- Add `PUT /users/me/categories`. It validates distinct active interests, levels 1 to 5,
  and one to three distinct ordered pins that are in the interests. Keep both legacy Android
  writes unchanged. Reuse the current tables.
- The UTF-8 gate is a separately approved commit in the same branch.

## Milestones

1. The activities service checks the active catalogue in the transaction. The users service
   locks the account and replaces both user-owned lists. Regenerate OpenAPI and the shared client.
2. Reuse one lazy-loaded dialog on Explore and For You. Keep keyboard ordering and focus restoration.
   Pending edits stay in the dialog across a failed save.
3. Refresh account queries on save and signal other tabs to refetch. The ranking input hash already
   covers levels and ordered pins, so a changed selection produces a fresh snapshot for a
   consented user. Preserve the consent gate for a user whose research consent is absent.

## Validation

- PostgreSQL integration tests exercise invalid subsets, duplicate and inactive categories,
  level and list bounds, rejection without partial writes, more than five interests, and
  simultaneous replacements for one account.
- For You integration tests exercise snapshot reuse and a fresh request after save with and
  without research consent.
- Web and browser tests exercise keyboard order, the final pin, legacy pins, errors, cancelling
  edits, and two tabs saving different draft values and converging on the same result.
- Keep dialog open, missing level, and error screenshots outside Git at 375, 768, and 1440 px
  in light and dark. Run axe on the dialog and check the 250 kB initial JS gzip budget.

## Results

- 350 backend tests passed with PostgreSQL integration required. Ruff, mypy and import-linter clean.
- 533 Vitest tests and 149 Playwright tests passed. The regular Playwright run omits 224
  opt-in cases. OpenAPI and the generated client reproduce byte-for-byte.
- Initial JS is 222.59 kB gzip against the 250 kB budget (main was 221.37 kB). The dialog
  loads in a separate 2.54 kB gzip chunk.
