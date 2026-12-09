# GatherX

Activity coordination platform for recreational group activities that need a minimum headcount
(badminton, futsal, board games, mahjong and more): find an activity, fill the slots, show up,
play in fair teams. Final Year Project, BSc Computer Science (Software Engineering).

> **Status:** web-first (ADR 0010). Backend core (auth, activities, RSVP and waitlist, outbox,
> reminders, attendance, realtime) is built. The web app is being extended from the organiser
> console into the full product (W0 to W8, `docs/plans/web-roadmap.md`). The Android app is frozen
> and will be rebuilt from the finished web.

## Research

| RQ | Approach |
|---|---|
| RQ1 Recommendation | Hard filters + weighted ranking + MMR diversity |
| RQ2 Attendance | Calibrated no-show prediction + Poisson-binomial shortfall risk + risk-based reminders |
| RQ3 Team formation | Genetic algorithm with OpenSkill, benchmarked against random, snake draft, CP-SAT |

## Product

| Client | For | Features |
|---|---|---|
| Web app | Participants, hosts | For You, Explore (pinned categories, area filter), activity page, create (free or paid, slots, waitlist, visibility), RSVP and offers, group chat, calendar and email reminders, notifications, profile and stats, share links, settings (account, dashboard, appearance, security and MFA, language) |
| Web `/admin` | Researchers, admins | Experiments, attendance audit, moderation, pseudonymised exports |
| Android (frozen) | Participants | Rebuilt later on the same API |

Languages: English, Simplified Chinese, Bahasa Melayu. No iOS. No map UI.

## Architecture

```
 Web (React + Vite)        Android (Expo, frozen)
          \                    /
           +----- Nginx ------+      TLS, static SPA, /a/ /u/ previews, /media, /ws
                    |
       FastAPI modular monolith      REST + OpenAPI + WebSocket
          |                |
 PostgreSQL + PostGIS    Redis       source of truth / broker, pub/sub, tickets
          |                |
       Celery workers + Beat         outbox, reminders, email, predictions, GA
```

Design: `docs/architecture/system_design.md` (backend), `docs/architecture/web_architecture.md`
(web), `docs/adr/` (decisions). Repo map: `AGENTS.md` section 4.

## Stack

Web: React 19, Vite, TypeScript, Tailwind v4, shadcn/ui, TanStack Query, React Hook Form + zod,
FullCalendar, dnd-kit, ECharts, i18next. Backend: Python 3.14, uv, FastAPI, SQLAlchemy 2.0 (sync),
Alembic, Celery. Data: PostgreSQL 16 + PostGIS, Redis 7. ML: scikit-learn, LightGBM, CatBoost,
OpenSkill, OR-Tools. Ops: Docker Compose, Nginx, GitHub Actions. All free or open source.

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

## Data policy

No participant data, raw Kaggle data or model artifacts in git. Pilot data only with research
consent, exported pseudonymised. Kaggle validates the pipeline only. Share analytics are daily
counts; no third-party trackers.

## Project

Capstone Project (PRJ3213 / CP2). Student: Aaron. Supervisor: Dr. Chin Teck Min.
Implementation partly assisted by OpenAI Codex under `AGENTS.md`; design, research and analysis
are the author's own. Private academic project, all rights reserved.
