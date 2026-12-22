#!/usr/bin/env bash
# End-to-end smoke test: start Postgres + server with Compose, walk the raw_ws bot along a
# 3-stop route, then tear everything down. Exits with the bot's exit code.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f infra/docker-compose.yml -p agentworld-e2e)
cleanup() { "${COMPOSE[@]}" down -v >/dev/null 2>&1 || true; }
trap cleanup EXIT

"${COMPOSE[@]}" up -d --build --wait

for _ in $(seq 1 60); do
  if curl -fsS http://localhost:8000/health >/dev/null; then break; fi
  sleep 1
done
curl -fsS http://localhost:8000/health

PY=(uv run python)
"${PY[@]}" examples/raw_ws/bot.py --url ws://localhost:8000/v1/awp --name e2e-bot \
  --route loc:cafe,loc:library,loc:plaza --timeout 300

"${PY[@]}" examples/raw_ws/talk_check.py --url ws://localhost:8000/v1/awp --timeout 30
