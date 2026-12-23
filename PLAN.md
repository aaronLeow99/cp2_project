# PLAN.md

GatherX's active status board. Start with Current focus, then read the sections or linked plans
for the named task. Use the archive on demand. Update status and the session log at task end.

## Rules

- One web or backend task `in_progress` at a time. Research SIDE may hold one more
  `in_progress` task. Status: `todo`, `in_progress`, `blocked`, `review`, `done`, `deferred`, `frozen`.
- Web tasks `T-Wx.yy`: scope and acceptance in `docs/plans/web-roadmap.md`; status here only.
- Other tasks `T-x.yy`: one line each below; details in their ExecPlan when linked.
- Design changes never happen here: ADR first, then `system_design.md`. `§n` = system_design section.
- ExecPlan required for `execplan: yes` tasks (AGENTS.md).
- Keep up to three recent session entries here and move older entries to `docs/plan_history.md`.
- Move closed task entries to the archive after confirming their status. A pending review,
  blocker, or follow-up stays on this board with a link to its details.
- Static entry JS gzip: 225 kB warning, 250 kB hard limit (`frontend/web/scripts/check-bundle.mjs`).
  Report first-usable route totals for reference. If W6 work resumes, report its static entry delta
  and cumulative change from the W5 baseline (237.08 kB is the historical W5 figure from before the
  i18n split; the split, PR #50, brought the entry to 209.66 kB).
- Screenshots and the web as the baseline: AGENTS.md. Screenshot folders (git-ignored):
  `frontend/web/screenshots/` and `frontend/mobile/screenshots/`.
- Accepted exception to the web baseline: the A1.01 move of `time.ts` and `format.ts` into
  `frontend/shared` (web output and size unchanged). Ask first for any similar change.

## Current focus

- Research: [T-6.08 offline recommendation replay](docs/plans/t-6.08.md) is done (PR #64). Offline
  RQ1 favours weighted + MMR over both baselines (D-26, D-27).
- Phase 7 and the pilot arms are paused pending testers and ethics confirmation (D-25). T-W8.04,
  T-W8.01 and T-W8.02 are brought forward for everyone, with no arms (D-31).
- Order (D-31, owner 2026-12-22), one PR at a time: ADR 0026 docs (PR 2, merged), the guardrails
  PR ([plan](docs/plans/guardrails.md), merged), PR 3 remove roles (and the web's zustand), PR 4 remove badges, PR 5 twelve broad categories
  and the profile statistics, PR 6 levels, the activity photo banner (read-only plan and a new ADR first, D-33), then U0 to U2 ([ui-spec](docs/design/ui-spec.md) section
  14), T-W8.04 teams, T-W8.01 weighted + MMR, T-W8.02 shortfall warning, U3, A1.03 to A1.08 (U4
  with them), the pre-deploy security tasks, deploy, testers. PR 5 and PR 6 each start with a plan.
  PR 3 to PR 6 also fix the app code on main (A1.01, A1.02) so the mobile checks pass.
- A1 plan approved (D-28, D-29). A1.00 (#67, #68), A1.01 (#70) and A1.02 (#71) are merged.
  Development uses the `Pixel_8_Pro` emulator; the Reno 13 is checked once after deployment (D-29,
  amended). A1.03 (discover and activity) is partly built on `a1/a1.03-discover-activity` (the shell
  and most of A1.03a) and is paused until its place in the D-31 order. Each A1 PR carries English
  emulator screenshots (light and dark) and fills its rows of the parity table
  ([a1.md](docs/plans/a1.md)).
- Before the deployment come the pre-deploy security tasks: the security part of T-W7.05, with the
  pre-deploy invariant tests in the [Backlog](#web-track), T-W7.02's immediate token revocation, and
  T-W8.05: a deactivated account is rejected at once by every chat REST endpoint, the host's
  remove-member and the roster, with a test for each (owner, 2026-12-22).
- Putting the backend online for testers: D-04 decided (Azure for Students VM, student domain,
  Cloudflare). [Deployment plan](docs/plans/deploy-azure.md) written, plan only; decisions in its
  section 11.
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
| D-04 | Tester-round hosting: an Azure for Students VM, a free student domain and Cloudflare (Full strict) with Docker Compose, for one week to one month, then deleted; no tunnels and no Oracle. Only the deploy half of T-W8.06 is brought forward, no research data is collected, and the owner confirms the ethics question with the supervisor ([options](docs/plans/backend-hosting-options.md), [deployment plan](docs/plans/deploy-azure.md)) | accepted 2026-12-21 (owner); production hosting for the pilot decided later |
| D-05 | Ethics approval route and timeline | pending |
| D-06 | Offline primary metrics: RQ1 NDCG@10, RQ2 Brier score, RQ3 absolute ΔF = F_snake − F_algorithm. RQ3 percentage improvement is secondary (§14.3) | offline confirmed 2026-12-21; online primary metrics deferred with the pilot (D-25) |
| D-07 | Web first. Rebuild Android from the finished web (ADR 0010). | accepted 2026-12-10; the freeze ends for planning only under D-25 |
| D-08 | Share previews hide addresses, coordinates, payment notes, participants, chat and cancellation reasons (INV-20) | default, confirm with supervisor |
| D-09 | Owner-only attendance rate = verified attended / (verified attended + verified absent), with “Insufficient records” below three eligible verifications; cancelled activities, waitlist and unaccepted offers, pre-start cancellations, unverified outcomes and unfinished activities are excluded. Beta-Binomial reliability is separate, and cancellations in the last two hours are a separate point-in-time RQ2 feature (§§7.3, 12.2, 12.3) | confirmed 2026-12-21 |
| D-10 | Fees are information only; no payment processing | default, confirm with supervisor |
| D-11 | Python 3.14 and uv (R01). | accepted |
| D-12 | Hosting is per activity and belongs to its creator; there is no organiser account role or UI. Every signed-in user can create and join activities. | accepted 2026-12-10; code in T-W3.01 |
| D-13 | Web and mobile share one lockfile and are verified separately. Mobile dependency changes require owner approval. | accepted 2026-12-10 |
| D-14 | Black, white and off-white with GatherX wordmark, semantic status colors and labeled categories. Cover tints are low-saturation. | accepted 2026-12-10; superseded by D-32 (2026-12-22), except the text wordmark, which D-32 keeps |
| D-15 | Attendance badges from host-verified attendance only, awarded once through an outbox event, host verification reminders, a members-only gear checklist and single-choice chat polls, the same in both arms (ADR 0011, system_design 3.1). INV-19 and INV-22 amended; INV-26 to INV-28 added | accepted 2026-12-10 (owner); research conditions to confirm with the supervisor with D-01 to D-03; badges superseded by D-30 (ADR 0026), the rest stands |
| D-16 | Web forms use React Hook Form and reusable Zod schemas in `frontend/shared/schemas`. | accepted 2026-12-11 (owner) |
| D-17 | Follow system design §5.3 and the import-linter contracts for module boundaries. | accepted 2026-12-11 (owner) |
| D-18 | Regions owns read-only reference data. Other modules use `regions.service` (ADR 0012). | accepted 2026-12-11 (owner) |
| D-19 | For You v0 and RQ1 logging (ADR 0014, system_design 3.4): default pins come from the onboarding interests, and each request stores its candidates, point-in-time features, v0 score and rank, `ranker_version` and config hash, with joins attributed offline only. Research consent withdrawal deletes the user's recommendation data, exports are pseudonymised, and there is no randomised exposure until decided with the supervisor | accepted 2026-12-11 (owner); randomisation pending supervisor; only "pilot categories first" in the default pins is superseded by D-30 (ADR 0026) |
| D-20 | Non-members get null venue address and area centroid coordinates. Hosts, confirmed participants and active offers get venue data (ADR 0013). | accepted 2026-12-11 (owner, option (a)) |
| D-21 | RSVP locks the activity first, then sorted users, with one deadlock retry; mail has its own queue (ADR 0015). Snapshot storage requires active consent, and matching snapshots may be reused for ten minutes. | accepted 2026-12-13 (owner) |
| D-22 | RQ3 production uses snake-start local search; GA is a comparison method, memetic GA is declined, and v1/v2 are reported as measured. E-RQ3 (snake versus local search) is exploratory; offline benchmarks supply the primary evidence. | confirmed 2026-12-21 |
| D-23 | RQ2 evidence: Kaggle model comparison, GatherX synthetic T-24h/T-2h workflow checks, and a preliminary GatherX pilot. Report domain shift and scope Kaggle results to appointments. | confirmed 2026-12-21 |
| D-24 | RQ2 production risk (§12, ADR 0024): Beta-Binomial reliability with a prior of ten virtual appointments centred on the GatherX training-period no-show rate, whose posterior W8 uses for group shortfall risk and individual intervention thresholds such as p < 0.70. LR, LightGBM and CatBoost remain comparison methods, and all results are reported as measured | confirmed 2026-12-21 |
| D-25 | Phase adjustment: the online pilot (Phase 7) and the pilot-only parts of W8 (experiment arms, interventions, research consent, research exports and D-06's online metrics) wait until the owner finds testers and confirms the ethics requirements; offline research and the rest of W8 continue. Android (A1) is unfrozen and runs continuously from A1.01 to A1.08, then the pre-deploy security tasks and the deployment, with each PR merged before the next one opens | accepted 2026-12-21 (owner); order amended 2026-12-21; superseded in part 2026-12-22: the order by D-31, the research and admin UI by the server CLI (D-30), and parts of T-W8.02 and T-W8.04 brought forward for everyone (D-31) |
| D-26 | T-6.08 offline RQ1 replay ([plan](docs/plans/t-6.08.md)): label = confirmed RSVP within 24 h of the request and before the start, on a separate simulator (three seeds of 600 users, 600 activities and 120 days, split 60/20/20 by date) whose independently generated preferences limit what it can show. §11 weights and MMR λ were fixed, only the normalisation rules were chosen on development and validation, and the test fold was evaluated once | accepted 2026-12-21 (owner); results published 2026-12-21 (PR #64) |
| D-27 | During the pilot pause T-W8.01 replaces the v0 ranker with weighted + MMR for everyone, with no experiment arm, and recommendation logging continues. Reason: offline RQ1 (D-26) gave weighted + MMR 0.478 NDCG@10 against 0.265 (chronological) and 0.279 (popularity) in a simulated world ([limits](docs/plans/t-6.08.md)) | accepted 2026-12-21 (owner) |
| D-28 | A1 plan decisions ([plan](docs/plans/a1.md)): ADR 0025 unfreezes Android; `/ws-tickets` accepts a Bearer token, `/ws/me` skips the Origin check only for Bearer tickets (with tests), and A1.08 removes `/ws/activities/{id}`. Push uses Expo Push with FCM, set up in A1.06 | accepted 2026-12-21 (owner) |
| D-29 | A1 plan decisions, second round ([plan](docs/plans/a1.md) sections 8 and 9): the `Pixel_8_Pro` emulator (API 36) driven by the agent, JDK 17, the section 6 dependencies, push text in en, zh-CN and ms, a sideloaded release APK with the key outside the repository and a tested backup, and a CMake staging plugin for Windows path length. English screenshots per A1 PR (zh-CN and ms checked by tests); the OPPO Reno 13 only for one final check after deployment, with the ColorOS push tests | accepted 2026-12-21 (owner); items 10 and 11 amended 2026-12-21; item 10 screenshots amended 2026-12-22; order superseded by D-31 |
| D-30 | One user type, broad categories, levels, no badges ([ADR 0026](docs/adr/0026-one-user-type-categories-levels.md), system_design 3.21): no account roles and no admin UI, the owner's server CLI instead (T-W8.05), no reporting or blocking; twelve broad categories with no subtypes, pilots Sports and Tabletop Games; a host-chosen activity level and a level given at RSVP, which never blocks joining; badges removed, host-confirmed attendance kept; RQ3 online uses RSVP levels and OpenSkill stays offline; a one-time breaking API change for PR 3 to PR 6 | accepted 2026-12-22 (owner); not built: PR 3 to PR 6, T-W8.05, T-W8.04 |
| D-31 | New order: PR 2, guardrails, PR 3 to PR 6, U0 to U2, T-W8.04, T-W8.01, T-W8.02, U3, A1.03 to A1.08, the pre-deploy security tasks, deploy, testers. The three T-W8 features are the same for everyone: no arms, consent or exports. The RQ3 three-level supplementary experiment comes before T-W8.04 and the RQ1 twelve-category experiment before T-W8.01. Before T-W8.02 goes live the owner confirms the use of attendance data with the supervisor; its plan lists the data used, retention and handling after account deletion. Each feature starts with a plan | accepted 2026-12-22 (owner); changes the D-25 and D-29 order |
| D-32 | The "Observatory" look ([ui-spec](docs/design/ui-spec.md) 2.1): neutral black and grey, a star-chart negative in light theme, a generated star field with at most one faint aurora wisp, level gold for activities only, teal and violet only for the selection line, focus, links, unread dots and charts, and the text wordmark kept. Icons are coolicons Duotone (MIT) with lucide for small utility icons; Apple's Figma files and design libraries, SF Pro and SF Symbols are not used; activity cards and covers use an optional host photo with a generated placeholder (a new feature, plan first), and no other photo is used | accepted 2026-12-22 (owner); supersedes D-14; not built: U0 to U4, activity photo banner |
| D-33 | The activity photo banner comes after PR 6 and before U0, starting with a read-only plan and a new ADR (owner, 2026-12-22). There are no more full mock rounds: Explore, Chat, Create, Profile and the other screens are built straight from ui-spec 2.1 and LAYOUT, and every UI PR carries English screenshots that the owner reviews before merging | accepted 2026-12-22 (owner); changes the D-31 order |
| D-34 | PR 5 decisions: the twelve old categories move to the broad ones (futsal, badminton, basketball, volleyball, pickleball, table tennis and football to Sports; board games and mahjong to Tabletop Games; hiking to Outdoor & Adventure; running to Fitness & Wellness; karaoke to Music & Performance), `cover_color_key` and `is_team_based` are dropped, `is_outdoor` stays and `asks_level` is yes for Sports, Tabletop Games, Video Games, Outdoor & Adventure, Fitness & Wellness, Music & Performance, Arts & Crafts and Learning & Workshops. The profile charts sit under the header, show with no activity and count host-confirmed attendance only; the heatmap covers 20 weeks with an empty step of #D6D6D6 (light) and #363636 (dark) and a dark top step of #F5F5F5; the radar keeps its colours until U1; the share preview uses the generic image. Migration 0036 and PR 6 are deployed together, with no public access between them: 0036 merges interests at the higher self-rated level, which then applies to every activity of the broad category while joins still check `skill_min` and `skill_max`, until PR 6 removes the level check (rehearsal on the dev data: no eligibility change, since every open activity allows levels 1 to 5) | accepted 2026-12-23 (owner); built in PR 5 (migration 0036) |
| D-35 | PR 6 level decisions ([plan](docs/plans/pr6-levels.md)): an RSVP level is seen only by its participant and the host (INV-29); a host's level change posts an unread chat notice with no push or email; a participant changes their level until the start without telling the host; accepting an offer asks nothing; the choice is pre-filled with the last level in the category; the App joins no level-asking activity before U4 and shows one line, while the server still requires the level; the activity level is never null (All levels by default); text only until the U1 gold badge; old recommendation records stay and new ones use `rq1-candidate-v2`; replay-v2 (last level against activity level, plus an ablation) is a T-W8.01 prerequisite; a level for a category that asks none is 422 and a reused key with another level 409; the host's own level is not asked (T-W8.04). Migration 0037 is deployed together with 0036 (D-34) | accepted 2026-12-23 (owner); built in PR 6 (migration 0037) |
| D-36 | Home has no Shuffle and no random recommendations: For You stays the ranked list (D-19, D-26, D-27). This corrects the Home requirement given with the read-only HIG checklist (2026-12-23); nothing was built for it | accepted 2026-12-23 (owner); docs only |

Full wording: [decision records](docs/plan_history.md#decision-records-from-planmd); D-04, D-25 and
D-29 as amended: [wording as of 2026-12-22](docs/plan_history.md#decision-records-wording-as-of-2026-12-22).
D-30's full wording is ADR 0026.

## Known issues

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
  Since the guardrails PR, `pnpm check` also runs `ruff format --check`, the mobile tests and the
  protected-files check.
  Follow-up: after the reset, dispatch full CI on `main` with `workflow_dispatch`, and remove this
  entry after that run passes. That run must also verify the CI steps the guardrails PR added but
  could not run in CI: the "Guard commits and files" step, the mobile tests running only when
  `frontend/mobile` or `frontend/shared` changed, and `lint:shared`. Then the owner adds the
  required status checks to the `main` ruleset ([guardrails N8](docs/plans/guardrails.md#n8-github-ruleset-owner)).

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
- Real-stack journeys (AGENTS.md): until T-W8.07 adds them to CI, they run locally, starting from
  the [W3 real-stack journey](docs/plans/t-w3.06.md#run-the-local-browser-exit).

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
- `make` is not on PATH on Windows: use the root scripts (`pnpm check`, `pnpm lint`, `pnpm test`,
  `pnpm gen-client`). Backend integration pytest needs migrated PostgreSQL and Redis plus
  `GATHERX_RUN_INTEGRATION=1`. CI also requires `GATHERX_REQUIRE_INTEGRATION=1` to fail on skipped
  integration tests.
- Local uv uses the project venv.
- Real-device checks wait for the final check after deployment (D-29 item 10): the owner installs the release APK on the OPPO Reno 13 without USB debugging. Push behaviour under ColorOS background-kill and power saving cannot be verified on an emulator; its cases are in `docs/plans/a1.md` sections 3 and 4.
- Android non-members (D-20, ADR 0013): the venue address is empty and directions point to the
  area centre, not the venue. Handled in the Android rebuild (A1).
- Open audit R06: research protocol details (T-0.05).
- T-W0.02 audit questions (`docs/plans/t-w0.02.md` §9) still open: Q6 10 error codes outside
  §9.2, Q7 §7.5 wording.
- Deferred from T-W0.06 (owner, 2026-12-10), each with its owning task:
  - The frozen Android app uses `/ws/activities/{id}` and its per-connection idle checks
    (`docs/agent-audit.md` #8). That route checks access separately from `/ws/me`. Apply and
    test changes to authorization rules on both routes. A1.08 removes the legacy route
    (D-28, [a1.md section 5](docs/plans/a1.md)).
  - Review every SQL string built with an f-string; move any outside input to bind parameters:
    **T-W7.05** hardening audit.
- Web ESLint is pinned to 9.39.5 until `eslint-plugin-jsx-a11y` supports ESLint 10.
  New entries on the web lint `LEGACY` exemption list need owner approval.
- Every migration, on the development database and on the deploy: rebuild the backend image
  first, then stop the Celery worker and Beat, then migrate, then start the new worker and Beat,
  then the API. The worker and Beat run the code in their image, so an old image can use a table
  the migration removed (found at 0034, 2026-12-22). Commands: README "Run locally".
- Migration 0011 (T-W0.05) must run with the Celery worker and Beat stopped: it may cancel a
  duplicate `processing` task. Reminder push keys now end in `:v{rsvp_version}`, so a reminder
  in flight across the deploy can be pushed twice (accepted, §10.2).
- The token values change to ui-spec 2.1 (D-32): U0 lists old and new values, U1 changes them
  with the owner's review on `/dev/ui`. The archived monochrome checklist
  (docs/plan_history.md#archived-plan-notes) is history only.
- Design follow-up (D-32): widen the 80 px rail if the 14 px wordmark reads too small.
  Keep the original prototype reference PNGs untracked.

- T-W1.08 limits: CSS menu animation restarts if interrupted. Glass contrast was checked
  against the page background. The sign-in QR target `/download/` needs T-W8.06.
- i18n: the human review of zh-CN and ms, arranged by the owner before deployment (T-W7.04), is
  pending. New zh-CN and ms text is marked for review in `frontend/shared/i18n/review.json`: today
  it lists ms only; the first PR that adds zh-CN text adds a zh-CN list with only the new keys
  (owner, 2026-12-22). Tests and `/dev/ui` are the permanent hard-coded UI text exemptions.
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
ADR 0026        PR 2 docs done (#75) | guardrails review (docs/plans/guardrails.md) | PR 3 roles done (#78) | PR 4 badges done (#79) | PR 5 categories and profile statistics done (#80; D-34; deploy only together with PR 6) | PR 6 levels in review (D-35; migration 0037 deploys with 0036; #81 review fixes done in three rounds, ADR 0020 amended)
Share and edit  sharing, editing the profile and settings todo (after PR 6, before the activity photo banner; owner 2026-12-23)
Photos          activity photo banner todo (after PR 6, read-only plan and new ADR first, D-33)
UI              U0 todo | U1 todo | U2 todo | U3 todo (after T-W8.02) | U4 with A1.03 to A1.08 (ui-spec section 14)
W8 research     T-W8.01 todo (after T-W8.04, RQ1 twelve-category experiment first) | T-W8.02 todo (supervisor confirmation and data-use plan first) | T-W8.03 todo | T-W8.04 todo (RQ3 three-level experiment first) | T-W8.05 server CLI todo | T-W8.06 blocked (RQ1 exploration and T-W8.08) | T-W8.07 todo (before T-W8.06) | T-W8.08 blocked (ethics-approved text)
A1 Android      A1.00 done (#67, #68; docs/plans/a1.md, D-28, D-29) | A1.01 done (#70, docs/plans/a1.01.md) | A1.02 done (#71, docs/plans/a1.02.md) | A1.03 in progress, paused; resumes after U3 (D-31; shell and most of A1.03a on `a1/a1.03-discover-activity`) | A1.04 to A1.08 continuously after A1.03, then T-W7.05 security part and T-W7.02 revocation, then deploy (D-31)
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
  limiting the pilot to the pilot categories).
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
  - Web layer rules not yet in lint (owner, 2026-12-22; handled in U0 and U2): 87 imports of a
    feature's `api` from `features/*/components` (L3 in ui-spec section 1.2), plus 10 files with
    `useMutation`, 8 with `useQueryClient`, 2 with `useNavigate` and 1 with `useQuery`; and 108
    imports of another feature's internal files. Details and the other later guardrails, the
    Claude Code Stop hook included: [guardrails plan](docs/plans/guardrails.md#later).

- Invariants without a `test_invXX_*` test (owner, 2026-12-22):
  - Before the deployment (privacy, permissions, data correctness); the tests belong to the
    security part of T-W7.05, INV-13's to T-W8.02 ([web roadmap](docs/plans/web-roadmap.md)):
    - INV-06: no external network call inside a database transaction, so a slow or failing
      provider cannot hold locks or leave side effects half done.
    - INV-13: no UI or API shows an individual's attendance probability or risk. Only web lint
      covers it today (`p_attend` is banned); T-W8.02 adds a backend test that no API response
      returns an individual probability or risk.
    - INV-18: money is stored as integer minor units, so fees never pick up rounding errors.
    - INV-21: public URLs use `public_slug` or `username`, never internal ids, so ids cannot be
      enumerated from links.
    - INV-24: activity-critical notifications are never suppressed by mute or settings, and every
      attempt is logged, so offers, cancellations and changes always reach the member.
    - INV-25: muting a chat suppresses only chat-message notifications, never the critical ones.
  - Can wait:
    - INV-09: retired by ADR 0026 (there are no online skill updates); no test needed.
    - INV-12: a frozen experiment config never changes and each unit keeps one assignment.
      Experiments are paused (D-25).

## Backend, research and app tasks

Phase 0 Design freeze
- T-0.02 ERD: done (owner, 2026-12-22), covered by §6 and §8 and the migrations; no separate file
- T-0.03 state machines: done (owner, 2026-12-22), covered by §7; no separate file
- T-0.04 API contract: done (owner, 2026-12-22), covered by §9, the generated `docs/api/openapi.json`
  and `docs/api/websocket.md`; no `endpoints.md`
- T-0.05 research protocols `research/protocols/` (§11 to §14): todo (human-led); must state the
  common conditions of §14.3 (verification reminders, reminders, gear and polls; ADR 0011 as
  amended by ADR 0026)
- T-0.06 ADRs 0001 to 0009 (§2.3): deferred, will not be written (owner, 2026-12-22). §2.3 records
  each decision with its reason (0001 to 0006 and 0009 recorded 2026-12-22; 0007 and 0008 point to
  §14.1, §11.1 and §12.5).

Phase 1 Foundation: T-1.08 mobile skeleton frozen (device install deferred).

Phase 2 Auth and users
- T-2.01 auth module: done (closed by owner 2026-12-22, merged in PR #2)
- T-2.02 users module: done (closed by owner 2026-12-22, merged in PR #2)
- T-2.03 web auth (cookies, CSRF, single-flight refresh): done (closed by owner 2026-12-22, merged in PR #2)
- T-2.04 mobile auth: frozen, replaced by A1.02

Phase 3 Activities
- T-3.02 activity API ([plan](docs/plans/t-3.02.md)): done (closed by owner 2026-12-22, merged in PR #2)
- T-3.04 mobile discovery: frozen, replaced by A1.03 (in progress, not merged)

Phase 4 RSVP and waitlist ([plan](docs/plans/phase-4-rsvp.md), [T-4.02](docs/plans/t-4.02.md))
- T-4.01 rsvps, history, EXCLUDE (migration 0005): done (closed by owner 2026-12-22, merged in PR #2)
- T-4.02 state machine and lock protocol: done (closed by owner 2026-12-22, merged in PR #2)
- T-4.03 concurrency tests INV-01 to INV-05: done (closed by owner 2026-12-22, merged in PR #2)
- T-4.04 outbox, dispatcher, Celery, leases: done (closed by owner 2026-12-22, merged in PR #2)
- T-4.05 offer expiry, capacity and time changes: done (closed by owner 2026-12-22, merged in PR #2)
- T-4.06 web roster: done (closed by owner 2026-12-22, merged in PR #2; replaced by the T-W3.03
  manage page). Mobile RSVP: not verified, moved to A1.03

Phase 5 Attendance and notifications
- T-5.01 notifications + Expo push (simulated provider): done (closed by owner 2026-12-22, merged in
  PR #2). Real push delivery: not verified, moved to A1.06
- T-5.02 standard T-24h and T-2h reminders: done (closed by owner 2026-12-22, merged in PR #2). Real
  push delivery: not verified, moved to A1.06
- T-5.03 QR and GPS check-in: deferred; web QR in T-W8.03
- T-5.04 attendance labels and verification (migration 0009): done (closed by owner 2026-12-22, merged in PR #2)
- T-5.05 WebSocket hub `/ws/activities/{id}`: done (closed by owner 2026-12-22, merged in PR #2); the
  route is removed in A1.08 (D-28)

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
2026-12-22 | PR 3 roles | Migration 0034 drops user_roles (downgrade gives every user participant only); the role checks are replaced by an account-active check with the same 401 AUTH_REQUIRED; Profile.roles and the Role enum removed (ADR 0026 decision 7); RequireRole and the unused web zustand removed; system_design remove-member endpoint corrected. Rehearsed on gatherx_rehearsal; the development database is upgraded after the merge | owner review; after the merge upgrade gatherx, then PR 4
2026-12-23 | PR 4 badges | Upgraded gatherx to 0034 (backend image rebuilt first, worker and Beat stopped, then migrated; fixed order now in README and here). Test fix: the outbox drain runs until no row is due, with a pass limit. Badges removed (ADR 0026 decision 5): the `badges` module, `attendance.verified` and `badge.awarded`, `GET /users/{username}/badges`, `NotificationItem.badge`, the profile badge section and its text in three languages, the RQ3 `badge_catalog_version` field. Migration 0035 deletes the badge notices and their outbox rows and drops the tables and `notifications.badge_id`; its downgrade restores the structure only. Rehearsed on gatherx_rehearsal; the development database is upgraded after the merge | owner review; after the merge upgrade gatherx, then the PR 5 plan review
2026-12-23 | PR 5 categories | Upgraded gatherx to 0035 (backend image rebuilt; Beat, worker and API stopped, then migrated). The deploy order (API and Beat first, the worker drained, then migrate) is now in deploy-azure section 9. Review fixes: the real-stack drain stops on an idle queue and fails on a failed or retried task; the web e2e profile mocks are typed with the generated Profile; the worker pushes only the listed outbox events to the activity sockets. Migration 0036 moves activities, interests and pins to the twelve broad categories and drops `cover_color_key` and `is_team_based` (D-34); `asks_level` added. Profile charts under the header for everyone (20-week heatmap, radar over all twelve), host-confirmed attendance only; the Stats tab removed; one neutral cover tint; generic share image. Web roadmap T-W8.01 notes the RQ1 twelve-category rerun and the text-embedding idea to evaluate. Rehearsed on gatherx_rehearsal; the development database is upgraded after the merge | owner review; after the merge upgrade gatherx to 0036, then PR 6 (plan first)
2026-12-23 | PR 6 levels | Head commits: the chat "not sent" jump button, unique W6 real-stack titles, the PLAN line for share and edit. Migration 0037: one activity level (All levels by default), the RSVP level asked where the category asks and changeable until the start, never blocking; self_skill dropped; INV-29 (levels seen only by the participant and the host); level_changed chat notice; error codes LEVEL_REQUIRED, LEVEL_NOT_ASKED, IDEMPOTENCY_CONFLICT; features rq1-candidate-v2 (D-35). Web in the current look; the App asks no level until U4 and shows one line instead of a level-asking join. Rehearsed on gatherx_rehearsal from the 0036 backup (up, down, up: row counts equal in all 39 tables; 58 activities All levels; 310 RSVPs with no level) and from an empty database. pnpm check (with a fresh mypy cache), the full mock e2e, research tests, W3 to W6 real-stack and W6 twice on one database pass. The emulator look is open: the installed debug APK lacks expo-localization and needs the A1.03 rebuild. #81 review fixes (owner, 2026-12-23): no automatic rejoin after a key conflict, the level compared before the version, a retried join or accept reads the RSVP before saying it worked; `asks_level` on every activity response (one query a page); the chat scrolls down only for the viewer's own new message (four failure tests 200 times on 8 workers: 800 passed); INV-29 tested from the app's route list, with two deliberate leaks caught; ADR 0020 amended: a system notice takes the time it is written to the chat, so a late one is last and unread (stored notices unchanged, no migration); D-36 no Shuffle on Home. Round 3 (independent review): a retried join or accept says what the server holds (waitlisted, an open offer with Accept, an expired offer, none; accept counts only when confirmed; the notifications page points to the activity page); a join from an invitation that finds a place shows the real detail; a notice takes the chat lock FOR UPDATE before it reads the clock (median 7 ms; API and worker clocks noted in ADR 0020); INV-29 checks write replies, the routes it reached, the exact last level, system_params keys and /ws/me, with four planted leaks caught; the router test's intermittent failure fixed (cold lazy-route compile inside findBy, 30 full runs pass); one unexplained ExploreRoute failure in 70 full runs is open; the App's expired-offer text is left for the App step | owner review; after the merge upgrade gatherx to 0037 with 0036 already applied; deploy 0036 and 0037 together
```
