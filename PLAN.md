# PLAN.md

Status, decisions and open points of GatherX. The design is in `docs/architecture/system_design.md`; a
design change starts with an ADR in `docs/adr/`, never here.

Task numbers (`T-x.yy`, `T-Wx.yy`, `A1.xx`), PR numbers and commit ids in the documents come from the original
private repository. So do the finished plans that the ADRs name (`web-roadmap.md`, `a1.md` and others): they stayed
there, and what is still needed from them is in the design, `frontend/mobile/README.md` and `infra/deploy/`.

## Status (2026-12-30)

The planned features are built on the backend, the web and Android. The database is at migration `0047`.

| Feature | Backend | Web | Android |
|---|---|---|---|
| Sign-up, email verification, password reset and change, username | done | done | done |
| Onboarding, Home, Explore, browse region | done | done | done |
| Create and edit, drafts, activity photo | done | done | done |
| RSVP, levels, waitlist, invitations, Copy link | done | done | done |
| Manage, members, attendance confirmation, shortfall warning | done | done | done |
| Automatic teams, results, hidden ratings | done | done | done |
| Chat, polls, gear checklist | done | done | done |
| Calendar, reminders, notifications | done | done | done |
| Phone push | done | not planned | done, not yet seen on a real phone |
| Profile, statistics, settings, account deletion | done | done | done |
| Server commands for the owner | done | not planned | not planned |

### Before the project ends

- [ ] Update the live site to this version (`infra/deploy/runbook.md`, section 7; migrations `0041` to `0047`).
- [ ] Build the signed APK (`versionCode` 2) and publish it (runbook, section 4A).
- [ ] Check the App on a real phone (OPPO Reno 13): push, dark theme, large text, Chinese and Malay, TalkBack.
- [ ] Take English App screenshots for the report.
- [ ] After the project: end the test and delete the server and its data (runbook, section 11).

## Decisions

"The owner" and "the project lead" are the author. A later decision replaces an earlier one where it says so.

