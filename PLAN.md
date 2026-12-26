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

## Temporary parallel workflow

The owner approved four parallel tracks on 2026-12-24. Web work stays in `C:\cp2`, App work in
`C:\cp2a`, and backend work in `C:\cp2b`. The fourth track works in `C:\cp2d` and handles
deployment, pre-deploy security work, and review.

- The backend track works in `backend/`, `database/`, `tests/`, `docs/api/`, `docs/adr/`,
  `frontend/shared/api-client/`, and the i18n `errors.json` and `api-errors.ts`. It can add
  new files under `research/`.
- Only the backend track adds migrations. After INV-30 migration 0038, the next revision is
  0039. API changes are additive. The fourth track owns deployment changes to `compose.prod.yaml`,
  `infra/`, `.env.example`, `backend/src/gatherx/integrations/smtp.py` and
  `backend/src/gatherx/core/config.py`. The backend track coordinates with the owner before it
  needs a change in those files.
- The backend scope is approved. Ask before adding a dependency, contradicting an ADR or
  invariant, or applying a migration that deletes existing data. Keep existing research files
  and results unchanged.
- Use one branch and one PR per task. Start the next task after opening its predecessor's PR.
  If a required PR is still open, branch from it and name the dependency in the new PR. Put
  backend status updates in PR descriptions after this entry.
- For every backend PR, run backend lint, mypy, all backend tests, and `gen-client`. Check each
  migration from an empty database and from the previous revision. Use disposable databases.
- The original holder removes the old `C:\gx-lock`. Wait until it is gone before using the new
  lock at `C:\Users\User\gx\lock`. Acquire the lock before the full backend suite with
  `New-Item -ItemType Directory` without `-Force`. Wait if the directory already exists.
  The holder removes it
  after the run. The backend track runs no Docker Compose commands and leaves the development
  database alone. Keep `.env` contents private.
- Backend order after INV-30: Create form APIs, browse region with Explore filters and Home
  sections, username and password changes with the Push switch, account deletion, teams,
  recommendation ranking, and shortfall warnings.

## Current focus

