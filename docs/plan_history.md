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