| ID | Decision | Status |
|---|---|---|
| D-01 | RQ2 x RQ3 2x2 factorial randomisation (§14) | confirmed with the supervisor; not used since D-45 |
| D-02 | Attendance labels with `unknown` and organiser verification (§7.3) | confirmed with the supervisor |
| D-03 | Pilot framed as feasibility study; effect sizes with CIs (§14.4) | confirmed with the supervisor; not used since D-45 |
| D-04 | Tester-round hosting: an Azure for Students VM, a free student domain and Cloudflare (Full strict) with Docker Compose, for one week to one month, then deleted; no tunnels and no Oracle. Only the deploy half of T-W8.06 is brought forward, no research data is collected, and the project lead decides the ethics question (D-41, [deployment plan](infra/deploy/azure.md)) | accepted 2026-12-21 (owner); live since 2026-12-24 |
| D-05 | Ethics approval route and timeline | open; no research data is collected from people, because the online study was cut (D-45) |
| D-06 | Offline primary metrics: RQ1 NDCG@10, RQ2 Brier score, RQ3 absolute ΔF = F_snake − F_algorithm. RQ3 percentage improvement is secondary (§14.3) | offline confirmed 2026-12-21; online primary metrics will not be built (D-45) |
| D-07 | Web first. Rebuild Android from the finished web (ADR 0010). | accepted 2026-12-10; the freeze ends for planning only under D-25 |
| D-08 | Share previews hide addresses, coordinates, payment notes, participants, chat and cancellation reasons (INV-20) | kept as built |
| D-09 | Owner-only attendance rate = verified attended / (verified attended + verified absent), with “Insufficient records” below three eligible verifications; cancelled activities, waitlist and unaccepted offers, pre-start cancellations, unverified outcomes and unfinished activities are excluded. Beta-Binomial reliability is separate, and cancellations in the last two hours are a separate point-in-time RQ2 feature (§§7.3, 12.2, 12.3) | confirmed 2026-12-21 |
| D-10 | Fees are information only; no payment processing | kept as built |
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
| D-26 | T-6.08 offline RQ1 replay ([record](docs/research/rq1-recommendation.md)): label = confirmed RSVP within 24 h of the request and before the start, on a separate simulator (three seeds of 600 users, 600 activities and 120 days, split 60/20/20 by date) whose independently generated preferences limit what it can show. §11 weights and MMR λ were fixed, only the normalisation rules were chosen on development and validation, and the test fold was evaluated once | accepted 2026-12-21 (owner); results published 2026-12-21 |
| D-27 | During the pilot pause T-W8.01 replaces the v0 ranker with weighted + MMR for everyone, with no experiment arm, and recommendation logging continues. Reason: offline RQ1 (D-26) gave weighted + MMR 0.478 NDCG@10 against 0.265 (chronological) and 0.279 (popularity) in a simulated world (limits) | accepted 2026-12-21 (owner) |
| D-28 | A1 plan decisions: ADR 0025 unfreezes Android; `/ws-tickets` accepts a Bearer token, `/ws/me` skips the Origin check only for Bearer tickets (with tests), and A1.08 removes `/ws/activities/{id}`. Push uses Expo Push with FCM, set up in A1.06 | accepted 2026-12-21 (owner) |
| D-29 | A1 plan decisions, second round : the `Pixel_8_Pro` emulator (API 36), JDK 17, the section 6 dependencies, push text in en, zh-CN and ms, a sideloaded release APK with the key outside the repository and a tested backup, and a CMake staging plugin for Windows path length. English screenshots per A1 PR (zh-CN and ms checked by tests); the OPPO Reno 13 only for one final check after deployment, with the ColorOS push tests | accepted 2026-12-21 (owner); items 10 and 11 amended 2026-12-21; item 10 screenshots amended 2026-12-22; order superseded by D-31 |
| D-30 | One user type, broad categories, levels, no badges ([ADR 0026](docs/adr/0026-one-user-type-categories-levels.md), system_design 3.21): no account roles and no admin UI, the owner's server CLI instead (T-W8.05), no reporting or blocking; twelve broad categories with no subtypes, pilots Sports and Tabletop Games; a host-chosen activity level and a level given at RSVP, which never blocks joining; badges removed, host-confirmed attendance kept; RQ3 online uses RSVP levels and OpenSkill stays offline; a one-time breaking API change for PR 3 to PR 6 | accepted 2026-12-22 (owner); built; OpenSkill for teams decided by D-42, ADR 0030 |
| D-31 | New order: PR 2, guardrails, PR 3 to PR 6, U0 to U2, T-W8.04, T-W8.01, T-W8.02, U3, A1.03 to A1.08, the pre-deploy security tasks, deploy, testers. The three T-W8 features are the same for everyone: no arms, consent or exports. The RQ3 three-level supplementary experiment comes before T-W8.04 and the RQ1 twelve-category experiment before T-W8.01. Before T-W8.02 goes live the project lead decides the use of attendance data (D-41); its plan lists the data used, retention and handling after account deletion. Each feature starts with a plan | accepted 2026-12-22 (owner); changes the D-25 and D-29 order; order superseded by D-40 |
| D-32 | The "Observatory" look ([ui-spec](docs/design/ui-spec.md) 2.1): neutral black and grey, a star-chart negative in light theme, a generated star field (its aurora wisp is replaced by D-44), level gold for activities only, teal and violet only for the selection line, focus, links, unread dots and charts, and the text wordmark kept. Icons are coolicons Duotone (MIT) with lucide for small utility icons; Apple's Figma files and design libraries, SF Pro and SF Symbols are not used; activity cards and covers use an optional host photo with a generated placeholder ([ADR 0031](docs/adr/0031-activity-photo-banner.md)), and no other photo is used | accepted 2026-12-22 (owner); supersedes D-14; built, with the photo of ADR 0031 |
| D-33 | The activity photo banner comes after PR 6 and before U0, starting with a read-only plan and a new ADR (owner, 2026-12-22). There are no more full mock rounds: Explore, Chat, Create, Profile and the other screens are built straight from ui-spec 2.1 and LAYOUT, and every UI PR carries English screenshots that the owner reviews before merging | accepted 2026-12-22 (owner); changes the D-31 order; the photo is built (ADR 0031) |
| D-34 | PR 5 decisions: the twelve old categories move to the broad ones (futsal, badminton, basketball, volleyball, pickleball, table tennis and football to Sports; board games and mahjong to Tabletop Games; hiking to Outdoor & Adventure; running to Fitness & Wellness; karaoke to Music & Performance), `cover_color_key` and `is_team_based` are dropped, `is_outdoor` stays and `asks_level` is yes for Sports, Tabletop Games, Video Games, Outdoor & Adventure, Fitness & Wellness, Music & Performance, Arts & Crafts and Learning & Workshops. The profile charts sit under the header, show with no activity and count host-confirmed attendance only; the heatmap covers 20 weeks with an empty step of #D6D6D6 (light) and #363636 (dark) and a dark top step of #F5F3EE (#F5F5F5 until look PR 1; owner, 2026-12-24); the radar keeps its colours until U1; the share preview uses the generic image. Migration 0036 and PR 6 are deployed together, with no public access between them: 0036 merges interests at the higher self-rated level, which then applies to every activity of the broad category while joins still check `skill_min` and `skill_max`, until PR 6 removes the level check (rehearsal on the dev data: no eligibility change, since every open activity allows levels 1 to 5) | accepted 2026-12-23 (owner); built in PR 5 (migration 0036) |
| D-35 | PR 6 level decisions: an RSVP level is seen only by its participant and the host (INV-29); a host's level change posts an unread chat notice with no push or email; a participant changes their level until the start without telling the host; accepting an offer asks nothing; the choice is pre-filled with the last level in the category; the App joins no level-asking activity before U4 and shows one line, while the server still requires the level; the activity level is never null (All levels by default); text only until the U1 gold badge; old recommendation records stay and new ones use `rq1-candidate-v2`; replay-v2 (last level against activity level, plus an ablation) is a T-W8.01 prerequisite; a level for a category that asks none is 422 and a reused key with another level 409; the host's own level is not asked (T-W8.04). Migration 0037 is deployed together with 0036 (D-34) | accepted 2026-12-23 (owner); built in PR 6 (migration 0037) |
| D-36 | Home has no Shuffle and no random recommendations: For You stays the ranked list (D-19, D-26, D-27). This corrects the Home requirement given with the read-only HIG checklist (2026-12-23); nothing was built for it | accepted 2026-12-23 (owner); docs only |
| D-37 | Browse region and For You ([ADR 0027](docs/adr/0027-browse-region-and-for-you.md), system_design 3.23): sign-in and sign-up ask no region; signed in, the person picks all of Malaysia, a state or an area at the top right, default all of Malaysia, stored on the server, seen only by them and shared by Home and Explore. All of Malaysia sets no limit, a state includes all its areas, an area only its own activities; no kilometres, `home_point` or `home_area_id`. "Area" is the database's existing level, not renamed, and old activities need no migration. For You ranks from the interests chosen at sign-up; pins apply to Explore only. New `ranker_version` and feature schema, never pooled with older records. No random batches (K-14 void); weighted ranking and embeddings stay with T-W8.01 | accepted 2026-12-24 (owner); built |
| D-38 | Deleting an account ([ADR 0028](docs/adr/0028-account-deletion.md)): password confirmation, no grace period, no download, replacing T-W7.02's 30-day grace; open hosted activities first cancelled or ended; RSVPs of activities that have not started left with promotion, those of started or ended ones kept unchanged; votes deleted from polls that have not ended and kept in ended ones (INV-27); the cleanup is an internal job the server continues by itself; every device signed out and every entry point refusing at once (INV-30); personal data, images and their venue addresses deleted at once; past messages, activities and attendance kept as "Deleted user"; old usernames never reused, the email can register again | accepted 2026-12-24 (owner); done: INV-30, backend deletion, web page, Android page |
| D-39 | UI decisions (ui-spec 2.2, LAYOUT; review report section D): an activity opens as a panel over the list (centred on a computer, a sheet from the bottom on a phone, swipe down or the close button), with its own URL, Back returning to the list position, a full page on a direct link or reload, the level chosen in the panel, no address for non-members; Home is For You then the twelve categories with empty ones hidden, no Nearby, This weekend or Free only; Explore takes search and `/search` redirects there, with no region picker inside the page and weekend, free, time, fee, places left and sort in Filters; a right-click and long-press menu with `@radix-ui/react-context-menu` (web only), every item also reachable elsewhere; sharing copies the link and says "Link copied" (`expo-clipboard`); Edit profile in the order banner, avatar, display name, bio, location, with Preview, and the duplicates removed from Settings (location is new, region level only); Settings › Account: Account information, Change your password, Delete account; the Push and Email switches cover non-critical notices only and critical ones are always sent; K-5: a username changes once every 30 days, old links redirect for 90 days, old names stay reserved for good, the redirect stops at once when the account is deleted, and a viewer without access sees the same 404; the waiting states of ui-spec section 9.3 | accepted 2026-12-24 (owner); built; the card menu is web only |
| D-40 | New order: the look foundation (U0, U1); the components (U2); the activity card and panel, search, menus, Home, Explore and region; sharing, Edit profile and Settings, with the immediate refusal at every entry point (INV-30) before the account deletion; T-W8.04 teams, T-W8.01 recommendations, T-W8.02 attendance risk; the activity photo banner and the other pages (U3); the App (A1.03 to A1.08, U4); the pre-deploy security tasks, where INV-30 is only rechecked; deployment; the APK QR code | accepted 2026-12-24 (owner); replaces the D-31 and D-33 order; finished |
| D-41 | Where a document said to confirm with the supervisor, the project lead decides. Only who decides changes: every privacy and ethics requirement stays (D-01 to D-03 stay as confirmed) | accepted 2026-12-24 (owner) |
| D-42 | Teams (T-W8.04) use OpenSkill, with starting ratings from the three levels. After the host enters the match result, the OpenSkill ratings are updated. The ratings are hidden from everyone. ADR 0030 replaces ADR 0026 decision 6 in part | accepted 2026-12-24 (owner); ADR 0030 accepted 2026-12-25; built (migrations 0043 and 0044) |
| D-43 | The new look, foundation: five PRs, one open at a time: colours, glass, shadows and radii; type; icons, gold level badge, level picker and radar colours; motion and waiting states; star field. The sign-in brand panel is dark with white stars in both themes and only Home uses the inverted field; the wordmark is Inter 600 and Space Grotesk goes; colour names in the code stay with a mapping table in ui-spec 3.1, radius names change; `.ics` stays as it is; the gap report and plan are one file that every look PR updates. The App's colours and radii follow with its checks and the Android export only, no emulator: an exception for the look PRs and nothing else | accepted 2026-12-24 (owner); built; order, aurora and gold changed by D-44 |
| D-44 | The look, second round (changes D-32 and D-43): the aurora, teal to violet, is the light on hover, keyboard focus and press ("you are touching this") on activity cards, the sidebar, Create activity and primary buttons, and is no longer in the star field; never on lists, form fields, chat messages, the chat send button or danger buttons. Main buttons inside a form keep it, also on the sign-in pages (owner, same day). Gold shows an activity's level only: the tag, the line under the picture, the star dust and the placeholder; hover no longer glows gold. Look order: PR 2 card, aurora, level, icons and star field; PR 3 type; PR 4 the other motion and the waiting states. English menus have a capital on the first word only; times stay selectable to the minute; on a phone Enter adds a line in chat and the button sends, changed in code with the Chat page | accepted 2026-12-24 (owner); built |
| D-45 | Permanently out of scope (will not be built, not deferred): two-factor authentication / MFA (T-W7.01), Google sign-in (T-W7.06), sessions list/revoke and email change (the remaining parts of T-W7.02; INV-30 immediate refusal, password change and ADR 0028 account deletion stay, and deactivation stays with T-W8.05), QR/GPS check-in (T-W8.03, T-5.03; attendance uses host manual verification only), and the formal online experiment module — research consent flow (T-W8.08), online experiment arms/randomisation and interventions (Phase 7 / `experiment` module / INV-12 / T-W8.05 experiment freeze), and pseudonymised research exports (T-W8.05 / `analytics` exports). Completed offline research (T-6.01 to T-6.08, `levels-v1`) is unaffected. Existing schema/code remnants stay untouched for now | accepted 2026-12-26 (owner) |

