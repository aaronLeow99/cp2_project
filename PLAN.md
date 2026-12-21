# PLAN.md

Status board for GatherX. Agents read it at session start and update it at task end.

## Rules

- One web or backend task `in_progress` at a time. Research SIDE may hold one more
  `in_progress` task. Status: `todo`, `in_progress`, `blocked`, `review`, `done`, `deferred`, `frozen`.
- Web tasks `T-Wx.yy`: scope and acceptance in `docs/plans/web-roadmap.md`; status here only.
- Other tasks `T-x.yy`: one line each below; details in their ExecPlan when linked.
- Design changes never happen here: ADR first, then `system_design.md`. `§n` = system_design section.
- ExecPlan required for `execplan: yes` tasks (AGENTS.md section 3).
- Session log keeps 10 lines; older lines go to `docs/plan_history.md`.
- Flag reports only when the static entry JavaScript exceeds 225 kB gzip (209.66 kB after the
  translation split). Report first-usable route totals for reference. Keep reporting each
  remaining W6 task's static entry change and the cumulative change from the W5 baseline.
- Keep review screenshots untracked under `frontend/web/screenshots/`.

## Current focus

- Track: Web (ADR 0010). W4 is done (T-W4.05 polls, PRs #30 and #31; the real-stack exit run,
  PR #32). T-W5.01 is done (PRs #33 and #34). T-W5.02 is done (PRs #35 and #36).
  [T-W5.03 user-selected reminders](docs/plans/t-w5.03.md) is done (PRs #37 and #38).
  [T-W5.04 calendar](docs/plans/t-w5.04.md) is done (PR #39). The
  [W5 exit](docs/plans/w5-exit.md) is done (PR #41: journeys 1 to 5 on the real stack, nine clean
  runs, Zod off the first screen at 237.08 kB gzip; PR #42: journey 6, the calendar cross-check).
  [T-W6.01 profile API](docs/plans/t-w6.01.md) is done (PRs #43 and #44); the W6 week plan is in
  the roadmap. [T-W6.06 attendance badges](docs/plans/t-w6.06.md) backend merged in PR #45.
  [T-W6.02 profile images](docs/plans/t-w6.02.md) merged in PRs #46 and #47.
  [T-W6.03 profile page and editing](docs/plans/t-w6.03.md) is done (PR #49). Its profile stats
  privacy fix merged in PR #48. Its D-09 self-only attendance rate follow-up merged in PR #58.
  [Route and locale translation loading](docs/plans/i18n-split.md)
  merged in PR #50. [T-W6.04 History](docs/plans/t-w6.04.md) merged in PR #51.
  [T-W6.06 badge wall and notices](docs/plans/t-w6.06-web.md) merged in PR #52.
  The [W6 exit](docs/plans/w6-exit.md) merged in PR #53.
  The static entry is 209.84 kB gzip.
  The [completed Web milestones](docs/plan_history.md#completed-web-track-through-t-w402)
  are archived.
- SIDE (research, about 30% of time): RQ3 uses snake-start local search for production.
  T-6.05 fixed-probability verification and T-6.03 point-in-time features are complete.
  T-6.04 Kaggle model comparison and calibration merged in PR #61. The Bayesian baseline
  and exploratory history strata merged in PR #62. The prior-strength appendix and D-24
  are in PR #63, which the owner merges. [T-6.08 offline recommendation replay](docs/plans/t-6.08.md)
  is approved and in progress.
- Online research (Phase 7 pilot) is paused until the owner finds testers and confirms the ethics
  requirements (D-25). Offline research continues with T-6.08. Android (A1) is unfrozen but plan
  only: [docs/plans/a1.md](docs/plans/a1.md) must be approved before any change to
  `frontend/mobile/`. One session alternates W7, T-6.08 and A1; each PR merges before the next opens.

## Decisions

| ID | Decision | Status |
|---|---|---|
| D-01 | RQ2 x RQ3 2x2 factorial randomisation (§14) | confirmed with the supervisor (T-0.01, owner-marked done) |
| D-02 | Attendance labels with `unknown` and organiser verification (§7.3) | confirmed with the supervisor (T-0.01, owner-marked done) |
| D-03 | Pilot framed as feasibility study; effect sizes with CIs (§14.4) | confirmed with the supervisor (T-0.01, owner-marked done) |
| D-04 | Hosting: Oracle Always Free vs student credit vs local server | pending |
| D-05 | Ethics approval route and timeline | pending |
| D-06 | Offline primary metrics: RQ1 NDCG@10, RQ2 Brier score, RQ3 absolute ΔF = F_snake − F_algorithm. RQ3 percentage improvement is secondary (§14.3) | offline confirmed 2026-12-21; online primary metrics deferred with the pilot (D-25) |
| D-07 | Web first; Android frozen and rebuilt from the finished web (ADR 0010) | accepted 2026-12-10; the freeze ends for planning only under D-25 |
| D-08 | Share previews hide addresses, coordinates, payment notes, participants, chat and cancellation reasons (INV-20) | default, confirm with supervisor |
| D-09 | Owner-only attendance rate = verified attended / (verified attended + verified absent), with “Insufficient records” below three eligible verifications. Cancelled activities, waitlist and unaccepted offers, pre-start cancellations, unverified outcomes and activities still underway are excluded. Internal Beta-Binomial reliability is separate. Count participant cancellations in the last two hours before start as a separate point-in-time RQ2 feature from existing timestamps (§§7.3, 12.2, 12.3) | confirmed 2026-12-21 |
| D-10 | Fees are information only; no payment processing | default, confirm with supervisor |
| D-11 | Python 3.14 + uv (resolves review R01) | accepted |
| D-12 | No organiser account role or organiser UI. Every signed-in user can create and join activities; the host is a per-activity identity (the activity's creator), not an account role | accepted 2026-12-10; code in T-W3.01 |
| D-13 | Mobile `react` aligned to 19.2.9 (from 19.2.3) so web and mobile share one lockfile. The mobile freeze stays: no source changes; dependencies change only with owner approval. Lockfile checks now use react 19.2.9, react-native 0.86.3 as the baseline; `expo.install.exclude: ["react"]` keeps expo-doctor green. Principle: web first, mobile second. Mobile only has to pass typecheck, its tests and `expo export --platform android`; mobile never blocks the web; mobile dependency changes still need owner approval | accepted 2026-12-10 |
| D-15 | Attendance badges, gear checklist and group polls (ADR 0011, system_design 3.1). Badges count only host-verified attendance (total 1, 5, 10, 25, 50; per category 5, 20), awarded once by a database key through an outbox event, with an in-app notice; never read the experiment arm; on for everyone from the first pilot day, same in both arms. Hosts get in-app reminders to verify (at the end, and 4 h before the deadline if anyone is pending), same in both arms. Gear checklist: personal and shared items, members only. Polls: single choice chat messages, changeable vote until the deadline. INV-19 and INV-22 amended, INV-26 to INV-28 | accepted 2026-12-10 (owner); research conditions to confirm with the supervisor with D-01 to D-03 |
| D-14 | Monochrome palette and text wordmark: black, white and off-white. Light: off-white page, white cards and glass, black primary buttons with white text; dark mode reverses it. No accent colour; success, warning and danger stay; covers are low-saturation tints and never identify a category alone (cards show the category icon and name). The brand mark is the wordmark "GatherX", never translated; the GX mark is removed | accepted 2026-12-10; colour values await owner review on `/dev/ui` (T-W1.09) |
| D-16 | Form schemas (Q5): web forms use React Hook Form with zod schemas from `frontend/shared/schemas` (zod only, no browser APIs, reused by the Android rebuild). T-W1.06 makes it a workspace package with its first form and moves the sign-in, register, forgot-password and reset-password forms to it | accepted 2026-12-11 (owner) |
| D-17 | Module boundaries (T-W1.10): §5.3 read as layers (a module may import what its arrows reach, directly or through a lower module; no cycles, no upward imports); `core` and `outbox` are infrastructure for every package; from outside a module only `service`, `schemas`, `exceptions` (`realtime` and `worker`: `service`, `schemas`; `main`: routers too); network libraries only in `integrations`; no placeholder packages: the `badges` contract is switched on by T-W6.06 | accepted 2026-12-11 (owner) |
| D-18 | Regions module (ADR 0012, system_design 3.2): `regions` owns the regions table as read-only reference data (no maps) and imports no module; `users` and `activities` use it only through `regions.service`; bottom of `module-layers`. §5.3 now also lists `auth -> users` and `notifications -> rsvp, users` | accepted 2026-12-11 (owner) |
| D-19 | For You v0 and RQ1 logging (ADR 0014, system_design 3.4): default pins = the first 3 onboarding interests, pilot categories first, then catalogue order; 1 to 3 explicit pins. Each request stores its candidates (up to 200, total kept), point-in-time features, v0 score and rank, `ranker_version` and config hash. No runtime join attribution: `recommend` never observes RSVPs; W8 attributes joins offline from timestamps and the T-W3.02 RSVP `source`. Research consent withdrawal deletes the user's recommendation data; exports pseudonymised. No randomised exposure until decided with the supervisor | accepted 2026-12-11 (owner); randomisation pending supervisor |
| D-20 | Limited venue coordinates (ADR 0013, system_design 3.3): non-members, waitlisted and cancelled users included, get a null venue address and the venue area's centroid as numeric latitude and longitude; the host and confirmed or offered participants get the address and the venue point. Replaces the earlier "non-member coordinates are null" answer, which would break the frozen Android app | accepted 2026-12-11 (owner, option (a)) |
| D-21 | T-W2.07 hardening (ADR 0015, system_design 3.5): activity row first, then sorted RSVP user keys, with one deadlock retry. Only active research consent allows recommendation snapshots. Matching snapshots can be reused for ten minutes. Mail has its own queue on the existing worker | accepted 2026-12-13 (owner) |
| D-22 | RQ3 Option A (§§13–14): snake-start local search for production; GA remains an offline comparator. Report v1 and v2 as measured. Memetic GA is declined. E-RQ3 compares snake with local search and is exploratory; the offline benchmark supplies the primary evidence | confirmed 2026-12-21 |
| D-23 | RQ2 three-layer evidence (§12): Kaggle compares LR, LightGBM, CatBoost, historical no-show rate and overall no-show rate. GatherX synthetic data checks T-24h/T-2h features and workflows. The pilot provides preliminary evaluation. Report the domain shift and scope Kaggle performance to appointments | confirmed 2026-12-21 |
| D-24 | RQ2 production risk (§12, ADR 0024): Beta-Binomial reliability uses a prior of ten virtual appointments centered on the GatherX training-period no-show rate. W8 uses its posterior attendance probabilities for group shortfall risk and individual intervention thresholds such as p < 0.70. LR, LightGBM and CatBoost remain comparison methods. Report all results as measured | confirmed 2026-12-21 |
| D-25 | Phase adjustment: the online pilot (Phase 7) is paused until the owner finds testers and confirms the ethics requirements. The pilot-only parts of W8 wait for that: experiment arms, interventions, the research consent flow and research exports; so do D-06's online primary metrics. The rest of W8 (admin, production deployment) keeps its place. Offline research continues. Android (A1) is unfrozen: its plan comes first, and W7, T-6.08 and A1 then alternate in one session, with each PR merged before the next one opens | accepted 2026-12-21 (owner) |
| D-26 | T-6.08 offline RQ1 replay ([plan](docs/plans/t-6.08.md)): label = confirmed RSVP within 24 h of the request and before the start, verified attendance as a supplementary analysis; popularity = non-host members confirmed at the request; separate simulator with three seeds of 600 users, 600 activities and 120 days, split 60/20/20 by date; user choices come from independently generated latent preferences, which limits what the replay can show; §11 weights and MMR λ fixed, only the normalisation rules chosen on development and validation, test evaluated once | accepted 2026-12-21 (owner) |

## Known issues

- Open owner question (D-25): with the pilot paused, does T-W8.01 still replace the v0 ranker
  with weighted + MMR for everyone (no experiment arm), or does it wait for the pilot with the rest of
  the experiments module? Until answered it stays `todo`, and nothing in the web code changes.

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
- The 375 px light invitation Playwright case can exhaust its 30-second timeout when run
  with high local concurrency. CI has not reproduced it. Investigate the root cause if it
  occurs in CI.
- The Playwright activity-page case for switching accounts across tabs hit an empty JSON
  response on the first local run for PR #62. The case and full suite passed on rerun.
  Investigate its root cause if it recurs. Keep the existing retry settings.
- Until T-W8.07 adds the real-stack workflow to CI, rerun the [W3 real-stack journey](docs/plans/t-w3.06.md#run-the-local-browser-exit)
  locally for every PR that changes RSVP, waitlisting, sharing or attendance, and record the
  result in the PR description.

- W3 review follow-ups still open: immediate token revocation for disabled or deleted accounts
  (T-W7.02), and server-approved research consent versions (T-W8.08). The other findings are assigned in the
  web roadmap's task acceptance criteria.

- T-W4.04 follow-ups: the phone composer follows the visual viewport (`--chat-vh`), checked in
  desktop Chromium only; the real Android check is the W4 wrap-up note below (no iPhone, owner,
  2026-12-19). The room asks for
  the activity detail whenever it opens (strip, details panel and Leave need it), not only for a
  cancelled chat; only the reason is limited to a cancelled, read-only room. The nav dot reads the
  first 50 chats. The shell now keeps the `/ws/me` socket open on every signed-in page.
- W4 wrap-up, real phone (owner, 2026-12-19): postponed to the start of A1 (Android unfrozen), to be
  done with the rest of A1's first checks. Android only, no iPhone. Method: an Android Studio
  emulator or a USB-connected Android phone; run `adb reverse tcp:5173 tcp:5173` and open
  `http://localhost:5173` in the phone's Chrome. Chrome treats localhost as a secure origin, so the
  `__Host-` cookies work, `WEB_ORIGIN` stays `http://localhost:5173`, and nothing needs HTTPS or a
  firewall change. Run the API and Vite as in the web roadmap's W4 exit run, and use a second
  signed-in browser on the PC as the other member. Check and record (device, Android and Chrome
  versions, pass or fail, a screenshot each; a failure goes to Known issues):
  - Composer: with the keyboard open the box and Send are above it, with the header and the last
    message in view; the box grows to about 120 px and stops; Enter on the keyboard and the Send
    button both send; closing the keyboard restores the layout; rotating keeps it right; the
    Android back gesture goes from the room to the list.
  - Phone room: the bottom bar shows in the list, is gone in the room, and does not return when
    the keyboard opens.
  - Poll card: readable from 360 to 430 px wide, long options wrap, each option is easy to tap;
    voting, changing and withdrawing work; counts follow a second account live; a closed poll and
    a read-only chat show it frozen; look at zh-CN, ms and dark mode once.
  - Poll dialog: with the keyboard open the Start poll button can still be reached; adding and
    removing options, the deadline choices, the error messages and closing (focus returns to the
    button) work.
  - TalkBack: the options are read as a group named by the question, and each count as "N votes".
- T-W4.05 (backend): a poll that ends in the seconds between a member's seat ending and the
  worker running keeps that member's vote (an ended poll is no longer changed); fixing it needs the
  seat-end time in the `rsvp.updated` payload. `make lint-backend` reports one mypy error on this
  machine in `realtime/multiplex.py` (`TypeAdapter(Membership | Cancelled | Logout)`) that is also
  there on main; CI is green on main, so it looks local to this environment.
- Rename when there is an opportunity: the poll code reuses `activities.gear_activity` and
  `rsvp.gear_seats`. Their names say gear, but they are the shared member rule (the activity row
  lock, its status and end, and the live seats with their start), so a name without gear would be
  honest. Not part of T-W4.05.
- T-W3.02 follow-up: "Open chat" joins the member bar in W4. The toast chunk (sonner,
  10.31 kB gzip) loads lazily after the first screen.

- Venue IDs are creator-specific (T-W3.01). If research or reporting needs to group records for
  the same physical place, evaluate area plus normalized venue name; T-W3.01 does not merge them.

- Local mypy can disagree with CI because of a stale `.mypy_cache`: the old `realtime/schemas.py:49`
  error appeared only with the local cache; `mypy --no-incremental --cache-dir=nul` and CI (fresh
  runner) report no issues. CI fails on any mypy error (`make lint-backend`, plain `run:` step).
- `make` is not on PATH (Windows): use the root scripts (`pnpm check`, `pnpm lint`, `pnpm test`,
  `pnpm gen-client`; copies of the Makefile, keep both in sync) or the commands. `make test` and
  `make test-backend` set `GATHERX_RUN_INTEGRATION=1` by default (needs migrated PostgreSQL and
  Redis; `GATHERX_RUN_INTEGRATION=0` for unit tests only). Running pytest directly without it skips
  103 integration tests. CI sets `GATHERX_REQUIRE_INTEGRATION=1`: a skipped integration test fails
  the job (`tests/backend/conftest.py`). 147 backend tests pass with integration on.
- uv warns that `VIRTUAL_ENV=C:\Users\User\sklearn-env` is ignored (harmless; project uses
  `backend/.venv`). No `.gitattributes`; `core.autocrlf=true` gives LF/CRLF warnings.
  Consider `.gitattributes` in a separate normalization change to store text as LF consistently.
  Check Windows-only scripts for CRLF requirements before applying the policy. The UTF-8
  encoding gate is independent of line endings.
- Repo folder is `cp2_project-1`, not `cp2_project/` as in the AGENTS.md map.
- Device checks deferred: Android install, SecureStore, push delivery (frozen with the app).
- Android non-members (D-20, ADR 0013): the venue address is empty and directions point to the
  area centre, not the venue. Handled in the Android rebuild (A1).
- Open review items: R04 grouping/skill cycle (fixed in §5.3 v3.0), R06 research protocol
  details (T-0.05). R05 closed in T-W0.02: code matches §6 (`published` / `succeeded`); only §7.5
  wording open (Q7).
- T-W0.02 audit questions (`docs/plans/t-w0.02.md` §9) still open: Q6 10 error codes outside
  §9.2, Q7 §7.5 wording.
- Deferred from T-W0.06 (owner, 2026-12-10), each with its owning task:
  - The frozen Android app uses `/ws/activities/{id}` and its per-connection idle checks
    (`docs/agent-audit.md` #8). That route checks access separately from `/ws/me`. Apply and
    test changes to authorization rules on both routes. Remove the legacy route or consolidate
    it into `/ws/me` when A1 rebuilds Android.
  - Review every SQL string built with an f-string; move any outside input to bind parameters:
    **T-W7.05** hardening audit.
- Web: ESLint pinned to 9.39.5 (deprecated upstream) until `eslint-plugin-jsx-a11y` supports
  ESLint 10. `LEGACY` in `frontend/web/eslint.config.js` is empty since T-W1.01; a new entry
  needs owner approval. `make test`/`make lint` = backend + web; CI uses `make test-backend` and
  `make lint-backend` in `foundation`, web checks only in the `web` job.
- Migration 0011 (T-W0.05) must run with the Celery worker and Beat stopped: it may cancel a
  duplicate `processing` task. Reminder push keys now end in `:v{rsvp_version}`, so a reminder
  in flight across the deploy can be pushed twice (accepted, §10.2).
- **Colour values await owner confirmation** on `/dev/ui` (`pnpm --filter web dev`, then
  http://localhost:5173/dev/ui). Until then every colour in `src/styles/tokens.css` is a proposal
  (the monochrome set of T-W1.09, D-14, replaces the T-W1.02 and T-W1.08 colours): glass,
  `brand-panel`, all 8 cover pairs, and tokens not in web_architecture §8: `input` (3:1 control border), `overlay`, `primary-hover`, `danger-hover`,
  `qr-bg`, `qr-fg` (a QR stays dark on white in both themes). `src/styles/tokens.test.ts`
  enforces 4.5:1 text (3:1 borders) in both themes, including text on glass and the brand panel.
- T-W1.09 (D-14): the rail wordmark is 14 px in the 80 px rail (4 px spare; widen the rail to
  96 px if it reads too small). Disabled list rows stay focusable (`aria-disabled`); menu rows use
  the unstyled `DropdownMenuRowItem` inside `ListRow asChild`. `docs/design/refs/sample/proto-1.png`
  and `proto-2.png` stay untracked (not asked to commit; proto-2 holds third-party photos).
- CSS hex colours are allowed only in `tokens.css`; the exemption list is empty since T-W1.08.
- T-W1.08 limits: menus use CSS keyframes, so closing and reopening mid-animation restarts the
  animation instead of reversing (smooth reversal needs a spring library, excluded by the spec).
  Contrast is tested for glass over the page background only, not over content scrolled under it.
  The sign-in QR points to `<origin>/download/`, which 404s until Nginx serves it (T-W8.06).
  Unread badges and the avatar photo wait for T-W5 and T-W6. Screenshots:
  `SCREENSHOTS=1 pnpm --filter web exec playwright test e2e/screenshots.spec.ts` writes
  `frontend/web/screenshots/<hash>/` (git-ignored).
- T-W1.03 i18n: **zh-CN text awaits the owner's check** on `/dev/ui` (language switch and
  Translations table). ms is machine-drafted; every ms key is in `frontend/shared/i18n/review.json`
  until T-W7.04's human review. Hard-coded UI text is a lint error except in `UI_TEXT_EXEMPT`
  (`frontend/web/eslint.config.js`): tests and `/dev/ui` (permanent). `lib/time.ts` shows Asia/Kuala_Lumpur; en uses en-GB patterns
  (10 Dec 2026, 20:00, 24-hour).
- No Nginx config in the repo yet: production must serve `index.html` for unknown paths (SPA
  fallback) or routes such as `/login` and `/status` 404 on reload. Vite dev already does.
  T-W8.06 also forwards `/share/` to the API and verifies a real share preview.
- T-W3.03 follow-ups: verification reminders wait for the T-W5.01 in-app channel.
  T-W6.06 owns `attendance.verified` production, consumption and backfill. Web share previews and
  Open Graph omit the cancellation reason. T-W5.04 owns the equivalent iCalendar test.
  T-W8.02 owns research extraction of `cancelled_after_start` and exclusion of host removals.

## Later (after the web and the app are done)

- Sentry (error tracking), Prometheus and Grafana (CPU, memory, API metrics). Use their built-in
  dashboards; do not build a custom dashboard.

## Web track (detail: docs/plans/web-roadmap.md)

```
W4 chat         UI align 2 done | T-W4.03 done | Chat sender names done | T-W4.04 done | T-W4.05 done | W4 exit done
W5 calendar     T-W5.01 done | T-W5.02 done | T-W5.03 done | T-W5.04 done | W5 exit done
W6 profile      T-W6.01 done | T-W6.02 done | T-W6.03 done | T-W6.04 done | T-W6.06 done | W6 exit done
W7 security     T-W7.01 todo | T-W7.02 todo | T-W7.03 todo | T-W7.04 todo | T-W7.05 todo | T-W7.06 todo (P2, optional)
W8 research     T-W8.01 todo | T-W8.02 todo | T-W8.03 todo | T-W8.04 todo | T-W8.05 todo | T-W8.06 blocked (RQ1 exploration and T-W8.08) | T-W8.07 todo (before T-W8.06) | T-W8.08 blocked (ethics-approved text)
A1 Android      plan only (docs/plans/a1.md, awaiting owner approval); alternates with W7 and T-6.08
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
- T-6.01 synthetic generator ([plan](docs/plans/t-6.01.md)): review
- T-6.02 Kaggle pipeline validation ([plan](docs/plans/t-6.02.md)): done
- T-6.03 point-in-time features + leakage tests ([plan and audit](docs/plans/t-6.03.md)): done, merged in PR #59
- T-6.04 LR, LightGBM, CatBoost, calibration, export ([protocol and results](docs/plans/t-6.04.md)): done, merged in PR #61
- T-6.04 Bayesian baseline and history strata ([follow-up](docs/plans/t-6.04-followup.md)): done, merged in PR #62
- T-6.04 prior-strength sensitivity ([appendix](docs/plans/t-6.04-followup.md#appendix-sensitivity-to-prior-strength)): review
- T-6.05 Poisson-binomial fixed-input verification ([plan](docs/plans/t-6.05.md)): done, merged in PR #57
- T-6.06 grouping objective, random, snake, GA, property tests ([plan](docs/plans/t-6.06.md)): done, merged in PR #54
- T-6.07 CP-SAT benchmark, multi-seed, manifest ([plan](docs/plans/t-6.07.md)): done, merged in PR #55
- T-6.07 stronger RQ3 baselines and sensitivity ([plan](docs/plans/t-6.07-followup.md)): done, merged in PR #56
- T-6.07 single-process local-search latency ([results](docs/plans/t-6.07-followup.md#single-process-latency-for-the-production-candidate)): done, merged in PR #58
- T-6.07 memetic GA ([proposal](docs/plans/t-6.07-memetic.md)): declined (D-22)
- T-6.08 recommendation scoring, MMR, offline harness ([plan](docs/plans/t-6.08.md)): in_progress, plan approved 2026-12-21 (D-26)

Phase 7 Research online: paused (D-25); delivered through W8 (T-7.01 to T-7.07) once resumed.
Phase 8 Product: T-8.01 chat via W4; T-8.02, T-8.03 via T-W8.05; T-8.04 SHAP (P1) todo.
Phase 9 Release: T-9.01 to T-9.04 via T-W8.06; T-9.05 APK frozen.
Phase 10 Pilot and thesis: human-led.

## Session log (last 10)

```
date       | task    | result                                                          | next
2026-12-21 | T-6.06 | Locked and verified the independent research environment. Grouping uses an exact shared integer score, random and snake baselines, and both seeded GA variants. Six focused tests, 200 Hypothesis examples and 132 backend unit tests passed. T-6.02 validated the owner's local Kaggle file. | PR #54 review; T-6.07 benchmarking follows
2026-12-21 | T-6.07 | RQ3 timing and full benchmark complete. Compared both GA initializations on 360 cases and five seeds. All 252 CP-SAT instances proved optimal. Published per-run data, solver gaps, paired improvements, Wilcoxon sensitivity and budget tables, and figures. | Review and merge; T-6.03 and T-6.04 await the RQ2 evidence decision
2026-12-21 | T-6.07 follow-up | Published version 2 with both budget-matched baselines, balance-loss and density analyses, three weight settings, and one Holm family for the 18 paired F contrasts. | Owner review after CI; T-6.03 and T-6.04 await the RQ2 evidence decision
2026-12-21 | T-6.05 and RQ3 pause | Verified fixed-input headcount and strict shortfall against exact enumeration for N <= 12. Recorded the memetic proposal and Option A without running any RQ3 experiment. | Review T-6.05 after CI; RQ3 awaits the advisor discussion
2026-12-21 | D-06/D-09/D-22/D-23 | Recorded the research and attendance-rate decisions. Local search completed 180/180 serial timings within 2 s. Added the owner-only attendance rate and planned the two RQ2 feature contracts. | Review the profile change; T-6.03 implementation awaits approval
2026-12-21 | T-6.03 | Implemented Kaggle D-1 and synthetic T-24h/T-2h feature inputs and whole-date folds. Cutoff excluded 38,563 Kaggle rows (1,792 no-shows); 63,272 rows share the main and supplemental masks after embargo. | Review after CI; model fitting and one held-out comparison belong to T-6.04
2026-12-21 | CI minutes | Added path-based jobs, PR browser smoke tags, full main and manual browser runs, and cancellation of superseded runs. Documented the local verification exception. | Review local checks; run full manual CI after the reset; confirm the T-6.04 plan
2026-12-21 | T-6.04 | Ran the frozen Kaggle benchmark once. CatBoost was the provisional validation candidate. Portable paired Brier intervals against the overall rate include zero. Published aggregate tables, calibration curves and the manifest. | Owner review under the temporary local verification rule
2026-12-21 | T-6.04 follow-up | Published the fixed Bayesian baseline, full-cohort ranking metrics, and exploratory history strata. Bayesian Brier was 0.192946. History was available for 38.84% of test appointments. | Owner review under the temporary local verification rule
2026-12-21 | T-6.04 prior sensitivity and D-24 | Published strengths 5 and 20 around the prespecified 10. Recorded Bayesian production risk, documented the cross-tab browser flake, and drafted the T-6.08 offline replay protocol. | Owner PR review and T-6.08 plan decisions
```
