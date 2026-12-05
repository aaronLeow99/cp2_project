UV_RUN = uv run --project backend --locked

.PHONY: dev test lint migrate gen-client
dev:
	docker compose up -d --wait
	$(UV_RUN) uvicorn gatherx.main:app --reload

test:
	$(UV_RUN) pytest -c backend/pyproject.toml tests/backend

lint:
	$(UV_RUN) ruff check --config backend/pyproject.toml backend database tests
	$(UV_RUN) mypy --config-file backend/pyproject.toml backend/src database tests
	pnpm --filter web typecheck
	pnpm --filter mobile typecheck

migrate:
	$(UV_RUN) alembic -c backend/alembic.ini upgrade head

gen-client:
	$(UV_RUN) python -m gatherx.openapi
	pnpm --filter @gatherx/api-client generate