- **Completed through PR #128 (database at migration `0043_teams.py`, 2026-12-26):**
  - ADR 0026 PR 2 to PR 6 (#75 to #81); INV-30 immediate access revocation (#86, migration 0038).
  - Observatory look U0/U1 finished: PR 1 (#83), PR 2 (#84), star drawings on demand (#85), PR 3 + PR 4 combined (#95). Home on demand postponed (#88).
  - Backend: Create form APIs (#92, migration 0039), browse region + Explore filters + Home sections (#97, migration 0040, ADR 0027), T-W8.01 weighted + MMR ranker (#103), username/password change + profile location (#105, migration 0041), host attendance verification reminders (#107), T-W8.02 shortfall warning (#108, ADR 0029), account deletion backend (#115, migration 0042, ADR 0028), security cleanups (#122), T-W8.04 PR 1 ADR 0030 + `levels-v1` (#123), T-W8.04 PR 2 teams backend (#126, migration 0043).
  - Web: second release (#109: shorter Create form #98, failed page download retry #99, ActivityPanel + context menu #101, Home + Explore + `/search` redirect #102, browse region picker + Edit profile reorder/preview #106), Settings › Account (username, password) + profile location + 90-day old username redirect (#112), Create/Manage form wired to #92 (#114), T-W8.02 shortfall warning + attendance reminder texts (#117), Delete account page (#121), copy-link everywhere (`ShareDialog` removed) + calendar icons + phone chat Enter-newline (#125).
  - Android: A1.00 to A1.08 (#67, #68, #70, #71, #87, #89, #90, #91, #93, #94, #104), A1.09 browse region + Home + onboarding (#110), A1.10 icon/launch screen + Account info/password + Edit profile with location/preview (#111), A1.11 Create/edit forms (#116), A1.12 Explore filters/count/live search (#118), A1.13 activity sheet (#120), A1.14 shortfall warning & attendance reminder texts (#124), A1.15 Delete account & "Deleted user" (#128).
  - Deploy and pre-deploy security: Azure prod compose, Nginx, TLS, runbook (#96), pre-deploy T-W7.05 security audit + INV-06/18/21/24/25 tests (#100), `/download/` versioned APK hosting (#113), docs sync (#119).
- **New owner order (2026-12-25, supersedes the remaining D-40 sequence):**
  1. **Delete account page**: **done** (backend #115, web #121, Android #128, ADR 0028);
  2. **Automatic teams** (T-W8.04, OpenSkill, D-42; [ADR 0030](docs/adr/0030-teams-and-hidden-ratings.md) accepted, [plan](docs/plans/t-w8.04.md): PR 1 done #123, PR 2 teams backend done #126, PR 3 results/ratings + web/Android UI todo);
  3. **Activity photo banner** ([ADR 0031](docs/adr/0031-activity-photo-banner.md) accepted 2026-12-26; migration uses the next available number at merge time; backend starts on owner's signal);
  4. **Android App catch-up to web** (activity sheet done #120, shortfall warning & attendance reminder texts done #124, Delete account done #128; remaining: long-press context menu, teams, photo banner, real FCM push, signed APK with next `versionCode` and real-phone checks);
  5. **Update the live website** only after all four items above are complete.
- The formal online experiment module, research consent flow (T-W8.08), online experiment arms/interventions, and pseudonymised research exports will not be built (D-45, superseding D-25's pause). Completed offline research (T-6.01 to T-6.08, `levels-v1`) is unaffected.
- Research: [T-6.08 offline recommendation replay](docs/plans/t-6.08.md) is done (PR #64). Offline
  RQ1 favours weighted + MMR over both baselines (D-26, D-27).
- Last measured static entry: 215.73 kB gzip (star drawings on demand, local build, 2026-12-24).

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
| D-04 | Tester-round hosting: an Azure for Students VM, a free student domain and Cloudflare (Full strict) with Docker Compose, for one week to one month, then deleted; no tunnels and no Oracle. Only the deploy half of T-W8.06 is brought forward, no research data is collected, and the project lead decides the ethics question (D-41; [options](docs/plans/backend-hosting-options.md), [deployment plan](docs/plans/deploy-azure.md)) | accepted 2026-12-21 (owner); production hosting for the pilot decided later |
| D-05 | Ethics approval route and timeline | pending |
| D-06 | Offline primary metrics: RQ1 NDCG@10, RQ2 Brier score, RQ3 absolute ΔF = F_snake − F_algorithm. RQ3 percentage improvement is secondary (§14.3) | offline confirmed 2026-12-21; online primary metrics will not be built (D-45) |
| D-07 | Web first. Rebuild Android from the finished web (ADR 0010). | accepted 2026-12-10; the freeze ends for planning only under D-25 |
| D-08 | Share previews hide addresses, coordinates, payment notes, participants, chat and cancellation reasons (INV-20) | default; the project lead decides (D-41) |
| D-09 | Owner-only attendance rate = verified attended / (verified attended + verified absent), with “Insufficient records” below three eligible verifications; cancelled activities, waitlist and unaccepted offers, pre-start cancellations, unverified outcomes and unfinished activities are excluded. Beta-Binomial reliability is separate, and cancellations in the last two hours are a separate point-in-time RQ2 feature (§§7.3, 12.2, 12.3) | confirmed 2026-12-21 |
| D-10 | Fees are information only; no payment processing | default; the project lead decides (D-41) |
| D-11 | Python 3.14 and uv (R01). | accepted |
| D-12 | Hosting is per activity and belongs to its creator; there is no organiser account role or UI. Every signed-in user can create and join activities. | accepted 2026-12-10; code in T-W3.01 |
| D-13 | Web and mobile share one lockfile and are verified separately. Mobile dependency changes require owner approval. | accepted 2026-12-10 |
| D-14 | Black, white and off-white with GatherX wordmark, semantic status colors and labeled categories. Cover tints are low-saturation. | accepted 2026-12-10; superseded by D-32 (2026-12-22), except the text wordmark, which D-32 keeps |
| D-15 | Attendance badges from host-verified attendance only, awarded once through an outbox event, host verification reminders, a members-only gear checklist and single-choice chat polls, the same in both arms (ADR 0011, system_design 3.1). INV-19 and INV-22 amended; INV-26 to INV-28 added | accepted 2026-12-10 (owner); research conditions for the project lead to decide (D-41); badges superseded by D-30 (ADR 0026), the rest stands |
| D-16 | Web forms use React Hook Form and reusable Zod schemas in `frontend/shared/schemas`. | accepted 2026-12-11 (owner) |
| D-17 | Follow system design §5.3 and the import-linter contracts for module boundaries. | accepted 2026-12-11 (owner) |
| D-18 | Regions owns read-only reference data. Other modules use `regions.service` (ADR 0012). | accepted 2026-12-11 (owner) |
| D-19 | For You v0 and RQ1 logging (ADR 0014, system_design 3.4): default pins come from the onboarding interests, and each request stores its candidates, point-in-time features, v0 score and rank, `ranker_version` and config hash, with joins attributed offline only. Research consent withdrawal deletes the user's recommendation data, exports are pseudonymised, and there is no randomised exposure until decided | accepted 2026-12-11 (owner); randomisation decided: none (D-36, D-37); only "pilot categories first" in the default pins is superseded by D-30 (ADR 0026); research consent flow (T-W8.08) and research exports will not be built (D-45) |
| D-20 | Non-members get null venue address and area centroid coordinates. Hosts, confirmed participants and active offers get venue data (ADR 0013). | accepted 2026-12-11 (owner, option (a)) |
| D-21 | RSVP locks the activity first, then sorted users, with one deadlock retry; mail has its own queue (ADR 0015). Snapshot storage requires active consent, and matching snapshots may be reused for ten minutes. | accepted 2026-12-13 (owner) |
| D-22 | RQ3 production uses snake-start local search; GA is a comparison method, memetic GA is declined, and v1/v2 are reported as measured. `levels-v1` (three discrete levels, D-31) supports it: local search better than snake in 228 of 360 cases, same in 132, worse in none. E-RQ3 (snake versus local search) is exploratory; offline benchmarks supply the primary evidence. | confirmed 2026-12-21 |
| D-23 | RQ2 evidence: Kaggle model comparison, GatherX synthetic T-24h/T-2h workflow checks, and a preliminary GatherX pilot. Report domain shift and scope Kaggle results to appointments. | confirmed 2026-12-21 |
| D-24 | RQ2 production risk (§12, ADR 0024): Beta-Binomial reliability with a prior of ten virtual appointments centred on the GatherX training-period no-show rate, whose posterior W8 uses for group shortfall risk and individual intervention thresholds such as p < 0.70. LR, LightGBM and CatBoost remain comparison methods, and all results are reported as measured | confirmed 2026-12-21 |
| D-25 | Phase adjustment: the online pilot (Phase 7) and the pilot-only parts of W8 (experiment arms, interventions, research consent, research exports and D-06's online metrics) wait until the owner finds testers and confirms the ethics requirements; offline research and the rest of W8 continue. Android (A1) is unfrozen and runs continuously from A1.01 to A1.08, then the pre-deploy security tasks and the deployment, with each PR merged before the next one opens | accepted 2026-12-21 (owner); order amended 2026-12-21; superseded in part 2026-12-22: the order by D-31, the research and admin UI by the server CLI (D-30), and parts of T-W8.02 and T-W8.04 brought forward for everyone (D-31); pilot-only research parts (Phase 7, experiment arms, interventions, research consent and research exports) superseded by D-45 (will not be built, 2026-12-26) |
| D-26 | T-6.08 offline RQ1 replay ([plan](docs/plans/t-6.08.md)): label = confirmed RSVP within 24 h of the request and before the start, on a separate simulator (three seeds of 600 users, 600 activities and 120 days, split 60/20/20 by date) whose independently generated preferences limit what it can show. §11 weights and MMR λ were fixed, only the normalisation rules were chosen on development and validation, and the test fold was evaluated once | accepted 2026-12-21 (owner); results published 2026-12-21 (PR #64) |
| D-27 | During the pilot pause T-W8.01 replaces the v0 ranker with weighted + MMR for everyone, with no experiment arm, and recommendation logging continues. Reason: offline RQ1 (D-26) gave weighted + MMR 0.478 NDCG@10 against 0.265 (chronological) and 0.279 (popularity) in a simulated world ([limits](docs/plans/t-6.08.md)) | accepted 2026-12-21 (owner) |
| D-28 | A1 plan decisions ([plan](docs/plans/a1.md)): ADR 0025 unfreezes Android; `/ws-tickets` accepts a Bearer token, `/ws/me` skips the Origin check only for Bearer tickets (with tests), and A1.08 removes `/ws/activities/{id}`. Push uses Expo Push with FCM, set up in A1.06 | accepted 2026-12-21 (owner) |
| D-29 | A1 plan decisions, second round ([plan](docs/plans/a1.md) sections 8 and 9): the `Pixel_8_Pro` emulator (API 36) driven by the agent, JDK 17, the section 6 dependencies, push text in en, zh-CN and ms, a sideloaded release APK with the key outside the repository and a tested backup, and a CMake staging plugin for Windows path length. English screenshots per A1 PR (zh-CN and ms checked by tests); the OPPO Reno 13 only for one final check after deployment, with the ColorOS push tests | accepted 2026-12-21 (owner); items 10 and 11 amended 2026-12-21; item 10 screenshots amended 2026-12-22; order superseded by D-31 |
| D-30 | One user type, broad categories, levels, no badges ([ADR 0026](docs/adr/0026-one-user-type-categories-levels.md), system_design 3.21): no account roles and no admin UI, the owner's server CLI instead (T-W8.05), no reporting or blocking; twelve broad categories with no subtypes, pilots Sports and Tabletop Games; a host-chosen activity level and a level given at RSVP, which never blocks joining; badges removed, host-confirmed attendance kept; RQ3 online uses RSVP levels and OpenSkill stays offline; a one-time breaking API change for PR 3 to PR 6 | accepted 2026-12-22 (owner); PR 3 to PR 6 built (#78 to #81); not built: T-W8.05, T-W8.04; OpenSkill for teams decided by D-42, ADR 0030 |
| D-31 | New order: PR 2, guardrails, PR 3 to PR 6, U0 to U2, T-W8.04, T-W8.01, T-W8.02, U3, A1.03 to A1.08, the pre-deploy security tasks, deploy, testers. The three T-W8 features are the same for everyone: no arms, consent or exports. The RQ3 three-level supplementary experiment comes before T-W8.04 and the RQ1 twelve-category experiment before T-W8.01. Before T-W8.02 goes live the project lead decides the use of attendance data (D-41); its plan lists the data used, retention and handling after account deletion. Each feature starts with a plan | accepted 2026-12-22 (owner); changes the D-25 and D-29 order; order superseded by D-40 |
| D-32 | The "Observatory" look ([ui-spec](docs/design/ui-spec.md) 2.1): neutral black and grey, a star-chart negative in light theme, a generated star field (its aurora wisp is replaced by D-44), level gold for activities only, teal and violet only for the selection line, focus, links, unread dots and charts, and the text wordmark kept. Icons are coolicons Duotone (MIT) with lucide for small utility icons; Apple's Figma files and design libraries, SF Pro and SF Symbols are not used; activity cards and covers use an optional host photo with a generated placeholder ([ADR 0031](docs/adr/0031-activity-photo-banner.md)), and no other photo is used | accepted 2026-12-22 (owner); supersedes D-14; U0 and U1 built (#83, #84, #85, #95); not built: U2, U3, activity photo banner (ADR 0031 accepted 2026-12-26) |
| D-33 | The activity photo banner comes after PR 6 and before U0, starting with a read-only plan and a new ADR (owner, 2026-12-22). There are no more full mock rounds: Explore, Chat, Create, Profile and the other screens are built straight from ui-spec 2.1 and LAYOUT, and every UI PR carries English screenshots that the owner reviews before merging | accepted 2026-12-22 (owner); changes the D-31 order; the banner's place superseded by D-40 and Current focus; plan approved and ADR 0031 accepted 2026-12-26 |
| D-34 | PR 5 decisions: the twelve old categories move to the broad ones (futsal, badminton, basketball, volleyball, pickleball, table tennis and football to Sports; board games and mahjong to Tabletop Games; hiking to Outdoor & Adventure; running to Fitness & Wellness; karaoke to Music & Performance), `cover_color_key` and `is_team_based` are dropped, `is_outdoor` stays and `asks_level` is yes for Sports, Tabletop Games, Video Games, Outdoor & Adventure, Fitness & Wellness, Music & Performance, Arts & Crafts and Learning & Workshops. The profile charts sit under the header, show with no activity and count host-confirmed attendance only; the heatmap covers 20 weeks with an empty step of #D6D6D6 (light) and #363636 (dark) and a dark top step of #F5F3EE (#F5F5F5 until look PR 1; owner, 2026-12-24); the radar keeps its colours until U1; the share preview uses the generic image. Migration 0036 and PR 6 are deployed together, with no public access between them: 0036 merges interests at the higher self-rated level, which then applies to every activity of the broad category while joins still check `skill_min` and `skill_max`, until PR 6 removes the level check (rehearsal on the dev data: no eligibility change, since every open activity allows levels 1 to 5) | accepted 2026-12-23 (owner); built in PR 5 (migration 0036) |
| D-35 | PR 6 level decisions ([plan](docs/plans/pr6-levels.md)): an RSVP level is seen only by its participant and the host (INV-29); a host's level change posts an unread chat notice with no push or email; a participant changes their level until the start without telling the host; accepting an offer asks nothing; the choice is pre-filled with the last level in the category; the App joins no level-asking activity before U4 and shows one line, while the server still requires the level; the activity level is never null (All levels by default); text only until the U1 gold badge; old recommendation records stay and new ones use `rq1-candidate-v2`; replay-v2 (last level against activity level, plus an ablation) is a T-W8.01 prerequisite; a level for a category that asks none is 422 and a reused key with another level 409; the host's own level is not asked (T-W8.04). Migration 0037 is deployed together with 0036 (D-34) | accepted 2026-12-23 (owner); built in PR 6 (migration 0037) |
| D-36 | Home has no Shuffle and no random recommendations: For You stays the ranked list (D-19, D-26, D-27). This corrects the Home requirement given with the read-only HIG checklist (2026-12-23); nothing was built for it | accepted 2026-12-23 (owner); docs only |
| D-37 | Browse region and For You ([ADR 0027](docs/adr/0027-browse-region-and-for-you.md), system_design 3.23): sign-in and sign-up ask no region; signed in, the person picks all of Malaysia, a state or an area at the top right, default all of Malaysia, stored on the server, seen only by them and shared by Home and Explore. All of Malaysia sets no limit, a state includes all its areas, an area only its own activities; no kilometres, `home_point` or `home_area_id`. "Area" is the database's existing level, not renamed, and old activities need no migration. For You ranks from the interests chosen at sign-up; pins apply to Explore only. New `ranker_version` and feature schema, never pooled with older records. No random batches (K-14 void); weighted ranking and embeddings stay with T-W8.01 | accepted 2026-12-24 (owner); built (#97 backend, #102/#106/#109 web, #110 Android; weighted + MMR in #103) |
| D-38 | Deleting an account ([ADR 0028](docs/adr/0028-account-deletion.md)): password confirmation, no grace period, no download, replacing T-W7.02's 30-day grace; open hosted activities first cancelled or ended; RSVPs of activities that have not started left with promotion, those of started or ended ones kept unchanged; votes deleted from polls that have not ended and kept in ended ones (INV-27); the cleanup is an internal job the server continues by itself; every device signed out and every entry point refusing at once (INV-30); personal data, images and their venue addresses deleted at once; past messages, activities and attendance kept as "Deleted user"; old usernames never reused, the email can register again | accepted 2026-12-24 (owner); done: INV-30 (#86, #100), backend deletion (#115), web page (#121), Android page (#128) |
| D-39 | UI decisions (ui-spec 2.2, LAYOUT; review report section D): an activity opens as a panel over the list (centred on a computer, a sheet from the bottom on a phone, swipe down or the close button), with its own URL, Back returning to the list position, a full page on a direct link or reload, the level chosen in the panel, no address for non-members; Home is For You then the twelve categories with empty ones hidden, no Nearby, This weekend or Free only; Explore takes search and `/search` redirects there, with no region picker inside the page and weekend, free, time, fee, places left and sort in Filters; a right-click and long-press menu with `@radix-ui/react-context-menu` (installed in #101/#109), every item also reachable elsewhere; sharing copies the link and says "Link copied" (`expo-clipboard` installed in #90); Edit profile in the order banner, avatar, display name, bio, location, with Preview, and the duplicates removed from Settings (location is new, region level only); Settings › Account: Account information, Change your password, Delete account; the Push and Email switches cover non-critical notices only and critical ones are always sent; K-5: a username changes once every 30 days, old links redirect for 90 days, old names stay reserved for good, the redirect stops at once when the account is deleted, and a viewer without access sees the same 404; the waiting states of ui-spec section 9.3 | accepted 2026-12-24 (owner); mostly built (#90, #95, #101, #102, #105, #106, #109, #110, #111, #112, #118, #120, #121, #125, #128); still not built: Push switch (backend/web/App) and Android context menu |
| D-40 | New order: the look foundation (U0, U1); the components (U2); the activity card and panel, search, menus, Home, Explore and region; sharing, Edit profile and Settings, with the immediate refusal at every entry point (INV-30) before the account deletion; T-W8.04 teams, T-W8.01 recommendations, T-W8.02 attendance risk; the activity photo banner and the other pages (U3); the App (A1.03 to A1.08, U4); the pre-deploy security tasks, where INV-30 is only rechecked; deployment; the APK QR code | accepted 2026-12-24 (owner); replaces the D-31 and D-33 order; remaining order updated 2026-12-25 in Current focus |
| D-41 | Where a document said to confirm with the supervisor, the project lead decides. Only who decides changes: every privacy and ethics requirement stays (D-01 to D-03 stay as confirmed) | accepted 2026-12-24 (owner) |
| D-42 | Teams (T-W8.04) use OpenSkill, with starting ratings from the three levels. After the host enters the match result, the OpenSkill ratings are updated. The ratings are hidden from everyone. ADR 0030 replaces ADR 0026 decision 6 in part | accepted 2026-12-24 (owner); ADR 0030 accepted 2026-12-25; PR 1 done (#123), PR 2 (teams from the levels, migration 0043) done (#126); results and ratings (PR 3, migration 0044) not built |
| D-43 | The new look, foundation ([plan](docs/plans/u1.md)): five PRs, one open at a time: colours, glass, shadows and radii; type; icons, gold level badge, level picker and radar colours; motion and waiting states; star field. The sign-in brand panel is dark with white stars in both themes and only Home uses the inverted field; the wordmark is Inter 600 and Space Grotesk goes; colour names in the code stay with a mapping table in ui-spec 3.1, radius names change; `.ics` stays as it is; the gap report and plan are one file that every look PR updates. The App's colours and radii follow with its checks and the Android export only, no emulator: an exception for the look PRs and nothing else | accepted 2026-12-24 (owner); PR 1 built; order, aurora and gold changed by D-44 |
| D-44 | The look, second round (changes D-32 and D-43): the aurora, teal to violet, is the light on hover, keyboard focus and press ("you are touching this") on activity cards, the sidebar, Create activity and primary buttons, and is no longer in the star field; never on lists, form fields, chat messages, the chat send button or danger buttons. Main buttons inside a form keep it, also on the sign-in pages (owner, same day). Gold shows an activity's level only: the tag, the line under the picture, the star dust and the placeholder; hover no longer glows gold. Look order: PR 2 card, aurora, level, icons and star field; PR 3 type; PR 4 the other motion and the waiting states. English menus have a capital on the first word only; times stay selectable to the minute; on a phone Enter adds a line in chat and the button sends, changed in code with the Chat page | accepted 2026-12-24 (owner); PR 2 (#84), PR 3 + PR 4 (#95), and phone chat Enter-newline (#89 Android, #125 web) built |
| D-45 | Permanently out of scope (will not be built, not deferred): two-factor authentication / MFA (T-W7.01), Google sign-in (T-W7.06), sessions list/revoke and email change (the remaining parts of T-W7.02; INV-30 immediate refusal, password change and ADR 0028 account deletion stay, and deactivation stays with T-W8.05), QR/GPS check-in (T-W8.03, T-5.03; attendance uses host manual verification only), and the formal online experiment module — research consent flow (T-W8.08), online experiment arms/randomisation and interventions (Phase 7 / `experiment` module / INV-12 / T-W8.05 experiment freeze), and pseudonymised research exports (T-W8.05 / `analytics` exports). Completed offline research (T-6.01 to T-6.08, `levels-v1`) is unaffected. Existing schema/code remnants stay untouched for now | accepted 2026-12-26 (owner) |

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
  protected-files check. (Note: GitHub Actions ran and passed on #113 on 2026-12-25; removing this
  exception waits for the owner's Backlog item "Full CI on `main`".)
  It ends with the Backlog item "Full CI on `main`".

- When upgrading Sonner from 2.0.8, check whether it still injects styles at runtime, whether
  the patch is still needed, and whether it applies to the new version. Rerun the production
  CSP tests, including the styled toast check.
- The invitation Playwright cases (`e2e/invites.spec.ts:235`, seen at 375 light, 768 dark and
  1440 light) can exhaust their 30-second timeout when run with high local concurrency. CI has
  not reproduced it. Investigate the root cause if it occurs in CI.
- Long accessibility tests come close to Playwright's 30-second limit. On 2026-12-24 the one in
  `e2e/activity-page.spec.ts` (6 page loads and 8 scans in one test) ran out of time in two full
  local runs with 8 workers. It also took 26 to 31 seconds on another computer with enough memory
  and only 2 workers (owner), so the test was too long; little free memory only makes it slower.
  It is now two tests with the same scans (#88), and a full run with 8 workers passed. The closest
  to the limit is now "Settings has no axe violations at 375px" (`e2e/settings.spec.ts`), 26 to 27
  seconds; it is split when Settings changes (owner), with the same checks.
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

- W3 review follow-ups: server-approved research consent versions (T-W8.08) will not be built (D-45). Immediate
  token revocation for disabled or deleted accounts (INV-30) was built in #86 and rechecked in #100.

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
  - Legacy `/ws/activities/{id}` removed (ADR 0025, D-28); both Web and Android use `/ws/me`.
  - Review every SQL string built with an f-string; move any outside input to bind parameters:
    **T-W7.05** hardening audit (checked in #100).
- Web ESLint is pinned to 9.39.5 until `eslint-plugin-jsx-a11y` supports ESLint 10.
  New entries on the web lint `LEGACY` exemption list need owner approval.
- Every migration, on the development database and on the deploy: rebuild the backend image
  first, then stop the Celery worker and Beat, then migrate, then start the new worker and Beat,
  then the API. The worker and Beat run the code in their image, so an old image can use a table
  the migration removed (found at 0034, 2026-12-22). Commands: README "Run locally".
- Migration 0011 (T-W0.05) must run with the Celery worker and Beat stopped: it may cancel a
  duplicate `processing` task. Reminder push keys now end in `:v{rsvp_version}`, so a reminder
  in flight across the deploy can be pushed twice (accepted, §10.2).
- Joining activity A from an invitation, going to B while it is pending and returning to A: if
  reading the preview then fails, A shows the error until the page is reloaded. Found in #82, not
  fixed and not tested (owner, 2026-12-24).
- Old and new token values of the look: [u1.md](docs/plans/u1.md). The archived monochrome checklist
  (docs/plan_history.md#archived-plan-notes) is history only.
- Design follow-up (D-32): widen the 80 px rail if the 14 px wordmark reads too small.
  Keep the original prototype reference PNGs untracked.

- T-W1.08 limits: CSS menu animation restarts if interrupted. Glass contrast was checked
  against the page background. (The sign-in QR target `/download/` is now served by Nginx in #113.)
- i18n: the human review of zh-CN and ms, arranged by the owner before deployment (T-W7.04), is
  pending. New zh-CN and ms text is marked for review in `frontend/shared/i18n/review.json`: ms in
  full, zh-CN only the texts added or changed since look PR 2 (owner, 2026-12-22; #106 keys still
  to add to `review.json`). Tests and `/dev/ui` are the permanent hard-coded UI text exemptions.
- Nginx production config is now in `infra/nginx/gatherx.conf` (#96, `/download/` in #113), with
  SPA fallback, `/share/` and `/media/` forwarding; live share preview verification on the real
  server still waits for the pilot/deploy check.
- T-W8.02 pilot research export (`cancelled_after_start` extraction and excluding host removals)
  will not be built (D-45). People are not told yet that their attendance is used for shortfall
  warnings: add one sentence next to the show-up rate and in the letter to testers (#108).
- Push notification switch (#105): the Push notification switch is not built yet. (Both
  `POST /auth/change-password` and `POST /auth/reset-password` now revoke old devices.)
- Android build & release follow-ups (#90, #94, #104, #110, #111):
  - `react-native-screens` 4.26.2 carries the patch of #4413; remove it from 4.28.0 on (#104).
  - Before the signed build, delete `frontend/mobile/android/build/generated/autolinking/` and check
    that the APK contains the patched library (#104).
  - `decode-uri-component` 0.2.2 and `domutils` 3.2.2 stay for now (also recorded in
    `docs/security/asvs-l1.md`); recheck at the next Expo upgrade (#104).
  - For approval: the shared `calendarDayFormatter` could use `zh-Hans-CN` itself, and the app's
    wrapper could go (#104).
  - A copied link on Android opens the browser, not the app, until App Links exist (D-04, #90).
  - Every later APK needs a higher `versionCode` (1 shipped in A1.09, #110; next is 2, #111) or
    Android will not install it as an update.
  - Signed APK, TalkBack, zh-CN and ms layout, and a real phone check are still owed (#94).
- Three small problems found in #81 (owner, 2026-12-24):
  - The INV-29 test finds level fields by their known names only; a level under another field
    name would pass it. With T-W8.05.
  - A write endpoint that declares no response model escapes the INV-29 reply check. With T-W8.05.
  - `ExploreRoute` "saves the interests and pins together" failed once in 70 full local runs
    (the error text was not kept), and in that test the interests are still the old data after the
    save. Handled in the Explore work (#102/#109).
- Account deletion (ADR 0028): the check every ten minutes takes the 100 oldest unfinished cleanups.
  If 100 of them kept failing, an account after them would get no new attempt once its own five are
  used up. Found in #115, not fixed (owner, 2026-12-25).

## Later (after the web and the app are done)

- Sentry (error tracking), Prometheus and Grafana (CPU, memory, API metrics). Use their built-in
  dashboards; do not build a custom dashboard.

## Web track

Scope and acceptance are in the [web roadmap](docs/plans/web-roadmap.md).

```
W7 security     T-W7.01 will not be built (D-45) | T-W7.02 done (INV-30 #86, password change #105/#111/#112, account deletion backend #115, web #121 & Android #128; sessions list/revoke and email change will not be built, D-45; deactivate via T-W8.05) | T-W7.03 todo | T-W7.04 todo | T-W7.05 partial (pre-deploy security audit and INV-06/18/21/24/25 tests done #100; share-click rate limit done #122; Lighthouse, outbox raw-SQL migration, proxy IP masking todo) | T-W7.06 will not be built (D-45)
ADR 0026        PR 2 docs done (#75) | guardrails done (#76, docs/plans/guardrails.md) | PR 3 roles done (#78) | PR 4 badges done (#79) | PR 5 categories and profile statistics done (#80; D-34) | PR 6 levels done (#81; D-35) | DB at migration 0043 (#126)
Discover        done on web (#97, #101, #102, #106 via #109) and partial on Android (Home/browse region #110, Explore #118, activity sheet #120; context menu todo)
Create form     done (#92 backend, #98/#109 & #114 web, #116 Android)
Share and edit  partial: Edit profile + location + Account info + Change password done (#105, #106/#109, #111, #112); Delete account done (#115 backend, #121 web, #128 Android); Copy-link share done everywhere (#90 Android, #101/#109 web panel/menu, #125 web full page & chat, ShareDialog removed); Push switch todo
Photos          activity photo banner todo ([ADR 0031](docs/adr/0031-activity-photo-banner.md) accepted 2026-12-26; migration uses the next available number at merge time)
UI              U0 done (docs/plans/u1.md) | U1 done (#83, #84, #85, #95; retry for failed page download #99/#109; Home on demand postponed #88) | U2 todo | U3 partial (small details #125) | U4 in progress with Android catch-up
W8 research     T-W8.01 done (#103) | T-W8.02 done (#108 backend, #117 web, #124 Android; scheduled predictions, interventions and research export will not be built, D-45) | T-W8.03 will not be built (D-45; host manual attendance verification only) | T-W8.04 in_progress ([plan](docs/plans/t-w8.04.md): PR 1 ADR 0030 and the three-level experiment `levels-v1` done (#123), PR 2 teams backend with migration 0043 done (#126), PR 3 results and ratings with migration 0044 todo) | T-W8.05 server CLI todo (deactivate account, take down activity, attendance audit; INV-30 refusal done #86/#100; experiment freeze and research exports will not be built, D-45) | T-W8.06 partial (tester deploy #96 and `/download/` #113 done; operational checks remain; pilot-only experiment/consent/study-end steps will not be built, D-45) | T-W8.07 todo | T-W8.08 will not be built (D-45)
A1 Android      A1.00 done (#67, #68) | A1.01 done (#70) | A1.02 done (#71) | A1.03 done (#87) | A1.04 done (#90) | A1.05 done (#89) | A1.06 done (#91; real FCM push todo) | A1.07 done (#93) | A1.08 done (#94, #104; signed APK, TalkBack, zh-CN/ms layout and real phone owed; `/ws/activities/{id}` removed #122) | A1.09 done (#110) | A1.10 done (#111) | A1.11 done (#116) | A1.12 done (#118) | A1.13 done (#120) | A1.14 done (#124) | A1.15 done (#128) | catch-up todo (context menu, teams, photo banner)
W8 pilot parts  will not be built (D-45, supersedes D-25): experiment module/arms, interventions, research consent (T-W8.08), research exports
```

Backlog (owner, 2026-12-16: not scheduled before T-W2.05)

- Full CI on `main` (owner, 2026-12-24), from January 1, 2027, when the Actions minutes are back:
  - Start the CI workflow on `main` once with `workflow_dispatch`. When it passes, delete the
    temporary merge rule ("Temporary Actions quota exception" in Known issues).
  - A manual run has no commit to compare with, so it skips the "Guard commits and files" step and
    always runs the mobile tests. The first PR after the reset confirms that step, and that the mobile
    tests run only when `frontend/mobile` or `frontend/shared` changed. Check `lint:shared` in both.
  - Then the owner adds the required status checks to the `main` ruleset
    ([guardrails N8](docs/plans/guardrails.md#n8-github-ruleset-owner)).

- The light sweep when a card opens (ui-spec 3.7, checklist item 38): built on web as white (#101/#109); Android sheet still todo.

- Home on demand: postponed until after the deployment (owner, 2026-12-24, #88). The static entry
  is 215.7 kB, under the limit of 250 kB. The code is on the local branch `perf/web-home-on-demand`.
  (Retry for a failed page download was built separately in #99/#109.)
  Original plan notes: Home leaves the static entry; its code starts early for a signed-in person
  who opens Home, and is there before the sign-in page moves on to Home. No blank page, flicker or
  visible loading screen on Home or between pages; Explore must not get slower, or the measured
  time is reported; a failed download shows a retry, with tests. Report the entry size and the
  slow-network times of Home, Explore and sign-in, before and after, medians of at least five.
  Record the approval and the reason in [w5-exit.md](docs/plans/w5-exit.md).

- T-W6.05 profile sharing: deferred by the owner. It is outside the research scope. Offline
  research takes priority.

- Optional Refined Mono polish at the end if time allows: C01 (desktop sign-in brand card)
  and C11 (first-screen review action on desktop Create).

- Account deletion: decided by ADR 0028 (D-38; no data download). Done across backend (#115, migration 0042), web (#121), and Android (#128). The research consent flow (T-W8.08) will not be built (D-45).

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
  - Web layer rules not yet in lint (owner, 2026-12-22; handled in U2): 87 imports of a
    feature's `api` from `features/*/components` (L3 in ui-spec section 1.2), plus 10 files with
    `useMutation`, 8 with `useQueryClient`, 2 with `useNavigate` and 1 with `useQuery`; and 108
    imports of another feature's internal files. Details and the other later guardrails, the
    Claude Code Stop hook included: [guardrails plan](docs/plans/guardrails.md#later).

- Invariants `test_invXX_*` coverage:
  - Pre-deploy invariant tests **done**: INV-06, INV-18, INV-21, INV-24, INV-25 and INV-30 recheck (#100); INV-13 backend test (#108).
  - Can wait:
    - INV-09: back with ADR 0030 (a result changes each rating at most once); its test comes with
      T-W8.04 PR 3, as does the one for INV-31 (ratings never leave the server).
    - INV-12: online experiment module will not be built (D-45; completed offline research configs stay immutable per AGENTS.md).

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
- T-3.04 mobile discovery: frozen, replaced by A1.03 (done, #87; updated by A1.09 #110 and A1.12 #118)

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
- T-5.03 QR and GPS check-in: will not be built (D-45; host manual attendance verification only)
- T-5.04 attendance labels and verification (migration 0009): done (closed by owner 2026-12-22, merged in PR #2)
- T-5.05 WebSocket hub `/ws/activities/{id}`: done (closed by owner 2026-12-22, merged in PR #2);
  replaced by `/ws/me` and removed (D-28)

Phase 6 Research offline (SIDE)
- T-6.01 synthetic generator ([plan](docs/plans/t-6.01.md)): done (used by T-6.03 to T-6.08)
- T-6.04 prior-strength sensitivity ([appendix](docs/plans/t-6.04-followup.md#appendix-sensitivity-to-prior-strength)): done, merged in PR #63
- T-6.08 recommendation scoring, MMR, offline harness ([plan](docs/plans/t-6.08.md)): done, merged in PR #64 (D-26)

Phase 7 Research online: will not be built (D-45; online experiment arms, interventions, research consent and research exports cut; product features T-W8.01, T-W8.02 and T-W8.04 ship for everyone without arms, and completed Phase 6 offline research is unaffected).
Phase 8 Product: T-8.02 and T-8.03 via T-W8.05; T-8.04 SHAP (P1) todo.
Phase 9 Release: T-9.01 to T-9.04 via T-W8.06; T-9.05 APK via A1 (unfrozen, D-25; signed release APK in A1.08).
Phase 10 Pilot and thesis: human-led.

## Session log (up to 3)

```
date       | task    | result                                                          | next
2026-12-25 | Docs sync | Synced PLAN.md, ui-spec.md, LAYOUT.md, system_design.md, web_architecture.md, a1.md, u1.md and web-roadmap.md with main (#86 to #118); recorded all PR notes and the new owner order | Delete account page (web & App), then teams (T-W8.04), activity photo banner, App catch-up, then website re-deploy
2026-12-26 | T-W8.04 PR 1 and PR 2 | #123: ADR 0030 accepted (teams with hidden OpenSkill ratings, replaces ADR 0026 decision 6 in part), RQ3 on three levels rerun as `levels-v1`, equal to the owner's results. #126: backend of teams from the levels, migration 0043, system_design 3.26, roster token and limit on suggestions; #125 removed `ShareDialog` on web; #128 added Android Delete account | PR 3 (results and ratings, migration 0044) when the owner starts it, and the team pages on web and Android
2026-12-26 | ADR 0031 & D-45 | ADR 0031 accepted (activity photo banner; migration uses next available number at merge time); D-45 marks MFA (T-W7.01), Google sign-in (T-W7.06), sessions list & email change (T-W7.02 remainder), QR/GPS check-in (T-W8.03, T-5.03), and the formal online experiment module (T-W8.08 research consent, online experiment arms/interventions, research exports) as will not be built; synced system_design 3.27, ADRs, ui-spec, web-roadmap, a1.md, web_architecture, u1.md and PLAN.md | Activity photo backend when the owner signals
```
