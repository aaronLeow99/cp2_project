# T-W2.07 Hardening

## Goal and context

Harden the W2 baseline before T-W2.06. Start from main merge `7b85d9e`, where foundation and web CI passed. Keep Android contracts additive and use ADR 0015 before editing the frozen design.

## Milestones

- [x] Document lock order L1 and table ownership. Lock the activity first, then acquire all required RSVP advisory locks in ascending signed key order. Retry a PostgreSQL deadlock once and make the attendance list a plain read. Verify lock order, the promotion race, rollback on retry and existing RSVP invariants on PostgreSQL.
- [x] Verify outbox leases on both queues. Route email to its own Celery queue on the existing worker, kick after the token transaction commits and keep Beat as fallback. Add one outbox writer for new code. Verify dispatch with a push backlog, kick failure and stale leases.
- [x] Serve recommendations to all eligible users and store research data only with active consent. Serialize withdrawal against snapshot writes. Add migration 0017 and 10-minute reuse for the same parameters and eligible served activities. Verify no-consent, concurrency, expiry, invalidation and batching on PostgreSQL.
- [x] Clean up tokens seven days after expiry, terminal infrastructure rows after 30 days and expired RSVP receipts in one daily job. Verify batching, repeat runs, retention and preservation of research and attendance data.
- [x] Return venue `location_precision` and isolate rendering failures to the For You recommendations section. Verify generated OpenAPI, existing web entry points, component tests, Playwright and screenshots at 375 and 1440 px in light and dark.
- [x] Update dependent roadmap acceptance and PLAN. Run backend lint and tests, web lint, types, tests, build, bundle budget and e2e. Prepare the task PR for the owner's merge after CI.

## Decisions

- 2026-12-13: Owner approved L1, one deadlock retry, O1 consent, migration 0017, and the single-worker email queue. The separate earlier deadlock fix is superseded.
- 2026-12-13: The research consent flow follows ethics approval and blocks T-W8.06. T-W3.02 permits a nullable impression ID. T-W4.02 payloads never contain exact addresses or coordinates. Existing outbox SQL producers move in T-W7.05.
- 2026-12-13: Main CI verified green. Started the approved plan in the independent checkout.

## Verification

- PostgreSQL integrations on a throwaway database applied migrations through 0017. 293 tests
  and 17 subtests passed, including the legacy snapshot upgrade and downgrade.
- Three INV-03 tests ran 50 times each with four CPU load processes. All 150 executions passed.
- Ruff, mypy, all six import contracts, web and frozen-mobile typechecks, web lint and
  regenerated OpenAPI and client checks passed. Web had 377 component tests and 73 Playwright
  passes. The 102 existing opt-in screenshot cases were skipped in the standard run.
- For You error-state screenshots at 375 and 1440 px in light and dark passed axe. Initial JS
  is 207.03 kB gzip.
- Existing failed work rows use their last recorded eligibility time for retention. New failed
  work rows record their failure time. RSVP idempotency receipts expire after seven days.
- Main CI for PR #4 exposed a timing race in Retry after a malformed recommendation response.
  Delaying React Query observer notifications reproduced the failure locally. After the fix,
  377 Web tests passed and initial JS measured 207.04 kB gzip against the 250 kB budget.
