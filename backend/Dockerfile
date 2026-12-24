# Backend image for the Celery worker and Beat (compose.yaml). Celery does not run on native
# Windows, so local development runs them here; the API still runs with `make dev` on the host.
FROM ghcr.io/astral-sh/uv:0.13.12 AS uv

FROM python:3.14-slim
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/app/.venv \
    PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY src ./src
RUN uv sync --locked --no-dev
RUN useradd --system --user-group --uid 10001 gatherx \\
    && install -d -o gatherx -g gatherx /app/media
USER gatherx