## Known limits

Product

- The Malay texts were drafted by machine and have not been read by a native speaker; the Chinese texts were
  checked by the author. `frontend/shared/i18n/review.json` lists them (T-W7.04).
- An edit that changes the time and lowers the places in one step can be refused although two separate edits
  would pass.
- Create does not show that the gear list of a draft was changed on another device.
- A copied link opens the browser on Android, not the App (no App Links, D-04).
- A venue belongs to the person who created it (T-W3.01), so one real place can exist more than once.
- If the preview of an invitation fails to load after going back and forth between two activities, the page
  shows the error until it is reloaded.
- A category must not be set inactive before create, pins, recommendations and `GET /categories` handle
  inactive categories.

Operations

- One server is a single point of failure. A dump is taken before every migration; there is no scheduled off-site
  backup and no monitoring stack.
- There has been no load test, and Lighthouse was not run on every page.
- The account-deletion check takes the 100 oldest unfinished cleanups. If 100 of them kept failing, a later one
  would not be retried after its own five attempts.
- `pillow`, and some packages that the App's build tools bring in, have published advisories. The details and why
  they are accepted are in `docs/security/asvs-l1.md`; look again at the next Expo upgrade.
- `react-native-screens` 4.26.2 carries a patch; remove it from 4.28.0 on.

