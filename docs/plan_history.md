# Archived GatherX plan entries

| Date | Task | Result | Next step |
|---|---|---|---|
| 2026-12-03 | setup | AGENTS.md, PLAN.md, system_design.md created   | T-0.02 |
| 2026-12-03 | T01 rerun | Environment and V2.1 review recorded; runtime checks blocked | Await review |
| 2026-12-03 | Windows audit | Existing tools and cleanup paths verified; migration pending | Await approval |
| 2026-12-05 | Foundation | Locked installs, live local checks and cleanup completed | Android device demo and main CI |
| 2026-12-05 | Foundation follow-up | Owner deferred Android device verification | Confirm CI or T-2.01 as the next task |
| 2026-12-06 | Foundation | PR #1 CI passed | Await merge and main CI |
| 2026-12-06 | T-2.01 | Auth API, migration and nine local tests passed | Review |
| 2026-12-06 | T-2.02 | Users API, fresh-schema migrations and twelve local tests passed | T-2.03 Web authentication |
| 2026-12-06 | T-2.03 | Web authentication and two-tab Edge smoke passed; preview on localhost:5173 | T-2.04 |
| 2026-12-06 | T-2.04 | Mobile authentication passed six tests, live API and Android bundle; Edge phone layout checked | T-2.05 |
| 2026-12-06 | T-2.05 | Access token, logout, consent and CSRF regression checks passed | T-3.01 |
| 2026-12-06 | T-3.01 | Venue/activity models, migration and 32 backend tests passed | Await owner direction |
| 2026-12-06 | T-3.02 | Activity API, concurrent edits, search and 37 backend tests passed | T-3.03 Web organiser |
| 2026-12-06 | T-3.03 | Web organiser, map selection, version conflict and role checks passed in Edge | T-3.04 Mobile discovery |
| 2026-12-07 | T-3.04 | Android bundle, live discovery API and 11 Mobile plus 37 backend tests passed | Phase 4 RSVP ExecPlan before T-4.01 |
| 2026-12-08 | Phase 4 RSVP ExecPlan | Drafted after 37 backend tests, 12 Mobile tests, both builds, generated-contract comparison and fresh migration passed | Review decisions before T-4.01 |
| 2026-12-08 | T-4.01 | Pending default, migration and constraints verified; 53 backend and 12 Mobile tests passed | Review T-4.02 decisions |
| 2026-12-08 | T-4.02 | RSVP API, state machine, atomic side effects and replay verified in 77 backend tests | T-4.03 concurrent last-seat tests |
| 2026-12-08 | T-4.04 | Durable leases, retries, Celery task through local Redis | T-4.05 |
| 2026-12-08 | T-4.05 | Scheduled expiry, capacity policy, rescheduling on PostgreSQL | T-4.06 |
| 2026-12-08 | T-4.06 | Mobile RSVP and Edge roster passed; 90 backend tests | T-5.01 |
| 2026-12-08 | T-5.01 | Device API, simulated push/receipts; 98 backend tests | T-5.02 |
| 2026-12-08 | T-5.02 | Standard reminders, backfill, stale suppression; 108 tests | T-5.03 |
| 2026-12-08 | T-5.04 | T-5.03 deferred. Attendance API, worker, 0009; 113 tests | T-5.05 |
| 2026-12-08 | T-5.05 | Cookie handshake, outbox, Redis delivery, access controls | owner review |
| 2026-12-08 | T-6.01 | Seed 42 reproducible synthetic dataset; 121 backend tests | T-6.02 |
| 2026-12-08 | T-6.02 | Offline validator, 7 fixture tests, 128 backend tests | dataset approval |
| 2026-12-10 | docs | ADR 0010 web-first; docs v3.0; web track W0 to W8 | T-W0.01 |
| 2026-12-10 | T-W0.01 | Snapshot af2b032 pushed (wip/phases-2-6); docs on web/t-w0 | T-W0.02 |
| 2026-12-10 | T-W0.02 | Baseline audit; R05 consistent; 7 open questions; no drift | T-W0.03 |
| 2026-12-10 | T-W0.03 | 0010 regions, 12 categories, venue areas; /regions /categories | T-W0.05 |
| 2026-12-10 | T-W0.05 | 0011 schedule_version, task rsvp_version, re-keyed tasks; 144 tests | T-W0.04 |
| 2026-12-10 | T-W0.04 | Web lint guardrails, Vitest/MSW, Playwright+axe; CI web+foundation green | T-W0.06 |
| 2026-12-10 | T-W1.03 | @gatherx/i18n en/zh-CN/ms, i18next, lib/time.ts, UI text lint; 168 web | T-W1.04 |
| 2026-12-10 | T-W1.04 | Old console removed (D-12); guards, /login, shell; 196 web, 14 e2e | T-W1.08 |
| 2026-12-10 | T-W1.08 | Glass tokens and primitives, sidebar shell, For You, sign-in; 252 web, 20 e2e | T-W1.05 |
| 2026-12-10 | T-W1.09 | D-14 monochrome tokens, GatherX wordmark, ListGroup/ListRow; 296 web, 20 e2e | T-W1.05 |
| 2026-12-10 | docs    | ADR 0011, system_design 3.1, D-15; T-W3.07, T-W4.05, T-W6.06 added | T-W1.05 |
| 2026-12-10 | T-W1.05 | ExecPlan drafted; checked five-item phone nav and cleared scratchpad | Owner review |
| 2026-12-11 | T-W1.05 | Email verify/reset, create gate, banner, Mailpit; 174 backend, 312 web, 46 e2e | T-W1.10 |
| 2026-12-11 | T-W1.05 | Join gate, link-key tests, compose worker+Beat, CI on Node 24, D-16; 177 backend | T-W1.10 |
| 2026-12-11 | T-W1.10 | import-linter: 6 contracts, each shown to fail; D-17; T-W1.07 after W2 | T-W1.06 |
| 2026-12-11 | T-W1.06 | Username/area/interests, username sign-in, @gatherx/schemas, RHF forms; 198 backend, 338 web, 60 e2e | W2 |
| 2026-12-11 | T-W2.01 | ADR 0012 regions, slug, filters, seat counts, demo seed, lazy routes (189.57 kB); 233 backend, 340 web, 60 e2e | Owner: INV-20, AuthLayout |
| 2026-12-11 | T-W2.01 | INV-20 and lazy auth layout pushed; 189.67 kB gzip | T-W2.02 plan review |
| 2026-12-11 | T-W2.02 | ADR 0014, pins, v0 ranker, candidate snapshots, events; 266 backend, 340 web, 60 e2e; 189.67 kB | T-W2.03 |
| 2026-12-11 | T-W2.03 | ActivityCard, For You sections/tabs, next games, view/click events, exclusions (chronological-v1); 268 backend, 373 web, 69 e2e; 206.88 kB | T-W2.06 |
| 2026-12-11 | fix | INV-03: per-user advisory lock in join, 50/50 runs; 273 backend | T-W2.06 plan |
| 2026-12-11 | tests | Throwaway test database, scoped assertions, spec stops deleting tokens; 273 backend | T-W2.06 plan |
| 2026-12-13 | T-W2.07 | ADR 0015, L1, consent and reuse, mail queue, retention and For You guard. 293 backend, 150 stress executions, 377 web, 73 e2e | Owner merge, then T-W2.06 |
| 2026-12-13 | T-W2.07 follow-up | Fixed Retry timing exposed by main CI on PR #4. Recorded iCalendar privacy and legacy retention. 377 web tests and 207.04 kB gzip | Owner merge, then T-W2.06 |

