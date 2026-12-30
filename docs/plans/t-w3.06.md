# T-W3.06 Core loop tests

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Status: review. Base: main `f743640` (PR #20). Branch: `web/t-w3.06`.

## Goal and current coverage

Close authorization and end-to-end gaps in the W3 create, book and share loop. Use the
approved matrix in T-W3.04 and ADRs 0017 and 0018, including INV-20 and INV-26.
PostgreSQL tests already cover live and expired offers, UUID/slug access, venue access,
concurrent joins and promotion, invitation redemption races, attendance versions and share
projections. Web specs already cover create, RSVP, invitations, management and signup from a
share with API fixtures. Start with a route-to-test inventory and add cases for uncovered
behavior.

## Implementation plan

1. **API authorization matrix.** Inventory methods added or changed in W3, then map their
   allowed and denied cases to existing tests or new parametrized integration cases. Group
   coverage by create/publish/edit/cancel and visibility, venue suggestion and explicit IDs,
   personal/own/cross-account RSVPs and waitlist offers, roster and attendance, invite
   management and redemption, and public share HTML/preview/click. Include W3 account
   preferences and session boundaries where changed. Verify private channels already
   affected by W3, including the legacy activity WebSocket's live seat rule.
   - Use signed-out, unverified, unrelated signed-in, waitlisted, live offered, expired
     offered, confirmed, former participant and host actors, and verify admin/researcher
     accounts have no implicit host or member privilege on participant endpoints.
   - For hidden activities compare the real error envelope with a missing reference, allowing
     for per-request IDs. Verify 403 for visible host-only routes where specified. See
     T-W3.04 for visibility and expiry rules and the existing contracts for RSVP ownership.
     Send valid headers and payloads so an early validation error cannot mask the policy.
   - Assert protected fields on response surfaces and assert no mutation on denied writes.
     In particular, token and waitlist access never reveal precise addresses, expired offers
     end access before the worker acts, and the host is excluded from attendance verification.
   - Reuse fixtures and assertions in `tests/backend/integration/test_activities_api.py`,
     `test_activity_read_api.py`, `test_rsvp_transactions.py`, `test_rsvp_page_api.py` and
     `tests/backend/concurrency/test_rsvp.py`. Add a focused matrix test file if it keeps the
     policy cases easier to scan.

2. **Browser exit.** Add a local real-stack Playwright journey using a disposable PostgreSQL
   database, Redis, the API and Mailpit, with isolated browser contexts for each account.
   Use the documented Vite share proxy and the real registration and email verification
   paths. Retain the existing fixture-backed CI coverage and add focused fixture-backed
   regressions for gaps that can run in that job.
   - Host publishes a paid two-seat activity with the host occupying one seat. A takes the
     second, B waitlists, A withdraws, and B accepts the promoted seat. Inspect role visibility
     and exact-address access at each step.
   - Host increases capacity to three after B accepts. A signed-out recipient opens the actual
     share URL, sees the safe preview, registers, verifies through Mailpit, onboards and books
     the new seat. Verify the join body uses `share_link` with a null impression. Use a
     consented integration case for the stored source assertion.
   - Use the existing integration-test fixture pattern to put the test activity in its
     verification window and give B a check-in. Use the host's real UI to verify attendance,
     mark the new member absent and confirm the host is excluded. Keep the test deterministic
     with API/UI conditions and fixture time, without wall-clock waits.
   - T-W3.07 owns the gear checklist exit segment. T-W8.03 owns the Web QR check-in journey.
     T-W8.07 owns the permanent real-stack CI job.

3. **Verification and handoff.** Run full backend PostgreSQL tests, lint/types and import
   checks, generated client verification, Web unit and Chromium suites, and the local
   real-stack exit. Record the case groups and results in the PR and update PLAN.md.
   Keep the already requested T-W7.05 share-click rate-limit acceptance in its own
   docs-only commit. If the matrix contradicts approved behavior or exposes a missing
   product feature, surface the exact case before changing production code.

## Approved decisions

- Use the same paid activity for the whole journey. After B accepts the second place, the
  host increases capacity to three. A separate test starts with an existing waitlist and
  proves that capacity expansion holds the third place for it before a new arrival can join.
- Seed B's check-in only from the test fixture. Verify through the real host page that B is
  locked as present, a guest can be marked present and corrected to absent, and the host
  does not appear. The QR flow is T-W8.03 and the gear segment is T-W3.07.

## API coverage inventory

Paths below use the API's v1 prefix except for Open Graph and WebSocket. Test file names in
the table refer to tests/backend/integration/ unless noted.

| Surface | Coverage |
| --- | --- |
| POST /activities, PATCH /activities/{id}, POST publish and cancel | test_email_gate.py covers unverified bearer and Web sessions and a verified creator. test_activities_api.py covers ownership, account-scoped create, versions and host seats. In test_rsvp_transactions.py, test_w3_host_routes checks anonymous 401, visible non-host 403 and identical hidden/missing 404 on the versioned mutations. |
| GET /activities and /activities/{id or slug}, GET /recommendations | test_activity_read_api.py covers drafts, UUID/slug consistency, discovery and field redaction for visitors, waitlisted and expired offers, live offers, members and hosts. test_rsvp_transactions.py covers historical access and widening visibility. test_recommendations.py covers public-only discovery and INV-20 projections. |
| GET and POST /venues, explicit venue_id on activity create and edit | test_activities_api.py covers creator-scoped reuse, inaccessible IDs, hidden addresses and expired offers. test_rsvp.py in tests/backend/concurrency/ covers venue edit and seat access in one snapshot. |
| POST /activities/{id or slug}/rsvps, POST /rsvps/{id}/accept and cancel, GET /users/me/rsvps | test_email_gate.py covers email gating. test_rsvp_page_api.py covers viewer states, consent and attribution. test_rsvp_transactions.py now verifies that foreign mutations match missing IDs and leave the live offer intact. test_rsvp.py in tests/backend/concurrency/ covers duplicate joins, cancellation and FIFO promotion. |
| GET /activities/{id}/rsvps, POST /activities/{id}/rsvps/{id}/remove, GET and PUT /activities/{id}/attendance | test_rsvp_transactions.py covers own bookings, host roster privacy, host removal, attendance labels and the host exclusion. The new authorization matrix verifies deny responses and unchanged booking and attendance state. |
| GET and POST /activities/{id}/invites, DELETE /activities/{id}/invites/{invite_id}, POST /activities/{id or slug}/invites/redeem | test_rsvp_transactions.py covers one-time accounting, the UUID/slug and error matrix, invite privacy, owner actions and denied admin writes. Concurrent use and revoke are covered in tests/backend/concurrency/test_rsvp.py. |
| GET /share/activity/{slug}, GET and POST click under /api/v1/share/activity/{slug} | test_rsvp_page_api.py covers public and unlisted projections, generic Open Graph HTML, preview 404, and click aggregation. Share-click throttling remains T-W7.05. |
| GET and PUT /users/me/category-prefs, PUT /users/me/categories and /users/me/interests | test_category_prefs.py covers anonymous denial, account isolation and atomic save. test_web_auth.py covers CSRF and cookie boundaries. frontend/web/e2e/activity-page.spec.ts covers cross-tab account changes and an old private response arriving late. |
| Legacy /ws/activities/{id} | test_rsvp_transactions.py covers the handshake and live seat policy, including stale expired offers. The new multiplexed WebSocket remains T-W4.02. |

## Run the local browser exit

Use a disposable loopback PostgreSQL database named gatherx_w3_exit_*, with PostGIS and
btree_gist. Export the same DATABASE_URL, local REDIS_URL, JWT_SECRET,
WEB_ORIGIN=http://localhost:5173, and local Mailpit SMTP settings to the API and test
processes. Use MAILPIT_API_URL if its HTTP port is not 8025. The HTTP inbox must have
relay disabled. The test creates uniquely named synthetic accounts on each run.

```sh
uv run --project backend --locked alembic -c backend/alembic.ini upgrade head
uv run --project backend --locked uvicorn gatherx.main:app --host 127.0.0.1 --port 8000
```

In a second terminal with the same settings, start Playwright. Its config starts Vite and
uses the real API for the activity, registration and share paths. The test fixture invokes
the real email dispatcher once so Mailpit receives the verification link.

```sh
pnpm --filter web exec playwright test --config playwright.real.config.ts
```

## Checklist

- [x] Record the owner decisions and keep the T-W7.05 acceptance in its own commit.
- [x] Map existing W3 authorization coverage and test the gaps on PostgreSQL.
- [x] Run the continuous local browser exit and the separate waitlist priority regression.
- [ ] Owner review and merge after CI.
