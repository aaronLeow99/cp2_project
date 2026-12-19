# W5 exit plan

Proposed for owner approval.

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
record a different decision and need a documentation follow-up.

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
reported the endpoints in the [W5.03 Web job](https://github.com/aaronLeow99/cp2_project/actions/runs/50469686303/job/155727643350)
and the [W5.04 Web job](https://github.com/aaronLeow99/cp2_project/actions/runs/50477197676/job/155751148085).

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
