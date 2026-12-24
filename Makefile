# CI entry point. Root package.json has cross-platform copies of test, lint and gen-client
# (pnpm test, pnpm lint, ...): keep both in sync; a change to one must be made in the other.
UV_RUN = uv run --project backend --locked
# Integration tests run by default (PostgreSQL and Redis from `make dev`); override with
# GATHERX_RUN_INTEGRATION=0 to run only unit tests.
GATHERX_RUN_INTEGRATION ?= 1
export GATHERX_RUN_INTEGRATION

.PHONY: dev test test-backend lint lint-backend migrate gen-client seed-demo
dev:
	docker compose up -d --wait --build
	$(UV_RUN) uvicorn gatherx.main:app --reload

# test and lint cover backend, web and the app's node tests; CI runs the backend targets in the
# foundation job, the app tests there only when the app or shared code changed, and the web checks
# in the web job.
test: test-backend
	pnpm --filter web test
	pnpm --filter mobile test

test-backend:
	$(UV_RUN) pytest -c backend/pyproject.toml tests/backend

lint: lint-backend
	pnpm --filter web typecheck
	pnpm --filter web lint
	pnpm --filter web exec tsc -p ../shared/tsconfig.json

lint-backend:
	$(UV_RUN) ruff check --config backend/pyproject.toml backend database tests
	$(UV_RUN) ruff format --check --config backend/pyproject.toml backend database tests
	$(UV_RUN) mypy --config-file backend/pyproject.toml backend/src backend/scripts database tests
	$(UV_RUN) lint-imports backend/pyproject.toml
	pnpm --filter mobile typecheck
	pnpm --filter mobile lint

migrate:
	$(UV_RUN) alembic -c backend/alembic.ini upgrade head

# Local development only: demo users, venues and activities (backend/scripts/seed_demo.py).
# Refuses a database that is not local. `make seed-demo JOIN_AS=<username>` books that account
# into two activities; `make seed-demo RESET=1` only removes the demo rows.
seed-demo:
	$(UV_RUN) python backend/scripts/seed_demo.py --i-am-on-dev $(if $(JOIN_AS),--join-as $(JOIN_AS)) $(if $(RESET),--reset)

gen-client:
	$(UV_RUN) python -m gatherx.openapi
	pnpm --filter @gatherx/api-client generate
