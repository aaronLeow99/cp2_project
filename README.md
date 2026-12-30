# GatherX

GatherX helps people organise recreational group activities that need a minimum number of players, such as
sports and tabletop games: find an activity, fill the places, show up, and play in fair teams.
It has a web app and an Android app on one backend.

- Live site: <https://gatherx.me> (test deployment; it can go offline after the project)
- Android app: scan the QR code on the sign-in page
- Languages: English, Simplified Chinese, Bahasa Melayu

Capstone Project (PRJ3213 / CP2), BSc Computer Science (Software Engineering). Student: Aaron Leow Jun Hong.

## What it does

| Area | Features |
|---|---|
| Find | Home with For You and twelve category sections, Explore with search, filters and pinned categories, a browse region (all of Malaysia, a state or an area) |
| Join | RSVP with a level where the category asks for one, waitlist with timed offers, invitations, Copy link, share preview |
| Host | Create and edit with drafts and preview, an optional photo, members, manual attendance confirmation, a warning when too few people may come, automatic teams and match results |
| Together | Group chat with polls, gear checklist, calendar with `.ics`, reminders |
| Notices | In the app, phone push (Android), and only four kinds of email: verification, password reset, the 24-hour reminder and reminders a person sets |
| Account | Profile with statistics, privacy, username and password change, deleting the account |

The web and the App have the same features. The differences: push is only on Android; the web has a
right-click menu on activity cards, and in the App the same actions are on the activity page.

Fees are shown as information only; GatherX processes no payments. Out of scope: iOS, maps, two-factor
authentication, sign-in with Google, QR or GPS check-in, and the online experiment.

## Research

All evidence is offline: a public dataset and simulated worlds. It shows how the methods behave, not that
GatherX changes what people do.

| Question | What was compared | Result | In the product |
|---|---|---|---|
| RQ1 Recommendation | Chronological, popularity, weighted ranking, weighted + MMR on 1,140 simulated requests | NDCG@10: 0.265, 0.279, 0.508, 0.478. MMR gives up a little relevance for a more varied list | Weighted + MMR ranks For You |
| RQ2 Attendance | Historical rate, overall rate, Beta-Binomial, logistic regression, LightGBM and CatBoost on 14,409 held-out medical appointments | Brier score (lower is better): 0.239 for the historical rate, 0.194 for the overall rate and the classifiers, 0.193 for Beta-Binomial, a small but clear gain over the overall rate | Beta-Binomial and a Poisson-binomial shortfall risk, shown to the host in words only |
| RQ3 Team formation | Random, snake draft, genetic algorithm, local search and exact CP-SAT on 360 synthetic cases with three levels | Local search is better than snake in 228 cases, the same in 132 and never worse; it reached the proven optimum in all 252 cases small enough to prove one | Local search with hidden OpenSkill ratings |

Protocols and full results: [`docs/plans/t-6.08.md`](docs/plans/t-6.08.md) (RQ1),
[`t-6.04.md`](docs/plans/t-6.04.md) and [`t-6.04-followup.md`](docs/plans/t-6.04-followup.md) (RQ2),
[`t-6.07-followup.md`](docs/plans/t-6.07-followup.md) and [`t-w8.04.md`](docs/plans/t-w8.04.md) (RQ3). How to run
them: [`research/README.md`](research/README.md).

## Architecture

```
 Web (React + Vite)        Android (Expo)
          \                    /
           +------ Nginx ------+     TLS, static files, /share/, /media/, /download/, /ws/
                    |
       FastAPI modular monolith      REST + OpenAPI + WebSocket
          |                |
 PostgreSQL + PostGIS    Redis       source of truth / broker, pub/sub, tickets
          |                |
       Celery worker + Beat          outbox, reminders, email, push, cleanup
```

| Part | Main technology |
|---|---|
| Web | React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query, React Hook Form + zod, FullCalendar, i18next |
| Android | Expo 57, React Native 0.86, Expo Router, Reanimated, expo-notifications |
| Backend | Python 3.14, FastAPI, SQLAlchemy 2.0, Alembic, Celery, OpenSkill |
| Data | PostgreSQL 16 + PostGIS, Redis 7 |
| Research | scikit-learn, LightGBM, CatBoost, OR-Tools |
| Operations | Docker Compose, Nginx, Cloudflare, GitHub Actions |

