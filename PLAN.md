# PLAN.md

GatherX's active status board. Start with Current focus, then read the sections or linked plans
for the named task. Use the archive on demand. Update status and the session log at task end.

## Rules

- One web or backend task `in_progress` at a time. Research SIDE may hold one more
  `in_progress` task. Status: `todo`, `in_progress`, `blocked`, `review`, `done`, `deferred`, `frozen`.
- Web tasks `T-Wx.yy`: scope and acceptance in `docs/plans/web-roadmap.md`; status here only.
- Other tasks `T-x.yy`: one line each below; details in their ExecPlan when linked.
- Design changes never happen here: ADR first, then `system_design.md`. `§n` = system_design section.
- ExecPlan required for `execplan: yes` tasks (AGENTS.md section 3).
- Keep up to three recent session entries here and move older entries to `docs/plan_history.md`.
- Move closed task entries to the archive after confirming their status. A pending review,
  blocker, or follow-up stays on this board with a link to its details.
- Static entry JS gzip: 225 kB warning, 250 kB hard limit (`frontend/web/scripts/check-bundle.mjs`).
  Report first-usable route totals for reference. If W6 work resumes, report its static entry delta
  and cumulative change from the W5 baseline (237.08 kB is the historical W5 figure from before the
  i18n split; the split, PR #50, brought the entry to 209.66 kB).
- Screenshots: English only, untracked under `frontend/web/screenshots/` and
  `frontend/mobile/screenshots/`; zh-CN and ms are checked by tests (AGENTS.md section 10).
- The web is the baseline: the app follows it (owner, 2026-12-21). Do not change the web's behaviour,
  UI or code unless truly necessary; when it is, report the reason and the change first and wait for
  the owner's approval. When the app and the web disagree, change the app, never the web. The A1.01
  move of `time.ts` and `format.ts` into `frontend/shared` (web output and size unchanged) is
  accepted; ask first for any similar change.

## Current focus

- Research: [T-6.08 offline recommendation replay](docs/plans/t-6.08.md) is done (PR #64). Offline
  RQ1 favours weighted + MMR over both baselines (D-26, D-27).
- Phase 7 and pilot-only W8 work are paused pending testers and ethics confirmation (D-25).
  W7 and the remaining W8 work stay on the [Web track](#web-track).
- A1 plan approved (D-28, D-29). A1.00 (#67, #68), A1.01 (#70) and A1.02 (#71) are merged.
  Development uses the `Pixel_8_Pro` emulator; the Reno 13 is checked once after deployment (D-29,
  amended). A1.03 (discover and activity) is partly built on `a1/a1.03-discover-activity` (the shell
  and most of A1.03a) and is paused while the owner's batch of 2026-12-22 runs, one PR at a time:
  this docs sync, ADR 0026 (one user type, 12 broad categories, levels, removing badges), removing
  roles, removing badges, then the plans for the category replacement and for levels. After that,
  A1 runs continuously from A1.03 to A1.08, with no W7 task in between (owner, 2026-12-21; D-25).
  Each A1 PR carries English emulator screenshots (light and dark) and a note comparing each screen
  with its web page; zh-CN and ms are checked by tests (AGENTS.md section 10). After A1 come the
  pre-deploy security tasks (the security part of T-W7.05 and T-W7.02's immediate token
  revocation), then the deployment.
- Putting the backend online for testers: D-04 decided (Azure for Students VM, student domain,
  Cloudflare). [Deployment plan](docs/plans/deploy-azure.md) written, plan only; owner questions in
  its section 11. Order (owner, 2026-12-21): A1.01 to A1.08, then the pre-deploy security tasks, then deploy,
  release APK, the owner's Reno 13 check, testers. Decisions are in its section 11.
- Last measured static entry: 209.86 kB gzip (A1.02 local build; the same with the old `time.ts` back in
  place, so moving it to `frontend/shared` changed nothing).

## Archive

Use [completed Web work](docs/plan_history.md#completed-web-work-through-w6),
[closed research tasks](docs/plan_history.md#closed-phase-6-research-tasks),
[full decision records](docs/plan_history.md#decision-records-from-planmd) or
[older sessions](docs/plan_history.md#older-session-log) when you need a historical detail.

## Decisions

| ID | Decision | Status |
|---|---|---|
| D-01 | RQ2 x RQ3 2x2 factorial randomisation (§14) | confirmed with the supervisor (T-0.01, owner-marked done) |
| D-02 | Attendance labels with `unknown` and organiser verification (§7.3) | confirmed with the supervisor (T-0.01, owner-marked done) |
| D-03 | Pilot framed as feasibility study; effect sizes with CIs (§14.4) | confirmed with the supervisor (T-0.01, owner-marked done) |
| D-04 | Hosting for the short tester round: an Azure for Students Linux VM (USD 100 credit, no card), a free GitHub Student Pack domain, Cloudflare DNS and proxy (Full strict, origin certificate) and Docker Compose; one week to one month, then the whole resource group is deleted. Tunnels (Cloudflare, Tailscale) and Oracle are not used; no `cloudflared` or Tailscale. Only the deploy half of T-W8.06 is brought forward and it does not depend on CI; no research data is collected during the test; the owner confirms the ethics question with the supervisor ([options](docs/plans/backend-hosting-options.md), [deployment plan](docs/plans/deploy-azure.md)) | accepted 2026-12-21 (owner); production hosting for the pilot decided later |
| D-05 | Ethics approval route and timeline | pending |
| D-06 | Offline primary metrics: RQ1 NDCG@10, RQ2 Brier score, RQ3 absolute ΔF = F_snake − F_algorithm. RQ3 percentage improvement is secondary (§14.3) | offline confirmed 2026-12-21; online primary metrics deferred with the pilot (D-25) |
| D-07 | Web first. Rebuild Android from the finished web (ADR 0010). | accepted 2026-12-10; the freeze ends for planning only under D-25 |
| D-08 | Share previews hide addresses, coordinates, payment notes, participants, chat and cancellation reasons (INV-20) | default, confirm with supervisor |
| D-09 | Owner-only attendance rate = verified attended / (verified attended + verified absent), with “Insufficient records” below three eligible verifications. Cancelled activities, waitlist and unaccepted offers, pre-start cancellations, unverified outcomes and activities still underway are excluded. Internal Beta-Binomial reliability is separate. Count participant cancellations in the last two hours before start as a separate point-in-time RQ2 feature from existing timestamps (§§7.3, 12.2, 12.3) | confirmed 2026-12-21 |
| D-10 | Fees are information only; no payment processing | default, confirm with supervisor |
| D-11 | Python 3.14 and uv (R01). | accepted |
| D-12 | Hosting is per activity and belongs to its creator. No separate organiser account role or UI. Every signed-in user can create and join activities. | accepted 2026-12-10; code in T-W3.01 |
| D-13 | Web and mobile share one lockfile and have separate verification. Mobile dependency changes require owner approval. A1 is planning only under D-25. | accepted 2026-12-10 |
| D-14 | Black, white and off-white with GatherX wordmark, semantic status colors and labeled categories. Cover tints are low-saturation. | accepted 2026-12-10; colour values await owner review on `/dev/ui` (T-W1.09) |
| D-15 | Attendance badges, gear checklist and group polls (ADR 0011, system_design 3.1). Badges count only host-verified attendance (total 1, 5, 10, 25, 50; per category 5, 20), awarded once by a database key through an outbox event, with an in-app notice; never read the experiment arm; on for everyone from the first pilot day, same in both arms. Hosts get in-app reminders to verify (at the end, and 4 h before the deadline if anyone is pending), same in both arms. Gear checklist: personal and shared items, members only. Polls: single choice chat messages, changeable vote until the deadline. INV-19 and INV-22 amended, INV-26 to INV-28 | accepted 2026-12-10 (owner); research conditions to confirm with the supervisor with D-01 to D-03 |
| D-16 | Web forms use React Hook Form and reusable Zod schemas in `frontend/shared/schemas`. | accepted 2026-12-11 (owner) |
| D-17 | Follow system design §5.3 and the import-linter contracts for module boundaries. | accepted 2026-12-11 (owner) |
| D-18 | Regions owns read-only reference data. Other modules use `regions.service` (ADR 0012). | accepted 2026-12-11 (owner) |
| D-19 | For You v0 and RQ1 logging (ADR 0014, system_design 3.4): default pins = the first 3 onboarding interests, pilot categories first, then catalogue order; 1 to 3 explicit pins. Each request stores its candidates (up to 200, total kept), point-in-time features, v0 score and rank, `ranker_version` and config hash. No runtime join attribution: `recommend` never observes RSVPs; W8 attributes joins offline from timestamps and the T-W3.02 RSVP `source`. Research consent withdrawal deletes the user's recommendation data; exports pseudonymised. No randomised exposure until decided with the supervisor | accepted 2026-12-11 (owner); randomisation pending supervisor |
| D-20 | Non-members get null venue address and area centroid coordinates. Hosts, confirmed participants and active offers get venue data (ADR 0013). | accepted 2026-12-11 (owner, option (a)) |
| D-21 | RSVP locks activity first, then sorted users, with one deadlock retry. Snapshot storage requires active consent and matching snapshots may be reused for ten minutes. Mail has its own queue (ADR 0015). | accepted 2026-12-13 (owner) |
| D-22 | RQ3 production uses snake-start local search. Report v1/v2 as measured. GA is a comparison method. Memetic GA is declined. E-RQ3 compares snake and local search as an exploratory trial. Offline benchmarks supply the primary evidence. | confirmed 2026-12-21 |
| D-23 | RQ2 evidence: Kaggle model comparison, GatherX synthetic T-24h/T-2h workflow checks, and a preliminary GatherX pilot. Report domain shift and scope Kaggle results to appointments. | confirmed 2026-12-21 |
| D-24 | RQ2 production risk (§12, ADR 0024): Beta-Binomial reliability uses a prior of ten virtual appointments centered on the GatherX training-period no-show rate. W8 uses its posterior attendance probabilities for group shortfall risk and individual intervention thresholds such as p < 0.70. LR, LightGBM and CatBoost remain comparison methods. Report all results as measured | confirmed 2026-12-21 |
| D-25 | Phase adjustment: the online pilot (Phase 7) is paused until the owner finds testers and confirms the ethics requirements. The pilot-only parts of W8 wait for that: experiment arms, interventions, the research consent flow and research exports; so do D-06's online primary metrics. The rest of W8 (admin, production deployment) keeps its place. Offline research continues. Android (A1) is unfrozen: its plan comes first, and A1 runs continuously (A1.01 to A1.08), no longer alternating with W7 (amended 2026-12-21: after A1 come the pre-deploy security tasks, the security part of T-W7.05 and T-W7.02's immediate token revocation, then the deployment); each PR is merged before the next one opens | accepted 2026-12-21 (owner); order amended 2026-12-21 |
| D-26 | T-6.08 offline RQ1 replay ([plan](docs/plans/t-6.08.md)): label = confirmed RSVP within 24 h of the request and before the start, verified attendance as a supplementary analysis; popularity = non-host members confirmed at the request; separate simulator with three seeds of 600 users, 600 activities and 120 days, split 60/20/20 by date; user choices come from independently generated latent preferences, which limits what the replay can show; §11 weights and MMR λ fixed, only the normalisation rules chosen on development and validation, test evaluated once. Two simulator constants set from development support counts and rules at the edge of the grid (urgency horizon 168 h) were accepted without further adjustment | accepted 2026-12-21 (owner); results published 2026-12-21 (PR #64) |
| D-27 | T-W8.01 during the pilot pause: weighted + MMR still replaces the v0 ranker for everyone, with no experiment arm; recommendation logging continues as usual. Reason: offline RQ1 (D-26) gave weighted + MMR about +0.2 NDCG@10 over both baselines (chronological 0.265, popularity 0.279, weighted + MMR 0.478), category coverage 0.81 to 0.98 and list diversity 0.841 to 0.883, at a cost of 0.03 NDCG@10 against plain weighted. These are simulated-world results ([limits](docs/plans/t-6.08.md)) | accepted 2026-12-21 (owner) |
| D-28 | A1 plan decisions ([plan](docs/plans/a1.md)): ADR 0025 (Android unfrozen) and the AGENTS.md edit allowing `frontend/mobile/` work are written in A1.00. `/ws-tickets` accepts a Bearer token and records the ticket's origin (cookie or Bearer); `/ws/me` skips the Origin check only for Bearer tickets, and cookie tickets are checked as before; tests cover a missing or wrong Origin on a cookie ticket, a Bearer ticket without Origin, and no reuse across origins; A1.08 removes `/ws/activities/{id}` and updates Known issues. Push uses Expo Push with FCM, approved in principle; the Expo account and Firebase steps are written at A1.06 | accepted 2026-12-21 (owner) |
| D-29 | A1 plan decisions, second round ([plan](docs/plans/a1.md) sections 8 and 9): emulator Pixel 8 Pro on API 36; Android Studio's JDK 25 first, JDK 21 only if the first build rejects it, set in the terminal only (JDK 17 in the end, a1.md section 10); the section 6 dependencies approved (with `expo-localization` and `eslint-config-expo`; no `expo-camera`, no `jest-expo` or `@testing-library/react-native`; `eas-cli@28.5.0` through `pnpm dlx`); no `frontend/shared/queries`, pure helpers move to `frontend/shared` on first use with the web switching and tests; push text in en, zh-CN and ms by the user's language with nothing identifiable, detail shown in the app, backend tests; order A1.00, A1.01, then alternate with W7 (superseded 2026-12-21: A1.01 to A1.08 continuously, see D-25); `gatherx://` and the browser for email links until D-04; sideloaded locally built release APK with the key outside the repository; devices (item 10, amended 2026-12-21): development and automated checks on the `Pixel_8_Pro` emulator, driven by the agent from the command line, with screenshots per A1 PR in a git-ignored folder (English only from 2026-12-22, zh-CN and ms checked by tests, AGENTS.md section 10); the OPPO Reno 13 only for one final compatibility check after the backend is online, the owner sideloading the release APK as a tester without USB debugging, together with the ColorOS background and power-saving push tests; the USB steps are a fallback; the W4 mobile-web chat check is replaced by the in-app chat check in A1.05; the release-key backup is a password-manager passphrase plus one encrypted cloud copy and one offline USB copy, with a restore test; path-length errors (item 11, amended 2026-12-21) answered by an Expo config plugin that moves CMake staging directories to `C:\cp2\.cxx` on local Windows builds, not the registry (the `mklink /J` junction did not work) | accepted 2026-12-21 (owner); items 10 and 11 amended 2026-12-21; item 10 screenshots amended 2026-12-22 |

## Known issues

- Closed (D-27): during the pilot pause T-W8.01 still replaces the v0 ranker with weighted + MMR
  for everyone, with no experiment arm. Recommendation logging continues. The pilot-only part of
  T-W8.01 (experiments module) waits for the pilot.

- Line endings: the repository has no `.gitattributes`, and on Windows (`core.autocrlf=true`) the
  LF/CRLF difference makes files such as `docs/api/openapi.json` and
  `frontend/shared/api-client/src/generated/schema.ts` show as modified after `gen-client` although
  their content is unchanged. Do not commit them for that reason. Plan: after A1 is done, add a
  `.gitattributes` that stores text as LF consistently, as one separate PR (check the Windows-only
  scripts for CRLF needs first; the UTF-8 encoding gate does not depend on line endings).

- Temporary Actions quota exception: the 3,000 monthly Pro minutes are exhausted
  until January 1, 2027. The owner may merge any PR after full local verification.
  Every PR description lists executed commands and results for full backend tests,
  import-linter, Ruff, mypy, Web lint, typecheck, unit tests, build, size, full
  `pnpm --filter web e2e`, and affected W3–W6 real-stack journeys.
  Follow-up: after the reset, dispatch full CI on `main` with `workflow_dispatch`.
  Remove this rule here and in `AGENTS.md` after that run passes.

- When upgrading Sonner from 2.0.8, check whether it still injects styles at runtime, whether
  the patch is still needed, and whether it applies to the new version. Rerun the production
  CSP tests, including the styled toast check.
- The invitation Playwright cases (`e2e/invites.spec.ts:235`, seen at 375 light, 768 dark and
  1440 light) can exhaust their 30-second timeout when run with high local concurrency. CI has
  not reproduced it. Investigate the root cause if it occurs in CI.
- `e2e/chat.spec.ts:827` ("at the deadline the card reads the room again and closes") sets the poll
  deadline 2.5 s after building its data; under local load (8 workers plus a running emulator, 2026-12-21)
  the page rendered after the deadline, so `Closes ...` was never visible. It failed in 3 of 5 runs
  with 8 workers (the first full suite and 2 of 3 isolated repeats), passed 5 of 5 with one worker,
  and passed in the second full suite. Timing in the test, not an app fault. Widen its window if it
  fails in CI.
- The Playwright activity-page case for switching accounts across tabs hit an empty JSON
  response on the first local run for PR #62. The case and full suite passed on rerun.
  Investigate its root cause if it recurs. Keep the existing retry settings.
- Until T-W8.07 adds the real-stack workflow to CI, rerun the [W3 real-stack journey](docs/plans/t-w3.06.md#run-the-local-browser-exit)
  locally for every PR that changes RSVP, waitlisting, sharing or attendance, and record the
  result in the PR description.

- W3 review follow-ups still open: immediate token revocation for disabled or deleted accounts
  (T-W7.02), and server-approved research consent versions (T-W8.08). The other findings are assigned in the
  web roadmap's task acceptance criteria.

- W4 wrap-up: the mobile-web chat check is replaced by the in-app chat check in A1.05 on the
  emulator (owner, 2026-12-21; [checklist](docs/plans/t-w4.04.md#w4-wrap-up-on-android)). Mobile-web
  keyboard behaviour is unverified: check it in a phone browser once a deployment with HTTPS exists.
  Finding (2026-12-21): Android Chrome 133 refuses the `__Host-gatherx-csrf` cookie on
  `http://localhost` (`InvalidPrefix`), so the web cannot sign in on a phone over plain localhost
  (a1.md section 10).
- Venue IDs are creator-specific (T-W3.01). If research or reporting needs to group records for
  the same physical place, evaluate area plus normalized venue name; T-W3.01 does not merge them.

- On Windows, diagnose stale mypy results with `mypy --no-incremental --cache-dir=nul`.
- Windows command equivalents are in AGENTS.md §5. Backend integration pytest needs
  migrated PostgreSQL and Redis plus `GATHERX_RUN_INTEGRATION=1`. CI also requires
  `GATHERX_REQUIRE_INTEGRATION=1` to fail on skipped integration tests.
- Local uv uses the project venv. Any repo-wide line-ending normalization belongs in a
  separate change after checking Windows scripts.
- Real-device checks wait for the final check after deployment (D-29 item 10): the owner installs the release APK on the OPPO Reno 13 without USB debugging. Push behaviour under ColorOS background-kill and power saving cannot be verified on an emulator; its cases are in `docs/plans/a1.md` sections 3 and 4.
- Android non-members (D-20, ADR 0013): the venue address is empty and directions point to the
  area centre, not the venue. Handled in the Android rebuild (A1).
- Open audit R06: research protocol details (T-0.05).
- T-W0.02 audit questions (`docs/plans/t-w0.02.md` §9) still open: Q6 10 error codes outside
  §9.2, Q7 §7.5 wording.
- Deferred from T-W0.06 (owner, 2026-12-10), each with its owning task:
  - The frozen Android app uses `/ws/activities/{id}` and its per-connection idle checks
    (`docs/agent-audit.md` #8). That route checks access separately from `/ws/me`. Apply and
    test changes to authorization rules on both routes. Remove the legacy route or consolidate
    it into `/ws/me` when A1 rebuilds Android.
  - Review every SQL string built with an f-string; move any outside input to bind parameters:
    **T-W7.05** hardening audit.
- Web ESLint is pinned to 9.39.5 until `eslint-plugin-jsx-a11y` supports ESLint 10.
  New entries on the web lint `LEGACY` exemption list need owner approval.
- Migration 0011 (T-W0.05) must run with the Celery worker and Beat stopped: it may cancel a
  duplicate `processing` task. Reminder push keys now end in `:v{rsvp_version}`, so a reminder
  in flight across the deploy can be pushed twice (accepted, §10.2).
- Owner review of the monochrome token values on `/dev/ui` is still pending (D-14).
  The [archived token review checklist](docs/plan_history.md#archived-plan-notes)
  lists the specific palettes and contrast targets.
- Design follow-up (D-14): widen the 80 px rail if the 14 px wordmark reads too small.
  Keep the original prototype reference PNGs untracked.

- T-W1.08 limits: CSS menu animation restarts if interrupted. Glass contrast was checked
  against the page background. The sign-in QR target `/download/` needs T-W8.06.
- i18n: the human review of zh-CN and ms, arranged by the owner before deployment (T-W7.04), is
  pending. New zh-CN and ms text is marked in `frontend/shared/i18n/review.json` (AGENTS.md
  section 10). Tests and `/dev/ui` are the permanent hard-coded UI text exemptions.
- No Nginx config in the repo yet: production must serve `index.html` for unknown paths (SPA
  fallback) or routes such as `/login` and `/status` 404 on reload. Vite dev already does.
  T-W8.06 also forwards `/share/` to the API and verifies a real share preview.
- T-W8.02 still owns `cancelled_after_start` research extraction and the exclusion of host removals.

## Later (after the web and the app are done)

- Sentry (error tracking), Prometheus and Grafana (CPU, memory, API metrics). Use their built-in
  dashboards; do not build a custom dashboard.

## Web track

Scope and acceptance are in the [web roadmap](docs/plans/web-roadmap.md).

```
W7 security     T-W7.01 todo | T-W7.02 todo | T-W7.03 todo | T-W7.04 todo | T-W7.05 todo | T-W7.06 todo (P2, optional)
W8 research     T-W8.01 todo | T-W8.02 todo | T-W8.03 todo | T-W8.04 todo | T-W8.05 todo | T-W8.06 blocked (RQ1 exploration and T-W8.08) | T-W8.07 todo (before T-W8.06) | T-W8.08 blocked (ethics-approved text)
A1 Android      A1.00 done (#67, #68; docs/plans/a1.md, D-28, D-29) | A1.01 done (#70, docs/plans/a1.01.md) | A1.02 done (#71, docs/plans/a1.02.md) | A1.03 in progress, paused for the 2026-12-22 batch (shell and most of A1.03a on `a1/a1.03-discover-activity`) | A1.04 to A1.08 continuously after A1.03, then T-W7.05 security part and T-W7.02 revocation, then deploy (D-25)
W8 pilot parts  paused (D-25): experiment arms, interventions, research consent, research exports
```

Backlog (owner, 2026-12-16: not scheduled before T-W2.05)

- T-W6.05 profile sharing: deferred by the owner. It is outside the research scope. Offline
  research takes priority.

- Optional Refined Mono polish at the end if time allows: C01 (desktop sign-in brand card)
  and C11 (first-screen review action on desktop Create).

- Account data export and deletion. Likely required by PDPA and the ethics approval; design together with the research consent flow (T-W8.08). Owner to confirm with supervisor whether it is needed before the pilot.

- Use my location (moved out of T-W2.05, owner Q4, 2026-12-16): todo. Browser geolocation,
  coordinates rounded to about 1 km before they are sent, raw coordinates never stored (INV-16),
  area centroid when the user denies location. Note: this involves location data and must be
  written into the ethics application; it touches the decision to have no maps or coordinates and
  needs to be reassessed first.

- Inactive categories: todo. Must be done before any category is set inactive (for example,
  limiting the pilot to the 3 pilot categories).
  - An inactive category cannot be used for a new activity or pinned (pins: done in T-W2.04).
    Today `POST /activities` checks only that the category exists, not that it is active.
  - Pins of an inactive category are ignored in recommendation candidates, For You sections and
    Explore tabs. When every pin is inactive, the user is treated as new and gets the default pins.
  - Existing activities in an inactive category stay listed, and their cards still show the
    category name. Today `GET /categories` returns active categories only, so the web cannot name
    an inactive one: the API has to expose it (for example the category on the activity, or
    inactive categories in the list with their flag).
  - The recommendation candidate rule changes: bump the ranker version or record the change, and
    say which in the PR.
  - Owner, 2026-12-22: re-evaluate this item, together with audit findings 1 and 2 (the active
    check on create and inactive categories in `GET /categories`), once the old categories are
    deleted; close it then, with the reason, if it is no longer needed.

- Deferred audit findings (owner, 2026-12-22; audit of the finished web):
  - T-W4.05: a vote can remain if a poll closes between the member losing their seat and the
    worker running. A fix needs the seat-end time in `rsvp.updated`.
  - Poll code still uses `activities.gear_activity` and `rsvp.gear_seats` for shared member
    checks. Rename when working on those APIs.
  - Session refresh runs only in browsers with the Web Locks API (`frontend/web/src/lib/api.ts`);
    elsewhere the session ends when the access token expires. Handle with the T-W7 security tasks.
  - Browser APIs in non-DOM logic: the lint rule covers only `features/*/api.ts`, time, format and
    schemas; `viewerOf` sits in `useViewerRole.ts` and the impression `EventQueue` with its
    `document` and `window` listeners in `useImpressions.ts`. The first time the app needs them, one
    separate PR moves the pure functions to `frontend/shared` with no behaviour change and widens
    the lint coverage.
  - The SPA fallback for production stays with T-W8.06 (Known issues, "No Nginx config").

## Backend, research and app tasks

Phase 0 Design freeze
- T-0.02 ERD `docs/architecture/erd.md` (§6, §8): todo
- T-0.03 state machines `docs/architecture/state_machines.md` (§7): todo
- T-0.04 API contract `docs/api/endpoints.md`, `websocket.md` (§9): todo
- T-0.05 research protocols `research/protocols/` (§11 to §14): todo (human-led); must state the
  common conditions of §14.3 (badges, verification reminders, ADR 0011)
- T-0.06 ADRs 0001 to 0009 (§2.3): todo

Phase 1 Foundation: T-1.08 mobile skeleton frozen (device install deferred).

Phase 2 Auth and users
- T-2.01 auth module: review
- T-2.02 users module: review (category lookup brought forward)
- T-2.03 web auth (cookies, CSRF, single-flight refresh): review
- T-2.04 mobile auth: frozen (runtime checks deferred)

Phase 3 Activities
- T-3.02 activity API ([plan](docs/plans/t-3.02.md)): review
- T-3.04 mobile discovery: frozen

Phase 4 RSVP and waitlist ([plan](docs/plans/phase-4-rsvp.md), [T-4.02](docs/plans/t-4.02.md))
- T-4.01 rsvps, history, EXCLUDE (migration 0005): review
- T-4.02 state machine and lock protocol: review
- T-4.03 concurrency tests INV-01 to INV-05: review
- T-4.04 outbox, dispatcher, Celery, leases: review
- T-4.05 offer expiry, capacity and time changes: review
- T-4.06 web roster: review; mobile RSVP: frozen

Phase 5 Attendance and notifications
- T-5.01 notifications + Expo push (simulated provider): review; push delivery frozen
- T-5.02 standard T-24h and T-2h reminders: review
- T-5.03 QR and GPS check-in: deferred; web QR in T-W8.03
- T-5.04 attendance labels and verification (migration 0009): review
- T-5.05 WebSocket hub `/ws/activities/{id}`: review

Phase 6 Research offline (SIDE)
- T-6.01 synthetic generator ([plan](docs/plans/t-6.01.md)): done (used by T-6.03 to T-6.08)
- T-6.04 prior-strength sensitivity ([appendix](docs/plans/t-6.04-followup.md#appendix-sensitivity-to-prior-strength)): done, merged in PR #63
- T-6.08 recommendation scoring, MMR, offline harness ([plan](docs/plans/t-6.08.md)): done, merged in PR #64 (D-26)

Phase 7 Research online: paused (D-25); delivered through W8 (T-7.01 to T-7.07) once resumed.
Phase 8 Product: T-8.02 and T-8.03 via T-W8.05; T-8.04 SHAP (P1) todo.
Phase 9 Release: T-9.01 to T-9.04 via T-W8.06; T-9.05 APK via A1 (unfrozen, D-25; signed release APK in A1.08).
Phase 10 Pilot and thesis: human-led.

## Session log (up to 3)

```
date       | task    | result                                                          | next
2026-12-21 | Docs: owner rules | PR #69 merged. New rules: the web is the baseline and the app follows it (AGENTS.md section 7); A1 runs continuously, then the pre-deploy security tasks, then deploy (D-25, D-29, roadmap). Recorded the nine deploy decisions in docs/plans/deploy-azure.md section 11 (Namecheap .me with auto-renew off, Brevo, VM always on, 443 only from Cloudflare with an origin certificate, no backups). | Push A1.01 and open its PR; then A1.02 (auth and onboarding)
2026-12-22 | A1.02 | Sign in, register, forgot password, verify banner and onboarding on the shared Zod schemas (react-hook-form, `@hookform/resolvers`, `zod`); `Stack.Protected` gate (signed out to sign-in, no username to onboarding); `Select`, `Chip`, `CheckRow`, `FormTextField`; `Screen` avoids the keyboard. Node tests 31. Emulator run in en, zh-CN and ms, light and dark (frontend/mobile/screenshots/a1.02). Full local gate green: pytest 705, web unit 647, e2e 301 passed, entry 209.86 kB gzip, no web file changed. | PR after #70 merges; then A1.03
2026-12-22 | Docs: facts sync | README, AGENTS.md and PLAN.md corrected against the code: Android rebuild status, RQ1 to RQ3 online versus planned, fees as information only, the real settings sections, Nginx and online prediction and grouping marked planned, repository map, ADR range, system_design v3.20, D-14 before D-15. English-only screenshot rule (AGENTS.md section 10); bundle wording (225 kB warning, 250 kB limit); deferred audit findings in the Backlog; a1.md lists the checks owed when A1.03 resumes. zh-CN and ms screenshots deleted locally (untracked). | PR; then ADR 0026
```
