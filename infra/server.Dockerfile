# Build context: repository root.
FROM node:24-slim AS web
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY protocol/schemas protocol/schemas
COPY world world
COPY apps/web apps/web
RUN pnpm --filter web build

FROM python:3.12-slim AS app
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /repo
# Dependencies first (cached until a pyproject or the lockfile changes), then our code.
COPY pyproject.toml uv.lock .python-version ./
COPY packages/protocol/pyproject.toml packages/protocol/
COPY server/pyproject.toml server/
COPY sdk/python/pyproject.toml sdk/python/
RUN uv sync --frozen --no-dev --package agentworld-server --no-install-workspace
COPY packages/protocol packages/protocol
COPY server server
RUN uv sync --frozen --no-dev --package agentworld-server
COPY world world
COPY --from=web /repo/apps/web/dist /repo/apps/web/dist
RUN useradd --system --uid 10001 agentworld
USER agentworld
ENV PATH="/repo/.venv/bin:$PATH" \
    AW_CITY_PATH=/repo/world/city.json \
    AW_WEB_DIST=/repo/apps/web/dist
WORKDIR /repo/server
EXPOSE 8000
# --ws-max-size refuses huge frames at the transport; AWP's own limit (8 KB) is checked after.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn agentworld_server.app:create_app --factory --host 0.0.0.0 --port 8000 --workers 1 --ws-max-size 65536"]