| Folder | Contents |
|---|---|
| `backend/` | API, worker, server commands |
| `database/migrations/` | Schema history, `0001` to `0047` |
| `frontend/web/`, `frontend/mobile/`, `frontend/shared/` | Web app, Android app, shared texts, schemas and API client |
| `research/` | Simulators, experiments and published results |
| `infra/` | Nginx configuration and the deployment runbook |
| `tests/` | Backend and App tests; the web's tests are next to its code and in `frontend/web/e2e/` |
| `docs/` | [System design](docs/architecture/system_design.md), [web architecture](docs/architecture/web_architecture.md), [decisions](docs/adr/), [UI rules](docs/design/ui-spec.md), [security review](docs/security/asvs-l1.md) |

Status and open points are in [`PLAN.md`](PLAN.md).

## Run locally

Prerequisites: Git, Docker Desktop, Node.js 22.13 or later with pnpm, Python 3.14 with uv.

```bash
cp .env.example .env
uv sync --project backend --locked && pnpm install --frozen-lockfile
make dev                     # postgres, redis, mailpit + API
make migrate
pnpm --filter web dev        # http://localhost:5173
```

Emails sent in development arrive in Mailpit, <http://localhost:8025>. Celery runs in Docker, because it does
not run natively on Windows: `docker compose build worker beat`, then `docker compose up -d worker beat`.
Android: `pnpm --filter mobile android` (setup in [`docs/plans/a1.md`](docs/plans/a1.md)).

Check everything before a commit, and turn on the Git hooks once per clone (they block secrets, screenshots
and changes to published migrations and research results):

```bash
pnpm check                              # lint, types, tests, generated API client
git config core.hooksPath .githooks
```

<details>
<summary>Back up and migrate a development database that holds data</summary>

`db:restore-copy` only ever writes to `gatherx_rehearsal`; dumps go to `backups/` (git-ignored). Rehearse a
migration that removes or merges data on a copy first.

```bash
pnpm db:backup                          # backups/gatherx-<revision>-<UTC time>.dump
pnpm db:restore-copy --upgrade          # newest dump -> gatherx_rehearsal, compare rows, alembic upgrade
```

The worker and Beat run the code built into their image, so an old image can still use a table that the
migration removes. Apply every new migration in this order:

```bash
pnpm db:backup                          # 1. back up, whenever the database holds data
docker compose build worker beat        # 2. rebuild the backend image; nothing starts yet
                                        # 3. stop the API (Ctrl+C where `make dev` runs uvicorn)
docker compose stop beat                #    and Beat, so nothing new is queued
docker compose exec worker celery -A gatherx.worker.celery_app inspect active   # 4. until "empty"
for q in default email notifications compute; do docker compose exec -T redis redis-cli LLEN "$q"; done
                                        #    every queue at 0: the worker has finished the queue
docker compose stop worker              #    then stop the worker
make migrate                            # 5. migrate
docker compose up -d --no-deps --no-build worker beat   # 6. start the new worker and Beat
uv run --project backend --locked uvicorn gatherx.main:app --reload   # 7. start the API last
```

</details>

Deployment: [`infra/deploy/runbook.md`](infra/deploy/runbook.md).

## Data policy

Git holds no participant data, raw Kaggle data, model files, keys or passwords. Kaggle data is used only for
the offline comparison. Share statistics are daily totals with no IP address or user agent. There are no
third-party trackers.

## About this repository

This is the cleaned public version of the project. It was developed in a private repository with about 150 pull
requests; numbers such as #126 and the commit ids in the research files refer to that repository.

Source code and tests were written largely with two coding agents, OpenAI Codex and Claude Code (Anthropic). The
author chose the problem, the scope and the research questions, approved the plans, made the decisions and is
responsible for the result.

Academic capstone project. All rights reserved.
