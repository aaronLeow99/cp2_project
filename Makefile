# CI entry point. Root package.json has cross-platform copies of test, lint and gen-client
# (pnpm test, pnpm lint, ...): keep both in sync; a change to one must be made in the other.
UV_RUN = uv run --project backend --locked
# Integration tests run by default (PostgreSQL and Redis from `make dev`); override with
# GATHERX_RUN_INTEGRATION=0 to run only unit tests.
GATHERX_RUN_INTEGRATION ?= 1
export GATHERX_RUN_INTEGRATION

.PHONY: dev test test-backend lint lint-backend migrate gen-client
dev:
	docker compose up -d --wait --build
	$(UV_RUN) uvicorn gatherx.main:app --reload

# test and lint cover backend and web; CI runs the backend targets in the foundation job and the
# web checks in the web job.
test: test-backend
	pnpm --filter web test

test-backend:
	$(UV_RUN) pytest -c backend/pyproject.toml tests/backend

lint: lint-backend
	pnpm --filter web typecheck
	pnpm --filter web lint

lint-backend:
	$(UV_RUN) ruff check --config backend/pyproject.toml backend database tests
	$(UV_RUN) mypy --config-file backend/pyproject.toml backend/src database tests
	$(UV_RUN) lint-imports backend/pyproject.toml
	pnpm --filter mobile typecheck

migrate:
	$(UV_RUN) alembic -c backend/alembic.ini upgrade head

gen-client:
	$(UV_RUN) python -m gatherx.openapi
	pnpm --filter @gatherx/api-client generate
