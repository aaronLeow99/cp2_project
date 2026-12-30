# W5 exit plan

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Approved by the owner on 2026-12-19 for the Zod move and the journeys. Journeys 1 to 5 ran in the
W5 exit PR; journey 6 (the calendar cross-check) was asked for in the owner's exit request and was
left out of that PR by mistake, so it ran in a follow-up (see "Journey 6" under As run).
The results are in [As run](#as-run).

## Environment and reuse

- Extend `frontend/web/e2e-real/w5-notifications.spec.ts` and retain its existing offer pop-up
  case. Use `frontend/web/playwright.real.config.ts` against the real FastAPI, PostgreSQL,
  Redis and Mailpit. Use browser cookies, CSRF, the real WebSocket and SMTP transport.
- Reuse the W3 and W4 fixture pattern in `tests/e2e/w3_fixtures.py`. Add W5's disposable
  `gatherx_w5_exit_*` prefix to the loopback database guard if the fixture needs it. Run
  migrations with PostGIS and btree_gist, keep Mailpit relay off, and use unique synthetic
  recipients. Scope mailbox reads to those recipients. Isolate Redis traffic from other
  runs. Close browser contexts and drop each disposable database in teardown.
- Keep Celery and Beat out of the deterministic test run. Drain committed outbox work to
  quiescence as W4 does. Drain scheduled jobs with the actual scheduler dispatcher and
  deliver notification mail through `drain_notifications` and the real SMTP adapter. The
  existing `drain-email` fixture sends auth mail. Use a clock scoped to the fixture
  subprocess for scheduled claims and reminder eligibility. Leave persisted due dates intact
  so the test can verify them. Keep the API and event consumers real.

## Journeys and assertions

1. **Join and inspect both emails.** A host publishes a future activity with a waitlist and a
   synthetic venue address. Two participants save zh-CN and ms respectively and confirm seats.
   Read both raw MIME messages from Mailpit. Check recipient, translated subject and body,
   activity timing, title and slug link. Parse the `text/calendar` attachment with UTF-8
   line unfolding and verify the UID, original SEQUENCE, DTSTART and DTEND. Check the mail
   text, links and calendar fields for the absence of the fixture address and coordinates,
   and assert the allowed iCalendar fields.
2. **Reschedule reminders and the calendar.** Pick user offsets before editing and read the
   original T-24h, T-2h and user reminder due times and keys from PostgreSQL. Start at least
   30 hours ahead, then move the event at least 48 hours later through the host's edit UI so
   all old reminder windows precede the new ones.
   Verify that the old tasks are cancelled and the new keys use the new schedule version
   and exact new UTC deadlines. Drain past the former deadlines and assert no old reminder
   email or in-app row. Drain at the new thresholds and verify one delivery per kind and
   chosen offset. Compare the schedule-change email attachment with the original. Its UID
   is unchanged, its SEQUENCE increases, and its DTSTART and DTEND use the new time.
3. **Verify email opt-out with a separate booking.** Turn off email in Settings before joining
   another activity. Complete both the confirmation and selected reminder drains. Verify
   the two optional emails are absent from Mailpit after draining, their email rows record
   `email_opt_out`, and their in-app rows still appear. Check the critical channels with the
   switch still off. Cover standard T-24h and T-2h reminders, time and venue changes, host
   removal, activity cancellation, and the waitlist offer in step 4. Use distinct bookings
   for removal and cancellation so ending one booking cannot invalidate the other.
4. **Accept from the actual offer email.** Turn off email for the waitlisted participant,
   free a seat through the UI, and verify the critical offer still arrives in Mailpit. Enable
   email again in the participant's original session. Open the literal `?offer=1` link
   in a fresh signed-out context. Verify sign-in preserves the link and returns to the offer
   card. Verify the RSVP remains offered until Accept is clicked, then assert the confirmed
   booking through the real API and page. Drain and verify the subsequent confirmation with
   its `.ics` in Mailpit. Retain the existing in-app pop-up case.
5. **Prove live update and reconnect.** Wait for the real `/ws/me` socket and the initial
   notification count before generating an event. Assert the bell and open notification
   center update after the outbox drain without a reload, using W4's one-second live budget.
   Disconnect the browser while generating a different notification, observe the real socket
   reconnect, and assert that the missing row and unread count are recovered once without a
   page refresh. Compare unread state to the API.
6. **Cross-check the calendar.** Open the calendar on the new date in a browser with a
   non-Malaysian time zone. Verify the eligible participant and host see the scheduled
   activity at the updated Malaysia time. Download the actual `.ics` and compare the UID,
   SEQUENCE, UTC times, title, slug URL and field allowlist against the update email. Ignore
   DTSTAMP for comparisons across requests. Check that an unrelated user cannot export it.

## Owner decision

On 2026-12-19 the owner chose the current behavior for exit acceptance. Accepting a live
waitlist offer sends an optional booking confirmation when email is enabled. This agrees
with `notifications/rules.py` and its unit test. ADR 0022 and the earlier W5.01 owner note
said otherwise; the W5 exit PR corrected both (ADR 0022, "Revision").

## Repeatability and exit evidence

Run the W3 core loop, W4 chat and polls, and the complete W5 notification suite, each three
consecutive times on the final candidate. Use a single worker, zero retries and a freshly
migrated disposable database for each invocation. Run all nine invocations after the last
fix. Keep per-suite pass counts, wall times, failing traces if any,
and a sanitized comparison of mail kinds, UTC deadlines, UID and SEQUENCE. Record the tested
commit and environment. Publish results only after the runs.

```sh
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w3-core-loop.spec.ts
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w4-chat-polls.spec.ts
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w5-notifications.spec.ts
```

## Initial JavaScript analysis

The measured initial bundle increased by 4.61 kB gzip, from 236.15 kB at the W5.03 baseline
to 240.76 kB at T-W5.04. It has 9.24 kB of headroom against the 250 kB cap.

| Build | Initial JS gzip | Increase |
| --- | ---: | ---: |
| W5.03 baseline `74212df` / PR #38 | 236.15 kB | |
| Calendar feature `52c73e4` | 237.06 kB | 0.91 kB |
| Standalone Sonner patch `603d218` | 237.09 kB | 0.03 kB |
| Primary-route CSP checks and Web Zod config `6307ddc` | 240.76 kB | 3.67 kB |

The intermediate rows are local measurements from the W5.04 builds. GitHub Actions
reported the endpoints in the W5.03 Web job
and the W5.04 Web job.

An in-memory Rollup module comparison locates the calendar increase in the three eagerly
registered `calendar.json` files, the i18n resource index, route registration and a few
shared API and shell lines. It attributes about 3.3 kB of pre-minification rendered output
to shared i18n. Zod's `zod/v4/core/util.js` and `core.js` account for about 33.5 kB of
pre-minification rendered output newly reachable from `main.tsx`. Gzip applies to each
whole chunk. The calendar runtime, including `temporal-polyfill`, stays in the
84.61 kB gzip calendar route chunk. The Sonner JS chunk decreased from 10.38 to 7.30 kB
gzip and loads a 3.02 kB gzip stylesheet separately after entry.

Recommended order for separately approved analysis or implementation:

1. Move the Zod CSP configuration to a bootstrap imported before the first form schema on
   each route that uses it. Preserve the meaning of the current parser configuration and
   run the eight-page production CSP suite. The current entry-cost comparison is about
   3.7 kB gzip. Measure the result on cold login and protected routes as well.
2. Load route-specific translation namespaces and non-selected locale assets on demand.
   Start with the calendar namespace, then look at larger activity, chat and settings
   namespaces. Keep first-paint shell copy, language switching and direct links covered.
3. Evaluate lazy entry points for the signed-in `AppShell` and `ForYouRoute`. In-memory
   simulations moved about 32.3 and 22.3 kB gzip respectively out of initial static JS.
   These estimates describe the entry graph. The signed-in home immediately needs both
   features. Compare the bytes actually fetched and LCP on cold `/login`, `/` and
   `/calendar` before adopting either change. Deferred account menus and mobile drawers
   are narrower shell candidates. The date-fns locale data can follow the locale split.

The W5 exit validates the current budget and route loading. Evaluate any bundle change in a
separate task.

## As run

Tested commit `d993adb` (Zod move `adacfd8`, ADR 0022 revision `66aaa0b`, W5 exit specs and
fixtures `d993adb`). No product code changed in the exit; the runs only follow the Zod move.
Environment: Windows 11, Node 26.14, Python 3.14.6, Playwright 1.65.2 (Chromium), Docker Compose
PostGIS, Redis and Mailpit (relay off), one Uvicorn process on 127.0.0.1:8000, Vite on
localhost:5173, no Celery or Beat. Nine invocations, single worker, `--retries=0`, each on a freshly
migrated `gatherx_w5_exit_*` database with its own API process, run after the last code change.

| Round | W3 core loop | W4 chat and polls | W5 notifications (5 tests) |
| --- | --- | --- | --- |
| 1 | pass, 23 s | pass, 72 s | pass, 189 s |
| 2 | pass, 23 s | pass, 72 s | pass, 187 s |
| 3 | pass, 22 s | pass, 71 s | pass, 206 s |

No test failed or was retried after the last change. The `W5-RECORD` lines (mail kinds in order,
reminder deadlines as minutes before the start, UID kept, SEQUENCE 1 then 2, no calendar line over
75 octets, held rows and their reasons, unread count after the catch-up) are byte-identical in the
three W5 runs:

- Journeys 1 and 2: A (zh-CN) received `rsvp_confirmed`, `rsvp_changed`, `t24_standard`,
  `user_reminder:180`, `t2_standard`, `user_reminder:60`, in that order; B (ms) the confirmation, the
  change, T-24h and T-2h. The new deadlines were 1440, 180, 120 and 60 minutes before the start.
- Journey 3: with email off the changes, T-24h and T-2h arrived (four kinds, six mails with the
  removal and cancellation); three confirmations and the chosen reminder were held with
  `email_opt_out`.
- Journey 4: the offer email with email off, then the confirmation with `.ics` SEQUENCE 1 after Accept.
- Journey 5: the unread count after the catch-up was 3 and the page was never reloaded.

How the runs differ from the plan above:

- The fixture clock is two patches in the fixture process (the scheduler's claim time and the RSVP
  module's `now`), not a change to product code. Its `--at` drains also claim other activities'
  tasks in the same disposable database; no test reads them.
- A and B save their language after they have joined. The language changes the interface, and the
  email language is read when the mail is sent, so the emails still come out in zh-CN and ms.
- Journey 5 keeps the connection down for 35 seconds. Playwright's offline mode does not close an
  open WebSocket; the page notices through its heartbeat (a ping every 20 s, 8 s to answer), as in W4.
  The test asserts that the socket really closed before it goes back online.
- The venue address and the allowed iCalendar field names are checked on every mail; the check for
  coordinates is a pattern for decimals with four or more digits, since the form takes none.

### Initial JavaScript

| Build | Initial JS gzip |
| --- | ---: |
| T-W5.04 `6307ddc` and the W5.03 to W5.04 builds | 240.76 kB |
| W5 exit, Zod configured with the first form route (`adacfd8`) | 237.08 kB |

The saving is 3.68 kB; 12.92 kB of headroom remain against the 250 kB budget. Zod's setting now
lives in `src/lib/zod-config.ts`, loaded first by `src/lib/schemas.ts`, which is the only import
of `@gatherx/schemas` (an ESLint rule bans the direct import). The eight-page production CSP suite
passes; with the config import removed it reports violations and fails, so it guards the order.
Cold signed-out routes, JS fetched in full (gzip sum of every script requested, production build
served under the production CSP):

| Route (before sign-in) | Before | After |
| --- | ---: | ---: |
| `/login` (and `/`, which redirects to it) | 299.57 kB | 298.93 kB |
| `/create` | 308.75 kB | 308.11 kB |
| `/explore` | 305.49 kB | 304.85 kB |

The form page needs Zod, so these routes fetch it either way; the gain is on the first screen of
routes that need no schema. A signed-in cold `/` was not measured separately. Route and locale
translation loading was not done (PLAN.md todo, only past 245 kB); `AppShell` and `ForYouRoute`
were not split.

### Journey 6 (follow-up)

Added to the reschedule test as steps 6b and 6c, after the change emails and before the
reminder drains. The host (English) and A (the saved zh-CN interface) each open a fresh browser set
to New York time, sign in through the redirect and open the calendar week of the new date:

- The activity shows once, at 10:00 on the new date (Malaysia time, whatever the browser's zone);
  when the old date falls in another week, that week does not show it.
- The export group shows the title and 10:00 to 12:00. The `.ics` that "Download .ics" saves has
  the same UID, SEQUENCE (2), DTSTART, DTEND, SUMMARY and URL as the change email (DTSTAMP is
  ignored), only the allowed field names, no `LOCATION` or `GEO`, no venue address or coordinates,
  and no line over 75 octets.
- A person with no place in the activity gets 403 or 404 from `GET /activities/{slug}/ics` and no
  calendar text.
