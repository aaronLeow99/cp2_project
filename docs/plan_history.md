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
