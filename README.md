# GatherX

An intelligent activity coordination platform for recreational group activities
(futsal, badminton, board games). GatherX helps people find activities, fill them,
show up, and play in fair teams.

> **Status:** Design frozen except for pending decisions. Stage 1 Foundation is under development (see [PLANS.md](PLANS.md)).

---

## Why

Casual group activities often fail for three reasons:

1. People cannot find a suitable activity nearby at the right time and level.
2. Activities collapse because registered people do not show up.
3. Teams are formed unfairly, so games are one-sided.

GatherX addresses each with a research component:

| Research question | Approach |
|---|---|
| **RQ1** Recommendation | Hard-constraint filtering (PostGIS, time, skill, capacity) + weighted ranking + MMR diversity re-ranking |
| **RQ2** Attendance | Calibrated no-show prediction + Poisson-binomial shortfall risk + risk-based reminder and reconfirmation policy |
| **RQ3** Team formation | Genetic algorithm with OpenSkill ratings, benchmarked against random, snake draft and CP-SAT |

This is a Final Year Project (BSc Computer Science, Software Engineering).

---

## Product

| Client | For | Main features |
|---|---|---|
| Android app | Participants | Discover and recommendations, RSVP and waitlist, activity chat, QR / GPS check-in, push reminders, team view |
| Web console | Organisers, researchers, admins | Create and manage activities, attendance verification, team generation and results, research dashboard, moderation |

iOS is out of scope.

---

## Architecture

```
Android App (Expo RN)       Web Console (React + Vite)
          \                       /
           +------ Nginx --------+      TLS, rate limiting, static files
                     |
        FastAPI modular monolith         REST + OpenAPI + WebSocket
           |                  |
   PostgreSQL + PostGIS     Redis        source of truth / broker, pub/sub
           |                  |
        Celery workers + Beat            outbox, reminders, predictions, GA
```

Key design decisions:

- One deployable backend (modular monolith), not microservices
- PostgreSQL is the source of truth; database constraints enforce capacity and time conflicts
- Transactional outbox and idempotent tasks for reliable background work
- Research experiments are versioned, frozen during the pilot, and reproducible from seed and config

Full design: [docs/architecture/system_design.md](docs/architecture/system_design.md).
Decision history: [docs/adr/](docs/adr/).

---

## Tech stack

| Layer | Technologies |
|---|---|
| Mobile | Expo, React Native, TypeScript, Expo Router, NativeWind |
| Web | React, Vite, TypeScript, Tailwind CSS, shadcn/ui, ECharts |
| Backend | Python 3.14, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, Celery |
| Data | PostgreSQL 16, PostGIS, Redis 7 |
| ML / optimisation | scikit-learn, LightGBM, CatBoost, OpenSkill, OR-Tools CP-SAT, NumPy GA |
| Infrastructure | Nginx, Docker Compose, GitHub Actions, Let's Encrypt, Sentry |

---

## Repository layout

```
frontend/   mobile (Expo), web (React), shared (generated API client, schemas)
backend/    FastAPI app: core/, modules/, integrations/, outbox/, worker/, ml/
database/   Alembic migrations, init SQL, seeds
tests/      unit, integration, concurrency, property, contracts, e2e
research/   protocols, configs, simulation, pipelines, benchmarks, results
docs/       architecture, ADRs, API, runbooks
infra/      nginx, deploy / backup / restore scripts
```

---

## Getting started

Stage 1 uses Python 3.14, uv, Node.js 26 LTS, pnpm 12.25.1 and Docker Compose.
GNU Make is optional on Windows. For local Android builds, install the SDK and
JDK required by Expo SDK 57 and enable USB debugging on an Android phone.

Create `.env` in the repository root. Set `POSTGRES_PASSWORD` to a local password,
`DATABASE_URL` to `postgresql+psycopg://gatherx:<url-encoded-password>@127.0.0.1:5432/gatherx`,
and `REDIS_URL` to `redis://127.0.0.1:6379/0`.

On Windows, set the store path before running pnpm to reuse the persistent user store:

```powershell
$env:npm_config_store_dir = Join-Path $env:LOCALAPPDATA 'pnpm/store'
```

From the repository root, use these commands in PowerShell or a shell:

```sh
uv sync --project backend --locked
pnpm install --frozen-lockfile
docker compose up -d --wait
uv run --project backend --locked alembic -c backend/alembic.ini upgrade head
uv run --project backend --locked uvicorn gatherx.main:app --reload
```

In another terminal, verify `http://127.0.0.1:8000/health/ready` and run
`pnpm --filter web dev`. Open the URL printed by Vite. The Web and Android
readiness views both display `db ok, redis ok` when the checks pass.

For the Android demo, connect and authorise the phone, then run:

```sh
adb devices
adb reverse tcp:8000 tcp:8000
adb reverse tcp:8081 tcp:8081
pnpm --filter mobile android
```

If the development build is already installed, start Metro with
`pnpm --filter mobile start` and open GatherX on the device.

Run `make lint`, `make test` and `make gen-client` when Make is available.
To regenerate the schema and TypeScript client from PowerShell, run
`uv run --project backend --locked python -m gatherx.openapi` followed by
`pnpm --filter @gatherx/api-client generate`. To include integration tests, start
and migrate the services, set `GATHERX_RUN_INTEGRATION=1` in the test process's
environment, and run
`uv run --project backend --locked pytest -c backend/pyproject.toml tests/backend`.

See [PLANS.md](PLANS.md) for the current Stage 1 verification status.

## Research data policy

- No real participant data, raw Kaggle data or model artifacts are committed.
- Pilot data is collected only with research consent and exported pseudonymised.
- Kaggle data is used only to validate the modelling pipeline, never as evidence of
  performance on GatherX users.

---

## Documentation

| Document | Audience | Purpose |
|---|---|---|
| [README.md](README.md) | People | What the project is and how to run it |
| [docs/architecture/system_design.md](docs/architecture/system_design.md) | People and agents | Frozen architecture, data model, invariants |
| [PLANS.md](PLANS.md) | People and agents | Roadmap, tasks, progress log |
| [AGENTS.md](AGENTS.md) | AI coding agents | Working rules, commands, boundaries |
| [docs/adr/](docs/adr/) | People | Why design decisions were made |

---

## Project information
Parts of the implementation are developed with AI coding assistance (OpenAI Codex)
under the rules in [AGENTS.md](AGENTS.md). All design decisions, research design and
analysis are the author's own and are documented in the ADRs and thesis.

## License

Private academic project. All rights reserved unless stated otherwise.