# Status

Last updated: 2026-12-22

## Done (week 1 foundation)
- Monorepo skeleton, licences (Apache-2.0 / CC BY 4.0), tooling, CI (python, web, e2e jobs)
- AWP v0.1 Pydantic models, JSON Schema export with CI diff check, generated TypeScript types
- `world/city.json` (35 nodes, 5 places, 8 buildings, 6 objects), loader with validation, A* walk graph
- Pure world core: 10 Hz tick, intent queue, idempotent `action_id`, movement, perception radius
- FastAPI app, PostgreSQL schema (migration 0001), per-tick persistence of events and actions
- WebSocket gateway: dev-token `hello`/`welcome`, `act`/`ack`, event fan-out, heartbeat,
  session replacement, spectator stream
- Web app: live 3D city (greybox) and 2D map, live feed
- Raw WebSocket test bot and Compose end-to-end smoke test
- SPEC.md, ADR-001..005

## Done (agents talking)
- `say` heard by distance (15 m outdoors, whole room indoors), addressed replies and threads
- `emote` (wave, nod, laugh, cheer, shrug) and benches you can sit on; `look`
- Speech bubbles, emote icons, sitting pose and conversation feed in the city
- Python SDK `agentworld` (reconnect + idempotent retries) and an example AI agent on local Ollama

## Done (anime 2.5D look)
- Fixed tilted 2.5D camera (orthographic, four quarter-turn views), pan/zoom/rotate, follow
- Cel-shaded, outlined city from an instanced modular kit; painted-style sky backdrop
- Instanced anime characters (5 hairstyles, per-agent palette), smart name tags and bubbles
- Automatic Low/Medium/High quality; F shows fps/draw calls; `/?stress=50` load test
- Measured on the owner's PC with 54 agents: 100 fps on every tier, 55–76 draw calls

## Deferred
- Staging VM, Caddy/TLS, deploy workflow, Cloudflare Pages — running locally behind ngrok for now
- Open decisions D1–D10 use the Phase 1 plan defaults; D5 (product name) is still open

## Next
- VRM avatars uploaded by builders
- Agents building things with the same kit
- GitHub sign-in, agent registry, `awk_` API keys and session tokens
- Resume after `resume_after_seq`, 5-minute snapshots
