# W6 exit plan

The owner approved this plan. The base is main merge `c7d018f` (PR #52).
[Main CI](https://github.com/aaronLeow99/cp2_project/actions/runs/50631297144) is green.

## Goal and scope

Verify the W6 badges, profile and history journeys against the shipped stack. Follow
[the W5 exit method](w5-exit.md), [the W6 roadmap](web-roadmap.md)
and [ADR 0023](../adr/0023-profile-media-authorization.md). Re-run the
W3 core loop, W4 chat and polls, W5 notifications and calendar, and W6 in twelve independent
runs. Keep T-W6.05 in Backlog and leave attendance-rate rendering pending D-09. The offline
research plan follows review and merge of the W6 exit PR.

## Environment and fixtures

- Reuse `frontend/web/playwright.real.config.ts` and `tests/e2e/w3_fixtures.py`. Start FastAPI,
  PostgreSQL with PostGIS and btree_gist, Redis, Mailpit with relay off, and the web app. Use real
  browser sessions, CSRF, WebSockets and SMTP. Use synthetic accounts and venues.
- Add an allowlisted `gatherx_w6_exit_*` database name to the loopback fixture guard if needed.
  Migrate a fresh database per invocation. Isolate Redis traffic, local media storage and Mailpit
  recipients per run. Limit fixture writes to setup, applying the W3 pattern for ends-at timing,
  older labels and controlled history data. Use app requests for actions under test.
- Keep Celery and Beat out of the run. After the verification HTTP response, check the committed
  `attendance.verified` outbox row. Invoke the real `drain_badges` and `drain_badge_notices`
  worker functions, then do W5's `drain-outbox` so the normal notification WebSocket event can
  reach the browser. Drain email delivery with the existing real adapter when checking Mailpit.
  Confirm all due work for the scenario has drained. Leave the badge event payloads on their dedicated drains.

## Journeys and assertions

1. **Live badge.** A host confirms attendance in Manage for an eligible participant crossing
   the first-attendance threshold. Give the host their own seat and use an account with no
   prior badge to make the negative assertion meaningful. Verify the outbox event, ledger,
   one award and one in-app `badge_awarded` notification for the participant. Check the open
   inbox and bell without refreshing and the earned badge on the participant's profile.
   Check no award or badge notice for the host, and no badge message in Mailpit. After a
   real attendance correction, drain again. The ledger follows the corrected result and
   the existing badge and notification remain unique. A further drain creates no duplicates.
2. **Silent backfill.** Use separate synthetic accounts with qualifying historical
   verification and no award. Execute the existing `backfill_badges.py` CLI twice with the
   guarded disposable database. The first run must add the expected badge with the original
   verification timestamp. The second must add zero badges. Compare normalized ledger and
   award rows across both runs. Check there are no new badge notice events, inbox additions or
   Mailpit messages after the verification and sign-in mail already in the baseline. If a
   verification event is already queued for the historical fixture, deliver it after the second
   run and assert it has no new side effects.
3. **Profile and avatar access.** Crop and upload a synthetic avatar through the browser and
   change visibility in Settings. Use separate self, shared-activity, signed-in stranger
   and anonymous contexts. In each context assert the profile, stats, history, badges and
   direct avatar response. Verify the same API and profile-page missing result for denied access
   and a nonexistent username, and the same 404 for denied and absent avatars.

   | Visibility | Self | Shared member | Stranger | Signed out |
   | --- | --- | --- | --- | --- |
   | `everyone` | Full own data | Public subset | Public subset | Public subset |
   | `members` | Full own data | Public subset | 404 | 404 |
   | `private` | Full own data | 404 | 404 | 404 |

   The public history subset is ended public activities hosted or verified attended by the
   subject, with no attendance outcome. Compute outsider stats from publicly visible,
   ended, verified attendances. Include a public hosted entry, a public verified attendance,
   verified unlisted and invite-only attendances, and negative examples for no-show and
   unknown. Assert precise heatmap and category counts for self and permitted outsiders.
   The public profile never exposes attendance rate and the UI hides it in all contexts.
   Groups remains self-only. Save a viewer's ETag when access is allowed. An authorized
   request with that ETag receives a 304 and `Cache-Control: private, no-cache`. After the
   owner switches to private, send the same conditional request from the previously
   authorized viewer and require 404. The owner still gets 304 for the unchanged file.
4. **Private host name.** An Explore card shows neither the real name nor a placeholder,
   regardless of the host's visibility. Verify this on an upcoming public activity before
   and after setting its host's profile to private. The stranger's activity detail uses the
   placeholder. Send a message as the host and verify that the actual activity chat shows
   the host's real sender name to a confirmed participant who cannot open the private profile.
5. **History and repeating actions.** Check the Hosting tab, upcoming before past, and
   the `/hosted` redirect. Check Join again selects the source category and area in both
   the Explore URL and actual list requests. Clear the test draft between the two repeat cases.
   Check Host again opens a fresh editable draft with an owned venue by ID, keeps date,
   time and payment details blank, and allows
   a venue change. Also create a past activity using a venue the user can use after
   joining another host but does not own. Check that the default venue list includes it,
   `owned_only=true` excludes it and the repeat draft leaves the venue blank. Keep the
   existing missing-venue browser regression for a source venue absent from the returned
   list.

## Owner decision on Explore

The previous draft asked for an Explore card placeholder. The owner corrected that
requirement. The card omits host identity for all activities, so a placeholder shown only
for a hidden host would flag their privacy setting. Keep the card as shipped. T-W6.01 still
returns the placeholder and the `organiser_hidden` flag in the API for the stranger.

## Repetition, report and cleanup

- Build the W6 journey in `frontend/web/e2e-real/w6-profile-badges.spec.ts`. Run the existing
  W3, W4 and W5 specs and the new W6 spec, each three consecutive times with a single worker
  and zero retries on the final commit. Start from a freshly migrated database each time.
  Repeat all twelve runs after a fix. Run the repository lint, type checks, generated-client
  check and standard tests, and capture the production static-entry JS size against PR #52
  and the W5 baseline. Apply the 225 kB reminder to the static entry.
- Report the commit, commands, test counts, wall times, sanitized evidence for delivery and
  access decisions, and final CI. Keep any traces and review screenshots in the ignored
  `frontend/web/screenshots/` directory. Open the W6 exit PR for owner review.
- Drop isolated databases, close fixture API and browser processes, clean the W6 test
  media and Redis resources, and run `docker compose stop`. Keep the research datasets
  outside this work. Produce the separate Phase 6 plan after the exit PR merges.

From a shell with the fixture API's disposable database, Redis, media and SMTP environment,
run each command on a separately migrated database. The mail reader must point at local
Mailpit. The web server starts from the Playwright configuration.

```sh
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w3-core-loop.spec.ts
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w4-chat-polls.spec.ts
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w5-notifications.spec.ts
pnpm --filter web exec playwright test --config playwright.real.config.ts --workers=1 --retries=0 e2e-real/w6-profile-badges.spec.ts
```

## As run

The twelve runs used `81b874e` on Windows with Python 3.14.6, Node 26.14.0,
pnpm 12.25.1 and Playwright Chromium 1.65.2. FastAPI and the Vite server started
afresh for each suite invocation. Each run used a newly migrated PostgreSQL
database, a distinct logical DB on a dedicated Redis instance, a disposable
media directory and unique Mailpit recipients. Mailpit relay was off. The tested
code and fixtures are unchanged by the documentation update that records these
results.

| Run | W3, 1 test | W4, 1 test | W5, 5 tests | W6, 5 tests |
| --- | ---: | ---: | ---: | ---: |
| 1 | 29.0 s | 78.7 s | 218.7 s | 111.0 s |
| 2 | 28.1 s | 79.3 s | 217.1 s | 137.3 s |
| 3 | 28.2 s | 79.1 s | 216.0 s | 126.5 s |

All 36 tests passed across 12 invocations with a single worker and zero retries.
The Playwright commands took 22 min 29 s total, excluding database and API setup.
The four normalized W5 records and the five normalized W6 records matched across
their respective three runs.

- The live run recorded one badge and one in-app notice for the participant, no
  badge for the host seat and no badge email. Correcting attendance removed the
  ledger row and kept the award and notice. A further drain found no badge work.
- The backfill added one badge, then zero, with the original verified timestamp
  and identical final award and ledger rows. No additional mail or notice arrived.
- The visibility matrix allowed 4, 2 and 1 viewer roles respectively. The self
  stats counted 3 verified attendances and the public subset counted 1. Avatar
  revalidation returned 304 before revocation, 404 to the revoked viewer and
  304 to the owner with the same ETag.
- Explore omitted the host text in both visibility states. The stranger's
  activity detail showed the placeholder and a confirmed member read the host's
  real sender name in chat. The private profile remained unavailable to the member.
- History placed upcoming hosted activities first. Join again selected the
  original category and area. Host again prefilled the owned venue only, allowed
  a venue change and left payment fields blank for both drafts.

The production static entry measured 209,845 bytes (209.84 kB gzip), a 0-byte
change from PR #52 and 27.24 kB below the W5 exit baseline. The OpenAPI and
generated client were regenerated with an empty diff. Local logs and traces
are under the ignored `frontend/web/screenshots/w6-exit/` directory.