Development

- The real-stack browser journeys ([how to run them](docs/architecture/web_architecture.md#real-stack-journeys)) run
  locally, not in CI.
- Long accessibility and invitation tests can reach Playwright's 30-second limit when many run at once; they
  pass with fewer workers.
- Web ESLint stays on 9.39.5 until `eslint-plugin-jsx-a11y` supports ESLint 10. When upgrading Sonner from
  2.0.8, check whether its patch and the production content-security policy still work.
- There is no `.gitattributes`: on Windows, generated files can show as changed although only their line endings
  differ. Do not commit them for that reason.
- `make` is not on the PATH on Windows; use the `pnpm` scripts in `package.json`. Stale mypy results there:
  `mypy --no-incremental --cache-dir=nul`.
- Before every migration rebuild the backend image, then stop Beat and the worker, migrate, and start the new
  ones (README, "Run locally").
- The web's first download must stay under 250 kB gzip (`frontend/web/scripts/check-bundle.mjs`).
- Some feature components of the web still import another feature's files directly; no lint rule covers this yet.

## Not planned

Two-factor authentication, Google sign-in, a list of sessions, changing the email address, QR or GPS check-in, and
the online experiment with its consent flow and exports (D-45). Error tracking and metrics (Sentry, Prometheus,
Grafana), "use my location" and shared profile links were ideas for later.
