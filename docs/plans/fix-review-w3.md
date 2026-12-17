# W3 review fixes

Status: in review. Owner approved all five implementation items, keyed replay semantics and migration 0021.
Base: main `32c7aaf` after PR #14. Branch: `fix/review-w3`.
Order: after T-W3.02 and before Categories, levels and pins.

## Goal

End access when an offer expires, isolate private Web cache data by account, recover a lost create
response by idempotency key, publish the actual API error contract, and enforce the locked Ruff
formatter in CI. Carry the other review findings into the existing roadmap tasks.

## Milestones

1. **Offer access.** Define one live membership predicate in the RSVP module: confirmed, or offered
   with `offer_expires_at > now()`. Use it through the existing hooks for activity detail, lists,
   recommendation projections, venue suggestions and explicit venue IDs on create and edit. Use it
   on the legacy WebSocket at connection and during access rechecks. Hosts and venue creators retain
   their existing access paths. Confirmed-only payment instructions retain their current rule.
   Seat counts, expiry processing and promotion still follow the allocation state machine.
   Test a future, expired and exactly-at-deadline offer with the worker held idle, alongside
   confirmed, waitlisted and unrelated users. Cover cached recommendation projection as well as
   venue writes and live WebSocket revocation. T-W4.02 must reuse the predicate.

2. **Web account changes.** Add the account ID to private query keys and scope their invalidation.
   Inventory activities, recommendations, RSVPs, venues, settings and category preferences.
   Use one transition path for sign-in, sign-out, password reset and a changed session identity.
   Cancel old private requests, clear their cache entries and hide private routes until the new
   session is known. Broadcast a session-change signal without credentials, profile data or venue
   details. Recheck the session on another tab before its private queries resume. Preserve the
   existing cookie, CSRF and refresh-lock flow and the current sign-out draft cleanup.
   Playwright will use two pages in one browser context with A as a member and B as a visitor.
   Assert that both pages hide A's address, Maps link, payment note and RSVP data during transition
   and after B signs in, including with a delayed response from A.

3. **Create idempotency.** Add an optional `Idempotency-Key` header to `POST /activities`.
   Web always sends it. Use an additive Alembic revision for a nullable create key and normalized
   payload fingerprint on the activity, with uniqueness by organiser and key. Keep the mapping
   for the lifetime of the activity. A matching replay returns the same activity ID, including
   after publish. Reject the same key with a different payload with `422 VALIDATION_FAILED`, as
   with existing RSVP idempotency conflicts. Creation and key persistence share a transaction.
   Existing Android callers can omit the header. In the browser, persist one key and the original
   request for a submitted draft before sending, and use the existing Web Locks support to
   coordinate the shared draft across tabs. An unsent draft or an existing saved server ID still
   resumes. An old pending draft with neither an ID nor a key is ambiguous. Keep its form values,
   show that the original submission cannot be recovered automatically, and require an explicit
   new submission. Remove title-based recovery. Test lost responses, independent same-title
   drafts, concurrent same-key creation in PostgreSQL and two browser tabs sharing one draft.

4. **Contract and CI.** Declare the error envelopes and actual status codes on the affected
   activity and venue routes. Verify hidden and missing venue IDs still use the same 404 response.
   Regenerate OpenAPI and the shared client, and assert responses and the optional header in the
   generated contract. Use Ruff 0.17.6. In `backend/pyproject.toml`, exclude only the already
   merged migration revisions 0001 through 0020 from formatting. Keep migration lint checks and
   include revision 0021 onward in format checks. Format the remaining flagged files and add
   `ruff format --check` to foundation CI. Verify that the merged migration files have no diff.

5. **Roadmap and delivery.** Put the following acceptance changes in one separate documentation
   commit limited to `docs/plans/web-roadmap.md` and `PLAN.md`. Record this task before Categories,
   levels and pins. Include this ExecPlan with the implementation work.

   | Review item | Acceptance |
   | --- | --- |
   | 1 | T-W4.02 reuses live membership, including at the offer deadline before the worker runs. |
   | 2 | T-W7.02 revokes access to all private interfaces immediately after account disablement or deletion. Test already issued tokens. |
   | 3 | T-W3.03 decides address and access in one database snapshot before enabling venue changes. Test with two connections. |
   | 5 | T-W8.08 only accepts configured approved consent versions and defines when capture can resume after withdrawal. |
   | 6 | T-W3.04 tests access via UUID and slug, RSVP and invite redemption before enabling restricted visibility. |
   | 7–9 | T-W8.01 validates eligibility before logging a served card, pairs impressions by activity ID, retries failed departure events within the same session, and defines direct versus inferred attribution and valid sources. T-W3.05 marks the share entry as `share_link`. |
   | 10 | T-W3.03 converges schedule versions and tests verification, cancellation and finalisation competing on real PostgreSQL. T-W8.02 uses authoritative labels and excludes host seats and `unknown` from supervised samples. |
   | 11, 16 | T-W8.06 verifies indexes and queue costs at pilot scale, and rehearses recovery with same-name venues owned by different users. |
   | 13 | T-W7.05 checks Uvicorn, WebSocket and proxy logs, including path handling and the IP retention policy. |
   | 14 | T-W8.07 covers publishing, cookie and CSRF integration, offer expiry, cross-tab account changes and attendance verification on the real stack. |

## Validation and handoff

- [x] PostgreSQL upgrade on an empty database and on one at revision 0020 with existing activities.
- [x] Focused permission, idempotency, migration and contract tests, then full backend tests.
- [x] Ruff lint and format checks, mypy, module import checks, and clean contract regeneration.
- [x] Web lint, types, unit tests, two-tab Playwright scenarios and production build.
- [x] Initial JS measured 221.36 kB gzip against a 250 kB budget. Screenshots are outside Git.
- [x] Confirm the roadmap commit contains only the two requested documents.
- [x] Provide a PR description for `fix/review-w3` into `main`, without a Co-Authored-By trailer.

## Decision log

- Owner assigned review findings 1, 4, 12 and 15 and approved adding a CI formatter check.
- Account disablement, concurrent address snapshots and consent version rules have their own
  scheduled acceptance changes.
- Owner approved the create-replay policy: activity-lifetime key, 422 for a mismatched payload, and explicit
  handling of older local attempts whose original request has no recoverable identifier.

## Browser regression follow-up

- An early full run had seven failures. The account-switch test timed out while relying on a
  browser history traversal and the stale cache window to trigger the old request. The current
  test loads a different activity by link and waits for the intercepted request. Three failures
  were incorrect literal assertions after a Windows encoding round trip changed the two middle
  dots and the ellipsis.
- The unverified visitor's verify link stayed on the activity URL. The 768 px login audit lost
  its execution context during navigation. That run overlapped with source edits and used a
  watched development server. The exact interruption for the verify link was not retained.
  Playwright now owns an unwatched test server, and the verify test checks the scoped link
  destination and the heading after navigation.
- The 375 px sign-in errors audit rejected with AbortError because the animation wait required
  each captured animation to finish. The wait now checks for running finite animations, including
  when a transition is replaced or cancelled. The offer countdown test advances a browser clock.
- Ran only those seven cases with one worker, `--repeat-each=20` and `--retries=0`.
  Each passed 20/20. The test-only follow-up measured 221.37 kB gzip, compared with 221.36 kB
  before the follow-up and 221.03 kB on main.