## Moved from PLAN.md on 2026-12-17 (finished items)

Removed from PLAN.md because they are done or superseded; kept here word for word.

### Current focus (as of 2026-12-17, before T-W3.02)

- Track: Web (ADR 0010). W0 done; T-W1.01 to T-W1.05, T-W1.08, T-W1.09 and T-W1.10 done.
  T-W1.07 settings page is complete (PR #12, [ExecPlan](docs/plans/t-w1.07.md)), so W1 is done.
  T-W2.01, T-W2.02 (For You backend) and T-W2.03 (cards and For You page,
  `docs/plans/t-w2.03.md`) are complete.
  T-W2.07 hardening and its follow-up checks are complete ([ExecPlan](docs/plans/t-w2.07.md)).
  T-W2.06 activity page is complete (PR #8, [ExecPlan](docs/plans/t-w2.06.md)).
  T-W2.04 Explore is complete (PR #9, [ExecPlan](docs/plans/t-w2.04.md)). The system CJK fonts
  task is complete (PR #10). T-W2.05 Search and area filter is complete (PR #11), so W2 is done.
  Inactive categories is in the backlog (owner, 2026-12-16).
  T-W3.01 create page, creator-scoped venues and the host seat is in review
  ([ExecPlan](docs/plans/t-w3.01.md)). Next after the owner merges it: T-W3.02.

### Known issues

- Baseline PRs #2 and #3 are merged. Both `foundation` and `web` passed on main merge
  `7b85d9e`. Follow-up task branches target `main`.

- T-W0.02 audit questions (`docs/plans/t-w0.02.md` §9): Q1 to Q3 decided (roadmap; Q3 done in
  T-W0.05). Q4 decided in T-W1.01 (`/status` kept, web_architecture §4).
  Q5 decided 2026-12-11 (D-16, built in T-W1.06). Open: Q6 10 error codes outside §9.2, Q7 §7.5
  wording.

- From "Deferred from T-W0.06": Backend module boundaries with import-linter: done in T-W1.10 (D-17).

- From "Deferred from T-W0.06": Root `package.json` scripts: done in T-W1.01.

- From the T-W1.08 limits note: "… and `@username` (the card shows the email) wait for T-W5, T-W6
  and T-W1.06 ("Forgot password?" done in T-W1.05). `GET /regions` is not used yet (T-W1.06)."

- Initial JS is 193 kB gzip after T-W1.08 (budget 250 kB, WA §14; 177 kB after T-W1.04): the
  shell pulls Radix dropdown, sheet and tooltip, and the sign-in page `qrcode.react`, into the
  first load. Vite warns above 500 kB raw (592 kB); split the signed-in routes and the sign-in
  QR lazily if a later task pushes it toward the budget.

- Local Vite prebundle cache (`frontend/web/node_modules/.vite`) kept React 19.2.3 after the bump
  to 19.2.9 ("Invalid hook call" in e2e). `pnpm exec vite --force` once rebuilt it; CI is fresh.

- From the T-W1.05 notes: "The recovery forms follow the existing sign-in form (FormData, no
  React Hook Form + zod) until T-W1.06 moves them (D-16)."

- T-W2.02 limits: `PUT /users/me/category-prefs` checks categories by FK only, like interests
  (`users` cannot read `is_active` from activities; inactive pins match nothing). v0 still lists
  activities the user hosts or has joined; the §11.1 exclusions arrive with T-W8.01.
  (Superseded: T-W2.03 brought the hosted and joined exclusions forward as `chronological-v1`;
  the other §11.1 filters stay with T-W8.01. T-W2.04 moved the PUT beside the GET in activities,
  which refuses an inactive category with 422.)
  `recommendation_requests.experiment_assignment_id` gets its FK when T-W8.01 builds experiments.

- For You at 375 px: the tab list scrolls sideways, and a tab opened from the URL (for example
  `?tab=free`) is not scrolled into view. Small fix, not done in T-W2.03.

- Initial JS is 206.88 kB gzip after T-W2.03 (189.67 kB after T-W2.01 lazy-loaded the auth,
  onboarding and status routes; 241.30 kB before). For You is eager as the signed-in landing page. CI's web job runs `pnpm --filter web size` (fails above 250 kB, WA §14);
  every new page is a lazy route.

### Small tasks

Small tasks (owner, 2026-12-16)

- System CJK fonts, after T-W2.04 (before T-W2.05): done (PR #10). Remove the Noto Sans SC web font; Chinese uses system
  fonts (PingFang SC, Noto Sans CJK SC, Microsoft YaHei); update the type line in ui-spec to match.
  Acceptance: the Chinese sign-in page and the signed-in home download no CJK font; the PR states
  the CSS size reduction and has screenshots in en, zh-CN and ms at iPhone, Android and Windows
  widths.

### Web track

```
W0 contract     T-W0.01 done | T-W0.02 done | T-W0.03 done | T-W0.04 done | T-W0.05 done | T-W0.06 done
W1 foundation   T-W1.01 done | T-W1.02 done | T-W1.03 done | T-W1.04 done | T-W1.08 done | T-W1.09 done | T-W1.05 done | T-W1.10 done | T-W1.06 done
W2 discovery    T-W2.01 done | T-W2.02 done | T-W2.03 done | T-W2.07 done | T-W2.06 done | T-W2.04 done | T-W2.05 done
then            T-W1.07 done (settings page, moved after W2 by the owner 2026-12-11)
W3 create+RSVP  T-W3.01 review | T-W3.02 todo |
```

### Backend, research and app tasks

Phase 1 Foundation: done 2026-12-05 (T-1.01 to T-1.07). T-1.08 mobile skeleton: frozen (device install deferred).

- T-2.05 security tests: done

- T-3.01 venues and activities model (migration 0004): done

- T-3.03 web organiser ([plan](docs/plans/t-3.03.md)): removed in T-W1.04 (D-12); see git history

- 2026-12-16 | T-W2.06 | Activity page, organiser_name, members-only maps_url, past activities for participants, tab fix, ui-spec decisions; 302 backend, 410 web, 85 e2e; 209.32 kB | Owner merge, then CJK fonts

- 2026-12-16 | T-W2.04 | Explore: All and pinned tabs, URL filters in Kuala Lumpur days, Hosting/Joined tags, pins dialog (Move up/down), See all; 449 web, 95 e2e; 211.18 kB | Owner merge, then CJK fonts

- 2026-12-16 | CJK fonts | Noto Sans SC removed, system CJK fonts; zh-CN pages download no CJK font, CSS 61.20 -> 10.34 kB gzip; 453 web, 96 e2e; 211.44 kB | Owner merge, then inactive categories

- 2026-12-16 | T-W2.05 | Search (titles, Enter only, 2-80 chars), area picker (state, whole state, area) on Explore and Search, shared filter row, search-term log tests; 304 backend, 460 web, 105 e2e; 212.70 kB | Owner merge, then T-W1.07

- 2026-12-16 | T-W1.07 | Settings page (Account home area, Appearance, Language), GET/PATCH /users/me/settings, theme-init.js before the first paint, For You area link; 315 backend, 480 web, 116 e2e; 215.03 kB | Owner merge, then W3
2026-12-17 | T-W3.01 | /create page (one-action publish, kept draft, preview, review), D-12 ownership, creator-scoped venues, nearby by area centroid, public-only discovery, host seat (0018, 0019); 325 backend, 501 web, 126 e2e; 218.44 kB | Owner merge, then T-W3.02

- 2026-12-17 | T-W3.02 | Join, waitlist, leave, offers from the activity page; bottom bar after the refined-mono Detail footer, toasts, waitlist position, join attribution (0020), ActivityView.viewer; 340 backend, 530 web, 140 e2e; 221.03 kB | Owner merge, then categories, levels and pins

- 2026-12-17 | W3 review fixes | Live offer access, account-scoped Web caches, idempotent create, API error contract and Ruff CI (0021). 346 backend, 531 web, 142 e2e, 7 isolated cases passed 20/20 each, 221.37 kB gzip | Owner review, then categories, levels and pins

## Completed Web track through T-W4.02

- Track: Web (ADR 0010). W0, W1 and W2 are done. T-W3.01, T-W3.02 and
  [W3 review fixes](plans/fix-review-w3.md) are done (PRs #13, #14 and #15).
  [Categories, levels and pins](plans/categories-levels-pins.md) is done (PR #16).
  [T-W3.03 host management](plans/t-w3.03.md) is done (PR #17).
  [T-W3.04 visibility and invitations](plans/t-w3.04.md) is done (PR #18).
  UI alignment 1 is done (PR #19).
  [T-W3.05 activity sharing](plans/t-w3.05.md) is done (PR #20).
  [T-W3.06 core loop tests](plans/t-w3.06.md) is done (PR #21).
  [T-W3.07 gear checklist](plans/t-w3.07.md) and W3 are done (PR #22).
  [T-W4.01 Chat API](plans/t-w4.01.md) is done (PR #23).
  [T-W4.02 WebSocket](plans/t-w4.02.md) is done (PR #24).
  UI align 2 follows T-W4.02.

```
W0 to W2       done (T-W0.01 to T-W0.06, T-W1.01 to T-W1.10, T-W2.01 to T-W2.07)
W3 create+RSVP  T-W3.01 done | T-W3.02 done | W3 review fixes done | categories, levels and pins done | T-W3.03 done | T-W3.04 done | UI alignment 1 done | T-W3.05 done | T-W3.06 done | T-W3.07 done
W4 chat         T-W4.01 done | T-W4.02 done
```

Small tasks after T-W3.02, before T-W3.03 (owner, 2026-12-17)

- W3 review fixes precede Categories, levels and pins. The remaining review findings are tracked
  under T-W3.03 through T-W8.08 in the web roadmap.

- Categories, levels and pins: done. A shared Explore and For You dialog lists active
  categories. Keep at least one interest (levels 1 to 5) and one to three ordered pins from those
  interests. `PUT /users/me/categories` saves both lists in one transaction. The legacy Android
  writes and the onboarding limit of five interests are unchanged.

- 2026-12-17 | Categories, levels and pins | Shared dialog, atomic save, legacy pin notice, cross-tab refresh and UTF-8 CI gate. 350 backend, 533 web, 149 e2e, 222.59 kB gzip | Owner review, then T-W3.03

- 2026-12-17 | T-W3.03 | Host management, cancellation safeguards (0022), single-snapshot address access, versioned finalisation, roster removal and attendance. 367 backend tests, 533 Vitest tests and 42 review screenshots | Merged in PR #17, then T-W3.04

- 2026-12-17 | T-W3.04 | Visibility widening, uniform authorization, invite management, atomic use accounting (0023) and sign-in continuation; 533 Web unit tests, 164 Chromium checks, 226.71 kB gzip | Merged in PR #18, then UI alignment 1

- 2026-12-17 | UI alignment 1 | Equal phone navigation items, compact RSVP and measured clearance, one-row phone search, area-only cards; 8 prototype comparisons | Merged in PR #19, then T-W3.05

- 2026-12-17 | T-W3.05 | Activity shares, safe OG and preview, click counts (0024), join attribution and two RSVP/invite follow-ups; 391 backend, 535 Web unit, 42 review screenshots, 227.63 kB gzip | Merged in PR #20, then T-W3.06

- 2026-12-18 | T-W3.06 | PostgreSQL authorization, waitlist priority on expansion and a local real-stack W3 exit with Mailpit and attendance | Merged in PR #21, then T-W3.07
- 2026-12-18 | T-W3.07 | Atomic gear creation, private ticks and exclusive claims, claimant rename receipt, cleanup and W3 real-stack extension (0025) | Merged in PR #22, then W4
- 2026-12-18 | T-W4.01 | REST chat (0026), live RSVP permissions, unread boundary, cancellation notice, throttling and bounded purge; W3 real stack passed | Merged in PR #23, then T-W4.02
- 2026-12-18 | T-W4.02 | WebSocket tickets, cross-process events, immediate revocation and shared read/mute locks. W3 real stack and portable Nginx passed | Merged in PR #24, then UI align 2
- 2026-12-18 | T-W4.03 | Chat notices: generic cancellation (0027 clears reasons), time, venue and gear-rename notices through the outbox, unread rules, daily chat purge; 437 backend | Owner review, then T-W4.04
- 2026-12-18 | UI align 2 | Refined Mono changes for C03, C05, C07, C08, C10, C12 and C13. Archived completed Web track work; 229.32 kB initial JS gzip

## Completed supervisor task

- T-0.01 confirmed D-01 to D-03 with the supervisor (Aaron, owner-marked done).

- 2026-12-18 | T-W4.03 follow-up | Late chat notices dropped after purge or cancellation, dispatcher woken after commit, chat list skips gear renames, AGENTS.md points at 3.15 | Owner review, then T-W4.04 plan

- 2026-12-18 | Chat sender names | Messages carry sender_name and sender_is_organiser (two queries for any page), cancellation notice wakes the dispatcher after commit, UI align 2 marked done. 446 backend tests | Owner review, then T-W4.04

- 2026-12-18 | T-W4.04 | Chat UI: list, room (virtuoso, pending and failed sends, live catch-up, read-through), four notices, details panel, nav dot, three languages. 557 Web unit tests, 231.74 kB gzip | Merged in PR #29, then T-W4.05

- 2026-12-18 | T-W4.05 PR 1 | Polls API (0028): create, vote, change, withdraw; a vote counts only while its voter holds a seat (read time and the rsvp.updated consumer); chat.poll_updated with revision. 465 backend tests, 557 Web unit tests unchanged | Merged in PR #30, then PR 2 (web)

- 2026-12-18 | T-W4.05 PR 2 | Polls on the Web: PollCard (radio group, count text plus bar, withdraw, deadline in Malaysia time, reads the room again at the deadline), PollDialog with presets, composer entry, list preview, chat.poll_updated by revision; en, zh-CN, ms. 595 Web unit tests, 232.78 kB gzip | Merged in PR #31, then the W4 exit

- 2026-12-19 | W4 exit | Real-stack run of chat and polls on the real API: two members, notices, vote changes, leave and offer, 30 s offline, cancel. `drain-outbox` fixture; the phone check moved to A1 (Android only) | Merged in PR #32, then W5
- 2026-12-19 | T-W5.01 PR 1 | Email and in-app channels (0029), one rules table, stale checks before sending, `.ics` builder, 90-day retention with research snapshots, `email_notifications` setting, sign-up language. Deep links, not one-click tokens (ADR 0022). 555 backend tests (465 before) | Merged in PR #33, then T-W5.01 PR 2

- 2026-12-19 | T-W5.01 PR 2 | Web: `?offer=1` card (sign in first, Accept only on the button, one generic notice otherwise), Notifications section with the email switch, sign-up sends the page language; W4 real-stack spec now waits for the live sockets instead of racing them; W8.06 acceptance: delete all research snapshots at study end. 607 Web unit tests, 233.57 kB gzip | Merged in PR #34, then T-W5.02

- 2026-12-19 | T-W5.02 PR 1 | Notification center API: `GET /notifications` (in-app only, no snapshots, keyset pages, unread count, open-offer deadline read now), read one, read all; `notification.created` queued with each new in-app row, published after commit to that user's tabs only (also after losing the room); index 0030. No archive, no read event (owner) | Merged in PR #35, then PR 2 (web)

- 2026-12-19 | T-W5.02 PR 2 | Web: `/notifications` (All and Unread in the URL, rows written from the kind, Accept on an open offer, mark one or all read), bell count on the nav (9+), offer pop-up after the first screen (closed state in sessionStorage only), the bar leaves out Accept while the `?offer=1` card shows; reads again on focus, reconnect and `notification.created`. 626 Web unit tests, 235.40 kB gzip; W3, W4 and a new W5 real-stack spec pass | Merged in PR #36, then T-W5.03

- 2026-12-19 | T-W5.03 PR 1 | Suppress offer popup on its activity page; reminder selection, defaults, scheduling, optional email and reminder inbox pages (0031) | Owner review, then T-W5.03 PR 2

- 2026-12-19 | T-W5.03 PR 2 | Per-activity choices, defaults in Notification settings and a paginated Reminders tab in three languages; 236.15 kB initial JS gzip | Backend merge, then web merge

- 2026-12-19 | T-W5.04 | Personal calendar and exports in three locales. 240.76 kB initial JS gzip and 84.61 kB calendar JS gzip. Production CSP passes on eight routes and an RSVP toast after fixing Sonner stylesheet injection and Zod's eval probe. 16 calendar screenshots and one toast screenshot. | Owner review and merge after CI

- 2026-12-19 | W5 exit plan | PR #39 merged with green main CI. Recorded the real-stack plan, initial bundle attribution, the owner's offer confirmation decision and the Zod CSP fix in T-W7.05. | Owner approval to implement and run the W5 exit

- 2026-12-19 | W5 exit | Real-stack journeys 1 to 5 (mail and `.ics`, moved reminders, email opt-out, `?offer=1` link, live bell and reconnect) with `drain-scheduled`, `drain-notifications`, `inspect` and `mail` fixtures and a process-scoped clock; W3, W4, W5 three times each on fresh databases, all pass, records identical. Zod loads with the first form route: 240.76 to 237.08 kB gzip, eight-page CSP suite passes. ADR 0022 corrected | Merged in PR #41; journey 6 follows

- 2026-12-19 | W5 exit journey 6 | Calendar cross-check in the reschedule test: host and A in a New York browser see the event once at 10:00 Malaysia time on the new date; the `.ics` from the calendar has the change email's UID, SEQUENCE 2, start, end, summary and URL, only allowed fields, no address or coordinates; a person with no place gets 403 or 404. W5 spec three times on fresh databases, all pass | Owner review and merge after CI, then W6

- 2026-12-19 | T-W6.01 PR 1 | Profile API: `GET /users/{username}`, `/stats`, `/history` by `profile_visibility` (new `profiles` module; hidden, unknown and deactivated give one 404), show-up rate for the owner only, `profile_visibility` in settings; the host's name is the placeholder `Host` only for people outside the activity (`organiser_hidden`), chat and rosters keep real names. 636 backend tests | Merged in PR #43, then PR 2 (web)

- 2026-12-19 | T-W6.01 PR 2 | Web: a host who keeps their name private shows as "Host (name kept private)" on the activity page (`organiser_hidden`), in en, zh-CN and ms; the Explore and chat views are unchanged. 632 Web unit tests, 237.13 kB gzip | Merged in PR #44, then T-W6.06 backend half

- 2026-12-20 | T-W6.06 backend | Attendance badges: migration 0032 (`badge_attendance` ledger, `user_badges`, `notifications.badge_id`), `checkin` queues `attendance.verified` in the verification's transaction (also with an empty list, again on a correction), `badges` reconciles the ledger and awards `badges_v1` once, never revokes, one in-app `badge_awarded` notice; `backfill_badges.py` (repeatable, silent, original time); import contract `badges-same-in-both-arms` (direct and indirect). 678 backend tests | Owner review and merge after CI, then T-W6.02

- 2026-12-20 | T-W6.02 | Avatar and banner upload, replacement and deletion with local Storage (0033), bounded decoding and metadata-free WebP. ADR 0023 applies current profile visibility before ETag revalidation. Account settings adds upload, preview and removal in three languages; T-W7.02 tracks account media purging and T-W8.06 tracks production routing. | Backend PR #46, then Web PR

- 2026-12-20 | T-W6.03 profile stats | Owner approved the profile plan and backend-first split. Filter non-owner stats to public, ended, verified attendance before aggregation, with coverage for unlisted and invite-only activities. | Merge the privacy fix before starting the Web profile

- 2026-12-20 | T-W6.03 Web | Profile header, own Groups, History and accessible SVG Stats, three visibility choices and a common not-found page. The lazy edit dialog uses react-easy-crop with standalone CSS and the existing media writes. | Owner review after CI

- 2026-12-20 | Translation loading | One locale at startup, namespaces loaded by route and dialog, missing keys fail tests. Static entry 209.66 kB gzip. Cold direct login and signed-in home totals recorded for reference. | Merged in PR #50

- 2026-12-20 | T-W6.04 | Monthly history, Hosting with old-link redirect, category and area Explore links, and fresh Create drafts. Dashboard cancelled by the owner. Static entry 209.74 kB gzip, History chunk 2.37 kB, 12 local screenshots. | Owner review after CI

- 2026-12-20 | T-W6.06 web | Earned badges follow profile visibility. The badge wall and inbox notice are available in three locales. Host again matches the source venue against `GET /venues?owned_only=true`; payment stays blank. Static entry 209.84 kB gzip. T-W6.05 moved to Backlog for offline research. | Merged in PR #52, then W6 exit

- 2026-12-20 | W6 exit | Real-stack badge awards and correction, silent backfill, profile visibility and media revalidation, host name handling, and History repeat actions. W3, W4, W5 and W6 each passed three times in disposable databases. Static entry 209.84 kB gzip. | Owner review and merge after CI, then the Phase 6 research plan


## Completed Web work through W6

- Track: Web (ADR 0010). W4 is done (T-W4.05 polls, PRs #30 and #31; the real-stack exit run,
  PR #32). T-W5.01 is done (PRs #33 and #34). T-W5.02 is done (PRs #35 and #36).
  [T-W5.03 user-selected reminders](plans/t-w5.03.md) is done (PRs #37 and #38).
  [T-W5.04 calendar](plans/t-w5.04.md) is done (PR #39). The
  [W5 exit](plans/w5-exit.md) is done (PR #41: journeys 1 to 5 on the real stack, nine clean
  runs, Zod off the first screen at 237.08 kB gzip; PR #42: journey 6, the calendar cross-check).
  [T-W6.01 profile API](plans/t-w6.01.md) is done (PRs #43 and #44); the W6 week plan is in
  the roadmap. [T-W6.06 attendance badges](plans/t-w6.06.md) backend merged in PR #45.
  [T-W6.02 profile images](plans/t-w6.02.md) merged in PRs #46 and #47.
  [T-W6.03 profile page and editing](plans/t-w6.03.md) is done (PR #49). Its profile stats
  privacy fix merged in PR #48. Its D-09 self-only attendance rate follow-up merged in PR #58.
  [Route and locale translation loading](plans/i18n-split.md)
  merged in PR #50. [T-W6.04 History](plans/t-w6.04.md) merged in PR #51.
  [T-W6.06 badge wall and notices](plans/t-w6.06-web.md) merged in PR #52.
  The [W6 exit](plans/w6-exit.md) merged in PR #53.
  The static entry is 209.84 kB gzip.

```
W4 chat         UI align 2 done | T-W4.03 done | Chat sender names done | T-W4.04 done | T-W4.05 done | W4 exit done
W5 calendar     T-W5.01 done | T-W5.02 done | T-W5.03 done | T-W5.04 done | W5 exit done
W6 profile      T-W6.01 done | T-W6.02 done | T-W6.03 done | T-W6.04 done | T-W6.06 done | W6 exit done
```

- Phase 8 product T-8.01 (chat) shipped through W4.

## Closed Phase 6 research tasks

- T-6.02 Kaggle pipeline validation ([plan](plans/t-6.02.md)): done
- T-6.03 point-in-time features + leakage tests ([plan and audit](plans/t-6.03.md)): done, merged in PR #59
- T-6.04 LR, LightGBM, CatBoost, calibration, export ([protocol and results](plans/t-6.04.md)): done, merged in PR #61
- T-6.04 Bayesian baseline and history strata ([follow-up](plans/t-6.04-followup.md)): done, merged in PR #62
- T-6.05 Poisson-binomial fixed-input verification ([plan](plans/t-6.05.md)): done, merged in PR #57
- T-6.06 grouping objective, random, snake, GA, property tests ([plan](plans/t-6.06.md)): done, merged in PR #54
- T-6.07 CP-SAT benchmark, multi-seed, manifest ([plan](plans/t-6.07.md)): done, merged in PR #55
- T-6.07 stronger RQ3 baselines and sensitivity ([plan](plans/t-6.07-followup.md)): done, merged in PR #56
- T-6.07 single-process local-search latency ([results](plans/t-6.07-followup.md#single-process-latency-for-the-production-candidate)): done, merged in PR #58
- T-6.07 memetic GA ([proposal](plans/t-6.07-memetic.md)): declined (D-22)

## Decision records from PLAN.md

Full wording as recorded on 2026-12-21. See [PLAN.md](../PLAN.md#decisions) for current status.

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
| D-26 | T-6.08 offline RQ1 replay ([plan](plans/t-6.08.md)): label = confirmed RSVP within 24 h of the request and before the start, verified attendance as a supplementary analysis; popularity = non-host members confirmed at the request; separate simulator with three seeds of 600 users, 600 activities and 120 days, split 60/20/20 by date; user choices come from independently generated latent preferences, which limits what the replay can show; §11 weights and MMR λ fixed, only the normalisation rules chosen on development and validation, test evaluated once. Two simulator constants set from development support counts and rules at the edge of the grid (urgency horizon 168 h) were accepted without further adjustment | accepted 2026-12-21 (owner); results published 2026-12-21 (PR #64) |
| D-27 | T-W8.01 during the pilot pause: weighted + MMR still replaces the v0 ranker for everyone, with no experiment arm; recommendation logging continues as usual. Reason: offline RQ1 (D-26) gave weighted + MMR about +0.2 NDCG@10 over both baselines (chronological 0.265, popularity 0.279, weighted + MMR 0.478), category coverage 0.81 to 0.98 and list diversity 0.841 to 0.883, at a cost of 0.03 NDCG@10 against plain weighted. These are simulated-world results ([limits](plans/t-6.08.md)) | accepted 2026-12-21 (owner) |
| D-28 | A1 plan decisions ([plan](plans/a1.md)): ADR 0025 (Android unfrozen) and the AGENTS.md edit allowing `frontend/mobile/` work are written in A1.00. `/ws-tickets` accepts a Bearer token and records the ticket's origin (cookie or Bearer); `/ws/me` skips the Origin check only for Bearer tickets, and cookie tickets are checked as before; tests cover a missing or wrong Origin on a cookie ticket, a Bearer ticket without Origin, and no reuse across origins; A1.08 removes `/ws/activities/{id}` and updates Known issues. Push uses Expo Push with FCM, approved in principle; the Expo account and Firebase steps are written at A1.06 | accepted 2026-12-21 (owner) |
| D-29 | A1 plan decisions, second round ([plan](plans/a1.md) sections 8 and 9): emulator Pixel 8 Pro on API 36; Android Studio's JDK 25 first, JDK 21 only if the first build rejects it, set in the terminal only; the section 6 dependencies approved (with `expo-localization` and `eslint-config-expo`; no `expo-camera`, no `jest-expo` or `@testing-library/react-native`; `eas-cli@28.5.0` through `pnpm dlx`); no `frontend/shared/queries`, pure helpers move to `frontend/shared` on first use with the web switching and tests; push text in en, zh-CN and ms by the user's language with nothing identifiable, detail shown in the app, backend tests; order A1.00, A1.01, then alternate with W7; `gatherx://` and the browser for email links until D-04; sideloaded locally built release APK with the key outside the repository; this phase uses the emulator only (the W4 chat check; the Reno 13 USB-debugging steps stay in the plan for later) and the ColorOS background and power-saving push tests wait until the owner prepares testers; the release-key backup is a password-manager passphrase plus one encrypted cloud copy and one offline USB copy, with a restore test; path-length errors answered with `mklink /J`, not the registry | accepted 2026-12-21 (owner) |

## Decision records, wording as of 2026-12-22

Full PLAN.md wording on 2026-12-22, before its decision rows were cut to two sentences: D-04, D-25
and D-29 as amended after 2026-12-21, and D-13 as condensed in PLAN.md. The other rows are in full
in the section above.

| ID | Decision | Status |
|---|---|---|
| D-04 | Hosting for the short tester round: an Azure for Students Linux VM (USD 100 credit, no card), a free GitHub Student Pack domain, Cloudflare DNS and proxy (Full strict, origin certificate) and Docker Compose; one week to one month, then the whole resource group is deleted. Tunnels (Cloudflare, Tailscale) and Oracle are not used; no `cloudflared` or Tailscale. Only the deploy half of T-W8.06 is brought forward and it does not depend on CI; no research data is collected during the test; the owner confirms the ethics question with the supervisor ([options](plans/backend-hosting-options.md), [deployment plan](plans/deploy-azure.md)) | accepted 2026-12-21 (owner); production hosting for the pilot decided later |
| D-13 | Web and mobile share one lockfile and have separate verification. Mobile dependency changes require owner approval. A1 is planning only under D-25. | accepted 2026-12-10 |
| D-25 | Phase adjustment: the online pilot (Phase 7) is paused until the owner finds testers and confirms the ethics requirements. The pilot-only parts of W8 wait for that: experiment arms, interventions, the research consent flow and research exports; so do D-06's online primary metrics. The rest of W8 (admin, production deployment) keeps its place. Offline research continues. Android (A1) is unfrozen: its plan comes first, and A1 runs continuously (A1.01 to A1.08), no longer alternating with W7 (amended 2026-12-21: after A1 come the pre-deploy security tasks, the security part of T-W7.05 and T-W7.02's immediate token revocation, then the deployment); each PR is merged before the next one opens | accepted 2026-12-21 (owner); order amended 2026-12-21 |
| D-29 | A1 plan decisions, second round ([plan](plans/a1.md) sections 8 and 9): emulator Pixel 8 Pro on API 36; Android Studio's JDK 25 first, JDK 21 only if the first build rejects it, set in the terminal only (JDK 17 in the end, a1.md section 10); the section 6 dependencies approved (with `expo-localization` and `eslint-config-expo`; no `expo-camera`, no `jest-expo` or `@testing-library/react-native`; `eas-cli@28.5.0` through `pnpm dlx`); no `frontend/shared/queries`, pure helpers move to `frontend/shared` on first use with the web switching and tests; push text in en, zh-CN and ms by the user's language with nothing identifiable, detail shown in the app, backend tests; order A1.00, A1.01, then alternate with W7 (superseded 2026-12-21: A1.01 to A1.08 continuously, see D-25); `gatherx://` and the browser for email links until D-04; sideloaded locally built release APK with the key outside the repository; devices (item 10, amended 2026-12-21): development and automated checks on the `Pixel_8_Pro` emulator, driven by the agent from the command line, with screenshots per A1 PR in a git-ignored folder (English only from 2026-12-22, zh-CN and ms checked by tests, AGENTS.md section 10); the OPPO Reno 13 only for one final compatibility check after the backend is online, the owner sideloading the release APK as a tester without USB debugging, together with the ColorOS background and power-saving push tests; the USB steps are a fallback; the W4 mobile-web chat check is replaced by the in-app chat check in A1.05; the release-key backup is a password-manager passphrase plus one encrypted cloud copy and one offline USB copy, with a restore test; path-length errors (item 11, amended 2026-12-21) answered by an Expo config plugin that moves CMake staging directories to `C:\cp2\.cxx` on local Windows builds, not the registry (the `mklink /J` junction did not work) | accepted 2026-12-21 (owner); items 10 and 11 amended 2026-12-21; item 10 screenshots amended 2026-12-22 |

## Archived PLAN notes

Historical implementation details and the original wording of condensed notes.
Open checks and current rules remain indexed in [PLAN.md](../PLAN.md#known-issues).

- T-W4.04 follow-ups: the phone composer follows the visual viewport (`--chat-vh`), checked in
  desktop Chromium only; the real Android check is the W4 wrap-up note below (no iPhone, owner,
  2026-12-19). The room asks for
  the activity detail whenever it opens (strip, details panel and Leave need it), not only for a
  cancelled chat; only the reason is limited to a cancelled, read-only room. The nav dot reads the
  first 50 chats. The shell now keeps the `/ws/me` socket open on every signed-in page.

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

- Open review items: R04 grouping/skill cycle (fixed in §5.3 v3.0), R06 research protocol
  details (T-0.05). R05 closed in T-W0.02: code matches §6 (`published` / `succeeded`); only §7.5
  wording open (Q7).

- Web: ESLint pinned to 9.39.5 (deprecated upstream) until `eslint-plugin-jsx-a11y` supports
  ESLint 10. `LEGACY` in `frontend/web/eslint.config.js` is empty since T-W1.01; a new entry
  needs owner approval. `make test`/`make lint` = backend + web; CI uses `make test-backend` and
  `make lint-backend` in `foundation`, web checks only in the `web` job.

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

- T-W3.03 follow-ups: verification reminders wait for the T-W5.01 in-app channel.
  T-W6.06 owns `attendance.verified` production, consumption and backfill. Web share previews and
  Open Graph omit the cancellation reason. T-W5.04 owns the equivalent iCalendar test.
  T-W8.02 owns research extraction of `cancelled_after_start` and exclusion of host removals.

## Moved from PLAN.md on 2026-12-22

- Known issue, closed (D-27): during the pilot pause T-W8.01 still replaces the v0 ranker with weighted + MMR
  for everyone, with no experiment arm. Recommendation logging continues. The pilot-only part of
  T-W8.01 (experiments module) waits for the pilot.
- Rule, now in AGENTS.md: the web is the baseline: the app follows it (owner, 2026-12-21). Do not change the web's behaviour,
  UI or code unless truly necessary; when it is, report the reason and the change first and wait for
  the owner's approval. When the app and the web disagree, change the app, never the web.

## Older session log

- 2026-12-24 | UI decisions | Upgraded gatherx from 0036 to 0037 (backup, new image, API and Beat stopped, worker drained, migrated, worker and Beat then API started): activities 58, RSVPs 310 and users 52 unchanged; web check of one activity, join with a level and leave (it added one check account and one cancelled RSVP). Fix: a join from an invitation ends the preview as soon as it holds a place, so a later preview failure (503 or INVITE_REVOKED) and a slow list refresh still end on the real detail with the place shown. Docs: ADR 0027 browse region and For You (D-37), ADR 0028 account deletion and INV-30 (D-38), ui-spec 2.2 and LAYOUT (D-39), order D-40, the project lead decides (D-41), OpenSkill teams (D-42), three small problems in Known issues; system_design 3.23. Review fixes (2026-12-24): votes and places on deletion follow INV-27 and the start time, and an internal job finishes the cleanup; the browse region is matched by area with no distance; who has member access while an offer is open; INV-30 before the deletion and only rechecked before the deployment; OpenSkill ratings updated from host-entered results (D-42); a late join from one invitation no longer shows its message on another activity's page or clears that activity's invitation | owner review; then U0 (D-40 step 1)
- 2026-12-23 | PR 6 levels | Head commits: the chat "not sent" jump button, unique W6 real-stack titles, the PLAN line for share and edit. Migration 0037: one activity level (All levels by default), the RSVP level asked where the category asks and changeable until the start, never blocking; self_skill dropped; INV-29 (levels seen only by the participant and the host); level_changed chat notice; error codes LEVEL_REQUIRED, LEVEL_NOT_ASKED, IDEMPOTENCY_CONFLICT; features rq1-candidate-v2 (D-35). Web in the current look; the App asks no level until U4 and shows one line instead of a level-asking join. Rehearsed on gatherx_rehearsal from the 0036 backup (up, down, up: row counts equal in all 39 tables; 58 activities All levels; 310 RSVPs with no level) and from an empty database. pnpm check (with a fresh mypy cache), the full mock e2e, research tests, W3 to W6 real-stack and W6 twice on one database pass. The emulator look is open: the installed debug APK lacks expo-localization and needs the A1.03 rebuild. #81 review fixes (owner, 2026-12-23): no automatic rejoin after a key conflict, the level compared before the version, a retried join or accept reads the RSVP before saying it worked; `asks_level` on every activity response (one query a page); the chat scrolls down only for the viewer's own new message (four failure tests 200 times on 8 workers: 800 passed); INV-29 tested from the app's route list, with two deliberate leaks caught; ADR 0020 amended: a system notice takes the time it is written to the chat, so a late one is last and unread (stored notices unchanged, no migration); D-36 no Shuffle on Home. Round 3 (independent review): a retried join or accept says what the server holds (waitlisted, an open offer with Accept, an expired offer, none; accept counts only when confirmed; the notifications page points to the activity page); a join from an invitation that finds a place shows the real detail; a notice takes the chat lock FOR UPDATE before it reads the clock (median 7 ms; API and worker clocks noted in ADR 0020); INV-29 checks write replies, the routes it reached, the exact last level, system_params keys and /ws/me, with four planted leaks caught; the router test's intermittent failure fixed (cold lazy-route compile inside findBy, 30 full runs pass); one unexplained ExploreRoute failure in 70 full runs is open; the App's expired-offer text is left for the App step | owner review; after the merge upgrade gatherx to 0037 with 0036 already applied; deploy 0036 and 0037 together
- 2026-12-23 | PR 5 categories | Upgraded gatherx to 0035 (backend image rebuilt; Beat, worker and API stopped, then migrated). The deploy order (API and Beat first, the worker drained, then migrate) is now in deploy-azure section 9. Review fixes: the real-stack drain stops on an idle queue and fails on a failed or retried task; the web e2e profile mocks are typed with the generated Profile; the worker pushes only the listed outbox events to the activity sockets. Migration 0036 moves activities, interests and pins to the twelve broad categories and drops `cover_color_key` and `is_team_based` (D-34); `asks_level` added. Profile charts under the header for everyone (20-week heatmap, radar over all twelve), host-confirmed attendance only; the Stats tab removed; one neutral cover tint; generic share image. Web roadmap T-W8.01 notes the RQ1 twelve-category rerun and the text-embedding idea to evaluate. Rehearsed on gatherx_rehearsal; the development database is upgraded after the merge | owner review; after the merge upgrade gatherx to 0036, then PR 6 (plan first)
- 2026-12-23 | PR 4 badges | Upgraded gatherx to 0034 (backend image rebuilt first, worker and Beat stopped, then migrated; fixed order now in README and here). Test fix: the outbox drain runs until no row is due, with a pass limit. Badges removed (ADR 0026 decision 5): the `badges` module, `attendance.verified` and `badge.awarded`, `GET /users/{username}/badges`, `NotificationItem.badge`, the profile badge section and its text in three languages, the RQ3 `badge_catalog_version` field. Migration 0035 deletes the badge notices and their outbox rows and drops the tables and `notifications.badge_id`; its downgrade restores the structure only. Rehearsed on gatherx_rehearsal; the development database is upgraded after the merge | owner review; after the merge upgrade gatherx, then the PR 5 plan review
- 2026-12-22 | PR 3 roles | Migration 0034 drops user_roles (downgrade gives every user participant only); the role checks are replaced by an account-active check with the same 401 AUTH_REQUIRED; Profile.roles and the Role enum removed (ADR 0026 decision 7); RequireRole and the unused web zustand removed; system_design remove-member endpoint corrected. Rehearsed on gatherx_rehearsal; the development database is upgraded after the merge | owner review; after the merge upgrade gatherx, then PR 4
- 2026-12-22 | Docs: ui-spec 2.1 | ui-spec 2.1 "Observatory" (colour and level-gold tokens, coolicons Duotone plus lucide, state layers, star field and aurora, photo banner card and cover, sidebar states, motion table, reduced motion, reference order HIG, shadcn/ui, Material 3); LAYOUT (Create activity outline button, card structure, Home at 768 to 1279 px, cover photo, gear for members, Android next activity and Alerts); D-14 superseded by D-32; D-33 adds the activity photo banner before U0 and ends full mock rounds; a1.md and web_architecture synced. Docs only. | PR; then PR 3 after the merge
- 2026-12-22 | Docs: PLAN cleanup | Dead AGENTS.md section references fixed (PLAN, a1.md, web roadmap, hosting options, frontend/web/AGENTS.md, README). Decision rows cut to two sentences, full D-04, D-25 and D-29 wording archived. Closed the Phase 2 to 5 review tasks (owner review, merged in PR #2) and T-0.02 to T-0.04; T-0.06 deferred. Untested invariants listed in the Backlog, the pre-deploy ones added to T-W7.05 and T-W8.02. CI exception notes what `pnpm check` misses. | PR; then ADR 0026 (PR 2)
- 2026-12-22 | Docs: facts sync | README, AGENTS.md and PLAN.md corrected against the code: Android rebuild status, RQ1 to RQ3 online versus planned, fees as information only, the real settings sections, Nginx and online prediction and grouping marked planned, repository map, ADR range, system_design v3.20, D-14 before D-15. English-only screenshot rule (AGENTS.md section 10); bundle wording (225 kB warning, 250 kB limit); deferred audit findings in the Backlog; a1.md lists the checks owed when A1.03 resumes. zh-CN and ms screenshots deleted locally (untracked). | PR; then ADR 0026
- 2026-12-21 | Docs: owner rules | PR #69 merged. New rules: the web is the baseline and the app follows it (AGENTS.md section 7); A1 runs continuously, then the pre-deploy security tasks, then deploy (D-25, D-29, roadmap). Recorded the nine deploy decisions in docs/plans/deploy-azure.md section 11 (Namecheap .me with auto-renew off, Brevo, VM always on, 443 only from Cloudflare with an origin certificate, no backups). | Push A1.01 and open its PR; then A1.02 (auth and onboarding)
- 2026-12-21 | A1.01 | i18n runtime on the shared JSON (59 new keys in en, zh-CN, ms), theme tokens and fonts, one query client with session-loss sign-out, Explore and Account tabs with Lucide icons, UI kit, mobile ESLint (in `make lint-backend`). Web `time.ts` and `format.ts` moved to `frontend/shared/i18n`; web and app assert the same strings. Garbled-translation test added; fixed the broken zh-CN `errors:translation.loadFailed`. Emulator run in zh-CN and ms, light and dark (frontend/mobile/screenshots/a1.01, 19 files). Web entry 209.86 kB gzip. | PR after #68 merges; then T-W7 and A1.02
- 2026-12-21 | A1.00 (part 1) | ADR 0025, AGENTS.md thaw, key runbook simplified, T-6.01 done, T-9.05 pointed to A1. SDK complete; JDK 25 rejected by the AGP CMake step, JDK 17 works; the pnpm layout exceeds 260 characters and the junction does not shorten it. | Owner decides the long-path fix and creates the emulator
- 2026-12-21 | Docs: A1 decisions | Recorded the owner's answers to the eleven A1 questions (D-29), added the Reno 13 setup, push text and OPPO test plan, and the release-key runbook. Added Android Studio and signing files to .gitignore. | Owner reports the SDK installed, then the emulator steps and A1.00
- 2026-12-21 | T-6.06 | Locked and verified the independent research environment. Grouping uses an exact shared integer score, random and snake baselines, and both seeded GA variants. Six focused tests, 200 Hypothesis examples and 132 backend unit tests passed. T-6.02 validated the owner's local Kaggle file. | PR #54 review; T-6.07 benchmarking follows
- 2026-12-21 | T-6.07 | RQ3 timing and full benchmark complete. Compared both GA initializations on 360 cases and five seeds. All 252 CP-SAT instances proved optimal. Published per-run data, solver gaps, paired improvements, Wilcoxon sensitivity and budget tables, and figures. | Review and merge; T-6.03 and T-6.04 await the RQ2 evidence decision
- 2026-12-21 | T-6.07 follow-up | Published version 2 with both budget-matched baselines, balance-loss and density analyses, three weight settings, and one Holm family for the 18 paired F contrasts. | Owner review after CI; T-6.03 and T-6.04 await the RQ2 evidence decision
- 2026-12-21 | T-6.05 and RQ3 pause | Verified fixed-input headcount and strict shortfall against exact enumeration for N <= 12. Recorded the memetic proposal and Option A without running any RQ3 experiment. | Review T-6.05 after CI; RQ3 awaits the advisor discussion
- 2026-12-21 | D-06/D-09/D-22/D-23 | Recorded the research and attendance-rate decisions. Local search completed 180/180 serial timings within 2 s. Added the owner-only attendance rate and planned the two RQ2 feature contracts. | Review the profile change; T-6.03 implementation awaits approval
- 2026-12-21 | T-6.03 | Implemented Kaggle D-1 and synthetic T-24h/T-2h feature inputs and whole-date folds. Cutoff excluded 38,563 Kaggle rows (1,792 no-shows); 63,272 rows share the main and supplemental masks after embargo. | Review after CI; model fitting and one held-out comparison belong to T-6.04
- 2026-12-21 | CI minutes | Added path-based jobs, PR browser smoke tags, full main and manual browser runs, and cancellation of superseded runs. Documented the local verification exception. | Review local checks; run full manual CI after the reset; confirm the T-6.04 plan
- 2026-12-21 | T-6.04 | Ran the frozen Kaggle benchmark once. CatBoost was the provisional validation candidate. Portable paired Brier intervals against the overall rate include zero. Published aggregate tables, calibration curves and the manifest. | Owner review under the temporary local verification rule
- 2026-12-21 | T-6.04 follow-up | Published the fixed Bayesian baseline, full-cohort ranking metrics, and exploratory history strata. Bayesian Brier was 0.192946. History was available for 38.84% of test appointments. | Owner review under the temporary local verification rule
2026-12-21 | T-6.04 prior sensitivity and D-24 | Published strengths 5 and 20 around the prespecified 10. Recorded Bayesian production risk, documented the cross-tab browser flake, and drafted the T-6.08 offline replay protocol. | Owner PR review and T-6.08 plan decisions
2026-12-21 | Plan cleanup | Archived closed work and older sessions, linked reference details and kept active statuses on the board. | Continue T-6.08 and follow D-25 for W7 and A1
2026-12-21 | T-6.08 | Built the weighted and popularity rankers and the independent RQ1 simulator, froze the normalisation rules on validation and evaluated the test fold once. Weighted + MMR 0.478 NDCG@10 against 0.265 and 0.279 for the baselines, 0.508 for weighted alone. | Owner review (PR #64 merged)
2026-12-21 | A1.00 (part 2) | Repo moved to C:\cp2; deps and venvs rebuilt from lockfiles; Compose project name fixed to `gatherx`; JDK 17 recorded. Native build still fails on CMake object paths (~370 chars); a diagnostic short CMake staging dir builds the full debug APK. Emulator Pixel_8_Pro (API 36) runs; W4 check blocked: Chrome 133 refuses the `__Host-` CSRF cookie on http://localhost (InvalidPrefix). | Owner decides the staging-dir fix and the W4 sign-in route
- 2026-12-21 | A1.00 (part 3) | Short CMake staging plugin (settings.gradle, Windows only) builds the full debug APK with no init script; installed and run on the Pixel_8_Pro emulator (register, sign in, list, detail, RSVPs, unverified join refused). D-29 items 10 and 11 amended: emulator for development, Reno 13 once after deployment; W4 web check replaced by A1.05's in-app check. Hosting options written (D-04). cp2_project clone and old Docker resources removed. | Owner reviews the PR and the hosting questions; then A1.01
2026-12-21 | Docs: deploy plan | D-04 decided (Azure for Students VM, student domain, Cloudflare, short test then delete). Wrote docs/plans/deploy-azure.md: B2s in Southeast Asia (about USD 47 a month), portal and security steps, Cloudflare Full (strict), Brevo recommended, W7 blockers (T-W7.05 security part; T-W7.02 revocation recommended), deletion steps. Plan only. | Owner answers its section 11; A1.01
- 2026-12-22 | A1.02 | Sign in, register, forgot password, verify banner and onboarding on the shared Zod schemas (react-hook-form, `@hookform/resolvers`, `zod`); `Stack.Protected` gate (signed out to sign-in, no username to onboarding); `Select`, `Chip`, `CheckRow`, `FormTextField`; `Screen` avoids the keyboard. Node tests 31. Emulator run in en, zh-CN and ms, light and dark (frontend/mobile/screenshots/a1.02). Full local gate green: pytest 705, web unit 647, e2e 301 passed, entry 209.86 kB gzip, no web file changed. | PR after #70 merges; then A1.03
2026-12-22 | Docs: ADR 0026 (PR 2) | ui-spec v2.0 and LAYOUT (web and Android parts) with the owner's corrections; ADR 0026 (one user type, server CLI, twelve broad categories, levels, no badges, RQ3 on RSVP levels, PR 3 to PR 6 API exception); system_design 3.21 (INV-09 retired, INV-13 and INV-26 amended, §2.3 ADR list with reasons, SQL rules §15.5, permission table by relation); D-30, D-31 and the new order; roadmap, web architecture, deploy plan, README and a1.md (parity table) synced. Docs only. | PR; then the guardrails PR
2026-12-22 | Guardrails | ExecPlan docs/plans/guardrails.md (N1 to N9). `pnpm check` adds ruff format, the mobile tests and the protected-files check; Git hooks for secrets, blocked files, images, published migrations, research artifacts and AI attribution, run again over the PR's commits in CI; repositories-never-commit test; web UI layer import rules and `frontend/shared` without DOM types; Claude Code deny rules and Codex forbidden rules; `pnpm db:backup` and `db:restore-copy` (gatherx_rehearsal only). Every guard proved with a failing and a passing example. New CI steps not yet run in CI (quota). | PR; then design round 1; PR 3 plan after the merge
