# GatherX

Activity coordination platform for recreational group activities that need a minimum headcount
(sports, tabletop games and more): find an activity, fill the slots, show up,
play in fair teams. Final Year Project, BSc Computer Science (Software Engineering).

> **Status:** web-first (ADR 0010). Backend core (auth, activities, RSVP and waitlist, outbox,
> reminders, attendance, realtime) is built. The web app's W0 to W6 work is done; W7 (security) and
> W8 (research features, pilot readiness) are planned (`docs/plans/web-roadmap.md`). The Android
> app is being rebuilt on the same API (A1, ADR 0025, `docs/plans/a1.md`); progress is in `PLAN.md`.

## Research

| RQ | Approach |
|---|---|
| RQ1 Recommendation | Online today: chronological ranker (`chronological-v1`). Planned (T-W8.01): hard filters + weighted ranking + MMR diversity, which the offline replay favoured (D-26, D-27) |
| RQ2 Attendance | Planned online (T-W8.02): Beta-Binomial reliability risk score, group shortfall risk and risk-based reminders (D-24). Logistic regression, LightGBM and CatBoost are offline comparators (D-23) |
| RQ3 Team formation | Planned online (T-W8.04): snake-start local search (D-22). Random, snake draft, the genetic algorithm and CP-SAT are offline comparators |

## Product

Fees are shown as information only; GatherX processes no payments (D-10).

**Done**

| Client | For | Features |
|---|---|---|
| Web app (W0 to W6) | Participants, hosts | For You, Explore (pinned categories, area filter, search), activity page, create (slots, waitlist, visibility, fee as information), RSVP and waitlist offers, invitations, host management and attendance verification, group chat with polls, gear checklist, calendar, in-app and email notifications and reminders, profile with stats and attendance badges, share links, settings (account, appearance, privacy, language, notifications) |

**In progress**

| Client | For | Features |
|---|---|---|
| Android app (A1) | Participants, hosts | Rebuilt on the same API, following the web (ADR 0025) |

**Planned**

| Client | For | Features |
|---|---|---|
| Web app, W7 | Everyone | MFA, sessions and account, privacy settings enforced server-side, translation review, hardening audit |
| Web app, W8 | Everyone | RQ1 ranker, RQ2 risk and reminders, web QR check-in, RQ3 teams, pilot readiness |
| Server CLI (T-W8.05) | The owner | Deactivate an account, take down an activity, attendance audit, experiment freeze, pseudonymised export (ADR 0026) |

Languages: English, Simplified Chinese, Bahasa Melayu. No iOS. No map UI.

## Architecture

```
 Web (React + Vite)        Android (Expo, rebuilt under A1)
          \                    /
           +-- Nginx (planned) +     TLS, static SPA, /a/ /u/ previews, /media, /ws
                    |
       FastAPI modular monolith      REST + OpenAPI + WebSocket
          |                |
 PostgreSQL + PostGIS    Redis       source of truth / broker, pub/sub, tickets
          |                |
       Celery workers + Beat         outbox, reminders, email (predictions and teams: planned, W8)
```

The repository has no Nginx configuration yet (T-W8.06). In development, Vite serves the web app and
proxies the API. The online prediction and team-formation services are not built or mounted yet.

Design: `docs/architecture/system_design.md` (backend), `docs/architecture/web_architecture.md`
(web), `docs/adr/` (decisions).

## Stack

Web: React 19, Vite, TypeScript, Tailwind v4, shadcn/ui, TanStack Query, React Hook Form + zod,
FullCalendar, dnd-kit, ECharts, i18next. Backend: Python 3.14, uv, FastAPI, SQLAlchemy 2.0 (sync),
Alembic, Celery. Data: PostgreSQL 16 + PostGIS, Redis 7. ML: scikit-learn, LightGBM, CatBoost,
OpenSkill (offline research), OR-Tools. Ops: Docker Compose, GitHub Actions; Nginx planned
(T-W8.06). All free or open source.

## Run locally

Prerequisites: Git, Docker Desktop, Node.js + pnpm, Python 3.14 + uv.

```bash
cp .env.example .env
uv sync --project backend --locked && pnpm install --frozen-lockfile
make dev                     # postgres, redis, mailpit + API
make migrate
pnpm --filter web dev        # http://localhost:5173
make test && make lint
```

Mailpit (dev email): http://localhost:8025. Celery runs in Docker (not native Windows).

Once per clone, turn on the repository's Git hooks (secrets, screenshots, published migrations and
research artifacts, commit-message checks; see [the guardrails plan](docs/plans/guardrails.md)):

```bash
git config core.hooksPath .githooks
```

Before a migration that removes or merges data, back up the dev database and rehearse on a copy.
`db:restore-copy` only ever writes to `gatherx_rehearsal`; dumps go to `backups/` (git-ignored).

```bash
pnpm db:backup                          # backups/gatherx-<revision>-<UTC time>.dump
pnpm db:restore-copy --upgrade          # newest dump -> gatherx_rehearsal, compare rows, alembic upgrade
```

Apply every new migration in this order. The worker and Beat run the code built into their image,
not your checkout, so an old image can still use a table the migration removes.

```bash
docker compose build worker beat        # 1. rebuild the backend image; nothing starts yet
docker compose stop beat                # 2. stop Beat, then the worker once its running tasks end
docker compose stop -t 120 worker
make migrate                            # 3. with the API stopped (back up first, as above)
docker compose up -d --no-deps --no-build worker beat   # 4. the new worker and Beat, then the API
```

## Data policy

No participant data, raw Kaggle data or model artifacts in git. Pilot data only with research
consent, exported pseudonymised. Kaggle validates the pipeline only. Share analytics are daily
counts; no third-party trackers.

## Project

Capstone Project (PRJ3213 / CP2). Student: Aaron. Supervisor: Dr. Chin Teck Min.
Implementation partly assisted by OpenAI Codex under `AGENTS.md`; design, research and analysis
are the author's own. Private academic project, all rights reserved.
