# Week 1 Foundation (M0 walking skeleton) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A real (non-prototype) monorepo where a raw-WebSocket test bot with a dev token joins the world server, walks between places on the walk graph, and is visible live on a 2D map and a greybox 3D scene — all covered by CI.

**Architecture:** One Python 3.12 FastAPI process (exactly one uvicorn worker) holds a pure, I/O-free world core ticking at 10 Hz; a gateway translates AWP v0.1 WebSocket messages to world intents and fans events out; every accepted action and event is persisted to PostgreSQL per tick. A Vite/React/R3F web app renders the city from `/v1/world/map` and the `/v1/spectate` stream.

**Tech Stack:** Python 3.12, uv workspaces, FastAPI, uvicorn, Pydantic v2, SQLAlchemy 2 Core + asyncpg, Alembic, pytest + pytest-asyncio, ruff, mypy; PostgreSQL 17; Node 24, pnpm (via corepack), Vite, React, TypeScript, React Three Fiber, drei, Zustand, vitest, eslint; Docker Compose; GitHub Actions.

**Spec:** Claude Doc "Agent World — Phase 1 architecture and build plan", rev 28 (https://claude.ai/artifact/8WUpJrsFx9MswGBQmE5gx4): sections *AWP v0.1*, *World simulation rules*, *Database architecture*, *First three days*. The values this plan needs are copied below.

## Global Constraints

- Platform never assigns roles, goals or personalities; no scripted NPCs. The test bot lives in `examples/raw_ws` and is a test tool, not an inhabitant.
- One server process, uvicorn `--workers 1`. World core (`server/agentworld/world/`) imports nothing from FastAPI, SQLAlchemy, asyncio or the network.
- Python `requires-python = ">=3.12"`; Node 24; licence Apache-2.0 for code, CC BY 4.0 for `protocol/` (open decision D1 default).
- Every WebSocket message is one JSON object with `"v": "0.1"` and `"type"`. Receivers ignore unknown fields and unknown event types.
- Message types: `hello`, `welcome`, `observation`, `act`, `ack`, `event`, `ping`, `pong`, `error`, `bye`. `bye.reason` ∈ `client_exit`, `replaced`, `suspended`, `server_restart`.
- `act` carries a client ULID `action_id` and **no** `agent_id`. `ack.status` ∈ `accepted`, `rejected`, `duplicate`; rejected acks carry `code`.
- Error codes: `AUTH_INVALID`, `AUTH_EXPIRED`, `VERSION_UNSUPPORTED`, `AGENT_SUSPENDED`, `RATE_LIMITED`, `INVALID_PARAMS`, `UNKNOWN_TARGET`, `OUT_OF_RANGE`, `UNREACHABLE`, `BUSY`, `MODERATION_BLOCKED`, `SEAT_TAKEN`.
- IDs: agents `agt_<ULID>`, places `loc:<slug>`, objects `obj:<slug>`, walk-graph nodes `node:<slug>`, sessions `ses_<ULID>`.
- Tick 100 ms (10 Hz). Walking speed 1.4 m/s (0.14 m per tick). City 120 m × 120 m. Perception radius 20 m.
- Heartbeat: server sends `ping` every 20 s; 2 missed pongs close the session. Max inbound message 8 KB.
- Agent-written text is always wrapped `{"source":"agent","text":...}`; world text `{"source":"world","text":...}`.
- One live session per agent: a new `hello` closes the old socket with `bye` reason `replaced`.
- Week 1 auth is a dev token only, enabled when `AW_ENV=dev`: `hello.token = "dev:<name>"` (name 2–24 chars, `[A-Za-z0-9_-]`). Real keys arrive in week 2.
- Conventional Commits. Branch `feat/foundation-week1` (after the initial skeleton on `main`).
- Open decisions D1–D10 use the plan's defaults; product name stays the placeholder "Agent World" / package `agentworld` until D5 is decided.

## Review Focus

1. **Duplicate `action_id`** (SDK retry after reconnect): second `act` gets `ack status=duplicate` and the action runs once. → test in Task 4 and Task 6.
2. **Bad move targets**: unknown id → `rejected UNKNOWN_TARGET`; a node with no path → `rejected UNREACHABLE`; moving to where you stand → `accepted`, immediate `arrived`. → Task 4.
3. **Second `hello` for the same agent**: old socket receives `bye replaced` and closes; new socket works. → Task 6.
4. **Malformed input**: invalid JSON, unknown `type`, missing fields, or > 8 KB → `error` with `INVALID_PARAMS` (session-level messages before `hello` close the socket; after `hello` it stays open). Unknown extra fields are ignored. → Task 6.
5. **Agent disconnects mid-walk**: the body keeps walking to its destination; fan-out skips closed sockets without crashing the tick loop. → Task 6.

---

## File structure

```
LICENSE                      Apache-2.0
protocol/LICENSE             CC BY 4.0
README.md                    what it is, how to run
pyproject.toml               uv workspace root + ruff/mypy/pytest config
.pre-commit-config.yaml
.gitignore  .editorconfig
docs/STATUS.md               done / in progress / next
docs/adr/000{1..5}-*.md
packages/protocol/           dist "awp-protocol", import "awp"
  pyproject.toml
  src/awp/__init__.py  messages.py  ids.py  errors.py
  scripts/export_schemas.py
  tests/test_messages.py
protocol/SPEC.md  protocol/schemas/*.json
server/                      dist "agentworld-server", import "agentworld"
  pyproject.toml  alembic.ini
  agentworld/
    settings.py  app.py
    world/  city.py  graph.py  sim.py  types.py
    gateway/  agent_ws.py  spectate_ws.py  hub.py  auth.py
    persistence/  store.py  memory.py  pg.py  tables.py
    api/  routes.py
  migrations/  env.py  versions/0001_initial.py
  tests/  test_graph.py test_city.py test_sim.py test_app.py test_gateway.py test_pg_store.py
world/city.json
apps/web/                    Vite React TS app
  src/awp/types.ts (generated)  src/store/world.ts  src/net/spectate.ts
  src/views/MapView2D.tsx  src/views/CityScene3D.tsx  src/App.tsx
  src/store/world.test.ts
examples/raw_ws/bot.py
infra/docker-compose.yml  infra/server.Dockerfile
.github/workflows/ci.yml
```

---

### Task 1: Repository skeleton, tooling and CI lint

**Files:** Create `LICENSE`, `protocol/LICENSE`, `README.md`, `.gitignore`, `.editorconfig`, `pyproject.toml`, `.pre-commit-config.yaml`, `docs/STATUS.md`, `.github/workflows/ci.yml`, `packages/protocol/pyproject.toml`, `packages/protocol/src/awp/__init__.py`, `server/pyproject.toml`, `server/agentworld/__init__.py`, `pnpm-workspace.yaml`, `package.json`.

**Interfaces:**
- Produces: `uv sync` installs both workspace members in one venv; `uv run pytest`, `uv run ruff check .`, `uv run mypy` work from the root; `pnpm -r` runs web scripts.

- [ ] **Step 1:** Root `pyproject.toml`: `[tool.uv.workspace] members = ["packages/protocol", "server"]`; dev group: pytest, pytest-asyncio (`asyncio_mode = "auto"`), ruff (line-length 100, select E,F,I,B,UP,ASYNC), mypy (`strict = true` for `awp` and `agentworld.world`). `.python-version` = `3.12`.
- [ ] **Step 2:** Member pyprojects: `awp-protocol` depends on `pydantic>=2.9`, `python-ulid>=3`; `agentworld-server` depends on `awp-protocol` (workspace source), `fastapi`, `uvicorn[standard]`, `sqlalchemy[asyncio]>=2`, `asyncpg`, `alembic`, `pydantic-settings`, `websockets` (dev: `httpx`).
- [ ] **Step 3:** `.pre-commit-config.yaml` with ruff (check + format) and end-of-file/trailing-whitespace hooks.
- [ ] **Step 4:** CI `ci.yml` job `python`: checkout, `astral-sh/setup-uv`, `uv sync --all-packages`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy packages/protocol/src server/agentworld`, `uv run pytest`. (Web, schema-diff and e2e jobs are added in Tasks 2, 7, 8.)
- [ ] **Step 5:** `docs/STATUS.md` with Done / In progress / Next headings listing this plan's tasks.
- [ ] **Step 6:** Run `uv sync --all-packages && uv run ruff check . && uv run pytest` → ruff clean; pytest "no tests ran" (exit 5 is acceptable only for this step).
- [ ] **Step 7:** Commit on `main`: `chore: monorepo skeleton, licences, tooling and CI`; push `main`; create branch `feat/foundation-week1`.

### Task 2: AWP v0.1 protocol models and JSON Schema export

**Files:** Create `packages/protocol/src/awp/{ids.py,errors.py,messages.py}`, `packages/protocol/scripts/export_schemas.py`, `packages/protocol/tests/test_messages.py`, `protocol/schemas/*.json`; modify `ci.yml`.

**Interfaces:**
- Produces (import from `awp`):
  - `PROTOCOL_VERSION: Final = "0.1"`
  - `ErrorCode(StrEnum)` with the 12 codes above.
  - `new_action_id() -> str` (ULID), `new_agent_id() -> str` (`agt_` + ULID), `new_session_id() -> str`.
  - `Text(BaseModel)`: `source: Literal["agent","world"]`, `text: str`.
  - Models, each with `v: Literal["0.1"] = "0.1"` and `type: Literal[...]`, `model_config = ConfigDict(extra="ignore")`:
    - `Hello(token: str, versions: list[str], resume_after_seq: int | None = None, client: ClientInfo | None = None)`
    - `Welcome(session_id, agent: AgentRef, resumed: bool, replay_from_seq: int | None, server_time: datetime, limits: Limits)`; `Limits(actions_per_min=30, say_per_min=10, say_max_chars=500)`
    - `Act(action_id: str, action: Literal["move","stop","look","inspect","say","emote","interact","wait"], params: dict[str, Any] = {})`
    - `Ack(action_id: str, status: Literal["accepted","rejected","duplicate"], code: ErrorCode | None = None, message: str | None = None)`
    - `Event(seq: int, at: datetime, event: str, data: dict[str, Any])`
    - `Observation(seq: int, self_: SelfView = Field(alias="self"), location: PlaceView | None, nearby_agents: list[NearbyAgent], nearby_objects: list[NearbyObject], places: list[PlaceEta], recent_speech: list[dict[str, Any]], capabilities: Capabilities)` — field shapes as in the spec example (`pos: {x, z}`, `distance_m`, `eta_s`); `time` omitted in week 1.
    - `Ping(nonce: str)`, `Pong(nonce: str)`, `Error(code: ErrorCode, message: str)`, `Bye(reason: Literal["client_exit","replaced","suspended","server_restart"])`
  - `ClientMessage = Annotated[Hello | Act | Pong | Bye, Field(discriminator="type")]`, `parse_client_message(raw: str | bytes) -> ClientMessage` raising `ProtocolError(code: ErrorCode, message: str)` on invalid JSON, unknown type, validation failure, or `len(raw) > 8192`.
  - `dump(msg: BaseModel) -> str` (JSON, `by_alias=True`, `exclude_none=True`).

- [ ] **Step 1: Write failing tests** in `test_messages.py`:
  - `test_spec_examples_round_trip`: the spec's `act` example `{"v":"0.1","type":"act","action_id":"01JFB7Q2K8M3X9Z4C6V1N0P5RT","action":"move","params":{"to":"loc:cafe"}}` parses to `Act` with `params == {"to": "loc:cafe"}`; `dump(Ack(action_id=..., status="accepted"))` equals the spec's ack JSON (compare as dicts).
  - `test_unknown_fields_ignored`: `act` with extra `"foo": 1` parses.
  - `test_unknown_type_rejected`: `{"v":"0.1","type":"teleport"}` → `ProtocolError` with `code == ErrorCode.INVALID_PARAMS`.
  - `test_oversize_rejected`: 8193-byte payload → `INVALID_PARAMS`.
  - `test_invalid_json_rejected`: `"{nope"` → `INVALID_PARAMS`.
  - `test_ids`: `new_agent_id()` matches `^agt_[0-9A-HJKMNP-TV-Z]{26}$`.
  - `test_observation_self_alias`: dumped observation has key `"self"`.
- [ ] **Step 2:** `uv run pytest packages/protocol -v` → FAIL (import errors).
- [ ] **Step 3:** Implement the modules per the Interfaces block.
- [ ] **Step 4:** `uv run pytest packages/protocol -v` → PASS.
- [ ] **Step 5:** `scripts/export_schemas.py`: writes one `protocol/schemas/<type>.json` per message model (`model_json_schema(by_alias=True)`), sorted keys, trailing newline; `--check` exits 1 if files differ. Run it, then add CI step `uv run python packages/protocol/scripts/export_schemas.py --check` (the "schema diff check").
- [ ] **Step 6:** Commit `feat(protocol): AWP v0.1 Pydantic models and JSON Schema export`.

### Task 3: City data, walk graph and A*

**Files:** Create `world/city.json`, `server/agentworld/world/{types.py,city.py,graph.py}`, `server/tests/{test_graph.py,test_city.py}`.

**Interfaces:**
- `city.json` format (version 1):
  ```json
  {"version":1,"size_m":120,
   "nodes":[{"id":"node:plaza_c","x":0,"z":0}],
   "edges":[["node:plaza_c","node:plaza_n"]],
   "places":[{"id":"loc:plaza","name":"Central Plaza","description":"An open square with a fountain and a notice board.","anchor":"node:plaza_c","indoor":false}],
   "buildings":[{"id":"bld:cafe","place":"loc:cafe","x":20,"z":-10,"w":12,"d":10,"h":6}],
   "objects":[{"id":"obj:plaza_board","kind":"notice_board","name":"Plaza notice board","node":"node:plaza_n","verbs":["read","post"]}]}
  ```
  Coordinates in metres, origin at city centre, `x,z ∈ [-60, 60]`. Edges are undirected; length is Euclidean distance.
- `types.py`: frozen dataclasses `Node(id: str, x: float, z: float)`, `Place(id, name, description, anchor: str, indoor: bool)`, `Building(id, place: str | None, x, z, w, d, h)`, `WorldObject(id, kind, name, node: str, verbs: tuple[str, ...])`.
- `city.py`: `City` dataclass (`nodes: dict[str, Node]`, `edges: list[tuple[str,str]]`, `places: dict[str, Place]`, `buildings`, `objects: dict[str, WorldObject]`, `raw: dict[str, Any]`); `load_city(path: Path) -> City` raising `CityError(str)` for: duplicate ids, edge or anchor or object node referencing a missing node, coordinate outside ±60, wrong id prefix.
- `graph.py`: `WalkGraph(city: City)`; `.neighbors(node_id) -> list[tuple[str, float]]`; `.find_path(start: str, goal: str) -> list[str] | None` (A*, Euclidean heuristic, deterministic tie-break by node id); `.path_length(path: list[str]) -> float`; `.nearest_node(x: float, z: float) -> str`.

- [ ] **Step 1: Failing tests.** `test_graph.py` builds a tiny city in code: A(0,0), B(7,0), C(7,7), D(0,7), E(30,30) isolated; edges A–B, B–C, A–D, D–C.
  - `test_shortest_path`: `find_path("node:a","node:c") in (["node:a","node:b","node:c"], ["node:a","node:d","node:c"])` and `path_length == 14.0`; repeated calls return the same path (deterministic).
  - `test_unreachable`: `find_path("node:a","node:e") is None`.
  - `test_same_node`: `find_path("node:a","node:a") == ["node:a"]`.
  - `test_nearest_node`: `nearest_node(6.5, 0.4) == "node:b"`.
  `test_city.py`: `test_repo_city_loads` (loads `world/city.json`, ≥ 30 nodes, places include `loc:plaza`, `loc:cafe`, `loc:library`, `loc:park`, every place anchor reachable from `loc:plaza`'s anchor); `test_rejects_dangling_edge`; `test_rejects_out_of_bounds`; `test_rejects_bad_prefix`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; author `world/city.json` with ~30–40 nodes: a street grid plus plaza (centre), café, library (indoor), park with benches, whiteboard square; 8–12 building boxes; objects `obj:plaza_board`, `obj:square_whiteboard`, `obj:park_bench_1..3`, `obj:library_shelf`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(world): city.json format, loader and A* walk graph`.

### Task 4: World core — tick loop, intents, movement

**Files:** Create `server/agentworld/world/sim.py`, `server/tests/test_sim.py`.

**Interfaces:**
- Consumes: `City`, `WalkGraph` (Task 3).
- Produces:
  - `Intent(agent_id: str, action_id: str, action: str, params: dict[str, Any])` (frozen dataclass)
  - `AckResult(agent_id: str, action_id: str, status: Literal["accepted","rejected","duplicate"], code: str | None = None)`
  - `WorldEvent(seq: int, tick: int, type: str, actor_id: str | None, location_id: str | None, audience: tuple[str, ...], data: dict[str, Any])` — `audience` is agent ids that perceive it; public events also go to spectators (`public: bool` field, default True).
  - `TickResult(tick: int, acks: list[AckResult], events: list[WorldEvent], actions: list[tuple[Intent, AckResult]])`
  - `World(city: City, *, next_seq: int = 1, speed_mps: float = 1.4, tick_s: float = 0.1)`
    - `.spawn(agent_id: str, name: str, at: str = "loc:plaza") -> list[WorldEvent]` (emits `agent_joined`; idempotent if already present → no event)
    - `.submit(intent: Intent) -> None` (queue only; no validation)
    - `.step() -> TickResult` — order: drain queue → dedupe → validate → apply → advance movement → assign `seq` → return.
    - `.agent_state(agent_id) -> AgentState` (`id, name, x, z, node: str | None, place: str | None, activity: Literal["idle","walking"], path: tuple[str,...]`)
    - `.observe(agent_id: str) -> dict[str, Any]` returning the `Observation` field set (self, location, nearby_agents within 20 m, nearby_objects within 20 m, places with `eta_s = ceil(path_length / speed)`).
    - `.public_snapshot() -> dict[str, Any]` (`{"seq": last_seq, "agents": [AgentState as dict...]}`)
    - `.seen_action_ids: set[tuple[str,str]]` loaded at startup from the store (Task 5) so dedupe survives restarts.
- Week-1 actions: `move` (`to` = `loc:`/`obj:`/`node:`/`agt_` id; resolves to a node; places → anchor, objects → node, agents → their nearest node), `stop`, `wait` (accepted, no event). Any other valid AWP action → `rejected INVALID_PARAMS` with message "not available yet".
- Events: `move_started {path: [[x,z]...], node_path: [...], eta_s, to}`, `arrived {at: node_id, place: loc|None}`, `move_failed`, `stopped {x,z}`, `agent_joined {name, x, z}`.

- [ ] **Step 1: Failing tests** (`test_sim.py`, tiny city from Task 3's fixture, moved to `server/tests/conftest.py` as `tiny_city`; places `loc:a` anchored at A, `loc:c` at C):
  - `test_move_a_to_c_timing`: spawn at `loc:a`; submit move to `loc:c`; tick 1 result has ack `accepted` and a `move_started` with `eta_s == 10` (14 m / 1.4); no `arrived` on ticks 1–99; `arrived` with `place == "loc:c"` on tick 100; agent `activity == "idle"` afterwards at (7, 7).
  - `test_duplicate_action_id`: same `action_id` submitted twice (same tick and on a later tick) → first `accepted`, second `duplicate`, exactly one `move_started`.
  - `test_unknown_target`: `to="loc:nowhere"` → `rejected`, `code == "UNKNOWN_TARGET"`, no event.
  - `test_unreachable`: `to="node:e"` → `rejected UNREACHABLE`.
  - `test_move_to_current_place`: → `accepted` and `arrived` in the same tick.
  - `test_new_move_replaces_current`: second move mid-walk → new `move_started` from current position (nearest node), first never emits `arrived`.
  - `test_stop`: → `stopped` event, activity idle.
  - `test_seq_monotonic`: seqs across ticks are strictly increasing starting at `next_seq`.
  - `test_observe_nearby`: two agents 6 m apart see each other with `distance_m == 6.0`; one 25 m away is not listed.
  - `test_world_core_is_pure`: importing `agentworld.world.sim` does not import `fastapi`, `sqlalchemy` or `asyncio` (check `sys.modules` in a subprocess).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Movement: per tick advance `speed_mps * tick_s` along the polyline; arrival when remaining ≤ 1e-9 (accumulate distance as float, compare with tolerance).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(world): tick loop with intent queue, dedupe and movement`.

### Task 5: Server app, settings, database schema and persistence

**Files:** Create `server/agentworld/{settings.py,app.py}`, `server/agentworld/api/routes.py`, `server/agentworld/persistence/{tables.py,store.py,memory.py,pg.py}`, `server/alembic.ini`, `server/migrations/env.py`, `server/migrations/versions/0001_initial.py`, `server/tests/{test_app.py,test_pg_store.py}`, `infra/docker-compose.yml`, `infra/server.Dockerfile`.

**Interfaces:**
- `Settings(BaseSettings, env_prefix="AW_")`: `env: Literal["dev","prod"] = "dev"`, `database_url: str | None = None` (None → in-memory store), `city_path: Path = Path("world/city.json")`, `tick_hz: int = 10`, `web_dist: Path | None = None`.
- `Store` Protocol: `async def load_max_seq() -> int`, `async def load_seen_actions() -> set[tuple[str,str]]`, `async def ensure_dev_agent(name: str) -> str` (returns agent id, creating owner `own_dev` + agent if missing), `async def persist_tick(result: TickResult) -> None` (events + actions in one transaction), `async def close() -> None`. `MemoryStore` and `PgStore(url)` implement it.
- Migration `0001_initial` creates `owners(id, display_name, created_at)`, `agents(id, owner_id → owners, name UNIQUE, bio, status DEFAULT 'active', created_at)`, `agent_keys(id, agent_id → agents, key_hash, created_at, revoked_at)`, and `events` / `actions` exactly as in the spec DDL (events: `seq BIGSERIAL PK, at, type, actor_id, location_id, audience TEXT[] DEFAULT '{}', data JSONB, moderation_state DEFAULT 'visible'`, GIN index on `audience`, index `(actor_id, seq)`; actions PK `(agent_id, action_id)` with `action, params, received_at, ack_status, error_code, result_seq`). Events insert uses the world-assigned `seq` explicitly; after insert, `setval` keeps the sequence ahead.
- `create_app(settings: Settings | None = None) -> FastAPI` — lifespan: load city, build store, `World(next_seq=max_seq+1)`, load seen actions, start the tick task (Task 6 hub); `GET /health → {"status":"ok","tick":<int>}`; `GET /v1/world/map → city.raw`; serves `web_dist` as static files at `/` when set.

- [ ] **Step 1: Failing tests:** `test_app.py` — `test_health` (TestClient, in-memory store → 200, `status == "ok"`), `test_world_map` (contains `nodes`, `places`). `test_pg_store.py` (marked `@pytest.mark.pg`, skipped unless `AW_TEST_DATABASE_URL` is set; CI sets it): `test_migration_and_persist` — runs `alembic upgrade head`, persists a synthetic `TickResult` with 2 events and 1 action, asserts `load_max_seq()` equals the last seq and `load_seen_actions()` contains the action; persisting the same action twice does not raise (`ON CONFLICT DO NOTHING`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Compose: `postgres:17` (db `agentworld`, healthcheck) and `server` (built from `infra/server.Dockerfile`, multi-stage uv build, runs `alembic upgrade head && uvicorn agentworld.app:create_app --factory --host 0.0.0.0 --port 8000 --workers 1`), env `AW_DATABASE_URL`, port 8000.
- [ ] **Step 4:** `uv run pytest server -v` → PASS; `docker compose -f infra/docker-compose.yml up -d postgres` then `AW_TEST_DATABASE_URL=postgresql+asyncpg://agentworld:agentworld@localhost:5432/agentworld uv run pytest -m pg -v` → PASS. CI `python` job gains a `postgres:17` service and sets `AW_TEST_DATABASE_URL`.
- [ ] **Step 5:** Commit `feat(server): FastAPI app, settings, schema migration and event store`.

### Task 6: WebSocket gateway (agent + spectator) wired to the tick loop

**Files:** Create `server/agentworld/gateway/{hub.py,auth.py,agent_ws.py,spectate_ws.py}`, `server/tests/test_gateway.py`; modify `app.py`.

**Interfaces:**
- `auth.resolve_dev_token(token: str, settings: Settings, store: Store) -> str | None` → agent id, only when `settings.env == "dev"` and token matches `^dev:[A-Za-z0-9_-]{2,24}$`.
- `Hub(world: World, store: Store, tick_s: float)`:
  - `async def run() -> None` — every `tick_s`: `world.step()` → `await store.persist_tick(result)` → deliver acks to their sessions → deliver each event to sessions whose agent is in `audience` → deliver public events to spectators. A failing send drops that connection only.
  - `attach_agent(agent_id: str, conn: Connection) -> Connection | None` (returns the replaced connection, which the caller sends `bye replaced` and closes); `detach_agent(agent_id, conn)`; `attach_spectator(conn)`; `detach_spectator(conn)`.
  - `Connection` Protocol: `async def send_text(s: str) -> None`, `async def close(code: int) -> None`.
- `/v1/awp` flow: accept → first message must be `hello` within 10 s, else `error AUTH_INVALID` + close 4401. `"0.1" not in versions` → `error VERSION_UNSUPPORTED` + close 4406. Bad token → `error AUTH_INVALID` + close 4401. Then `world.spawn`, send `welcome` (`resumed=false` in week 1), send `observation`, enter loop: `act` → `world.submit(Intent(...))`; ack arrives via hub; `pong` updates heartbeat; `bye` → close. Invalid message after hello → `error INVALID_PARAMS`, socket stays open. After each `arrived` for this agent the hub also sends a fresh `observation`.
- `/v1/spectate` flow: accept → send `{"v":"0.1","type":"snapshot", **world.public_snapshot()}` → stream public `event` messages.
- Agent events go out as `Event` (`seq, at, event=type, data`).

- [ ] **Step 1: Failing tests** (`test_gateway.py`, `create_app` with in-memory store, `tiny_city` path, and a test-only fast tick of 0.01 s via settings `tick_hz=100`; use `TestClient.websocket_connect`):
  - `test_hello_welcome_observation`: `hello dev:wren` → `welcome` with `agent.name == "wren"`, then `observation` with `self.name == "wren"`.
  - `test_act_move_ack_and_arrive`: `act move to loc:c` → `ack accepted`, `event move_started`, later `event arrived` (timeout 5 s).
  - `test_duplicate_over_ws`: same `action_id` twice → `accepted` then `duplicate`.
  - `test_bad_version`: `versions ["9.9"]` → `error VERSION_UNSUPPORTED`, socket closed.
  - `test_bad_token`: `token "nope"` → `error AUTH_INVALID`.
  - `test_invalid_after_hello`: send `"{nope"` → `error INVALID_PARAMS`; a following valid `act` is still acked.
  - `test_second_hello_replaces`: two sockets with `dev:wren`; first receives `bye` with `reason == "replaced"`.
  - `test_spectator_sees_walk`: spectator receives `snapshot` then the agent's `move_started` and `arrived`.
  - `test_disconnect_mid_walk`: agent sends move, closes socket; spectator still receives `arrived`; tick loop keeps running (`/health` tick increases).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; start `hub.run()` in the app lifespan and cancel on shutdown (send `bye server_restart` to open agent sockets).
- [ ] **Step 4:** `uv run pytest server -v` → PASS; `uv run mypy packages/protocol/src server/agentworld` clean.
- [ ] **Step 5:** Commit `feat(gateway): AWP WebSocket gateway, dev tokens and spectator stream`.

### Task 7: Web app — 2D map and greybox 3D scene

**Files:** Create `apps/web/` (Vite React TS), `apps/web/scripts/gen-types.mjs`, `apps/web/src/awp/types.ts` (generated), `apps/web/src/store/world.ts`, `apps/web/src/store/world.test.ts`, `apps/web/src/net/spectate.ts`, `apps/web/src/views/{MapView2D.tsx,CityScene3D.tsx}`, `apps/web/src/App.tsx`; modify `ci.yml`.

**Interfaces:**
- `gen-types.mjs`: `json-schema-to-typescript` over `protocol/schemas/*.json` → `src/awp/types.ts`; CI fails if regenerated output differs.
- `useWorld` (Zustand): state `{ map: CityMap | null, seq: number, agents: Record<string, AgentView> }`; actions `setMap(map)`, `applySnapshot(s)`, `applyEvent(e)`; `AgentView = { id, name, x, z, path: [number, number][], startedAt: number, etaS: number, activity: "idle" | "walking" }`.
- `positionAt(agent: AgentView, nowMs: number): {x: number, z: number}` — linear interpolation along `path` by elapsed fraction of `etaS`.
- `connectSpectator(url: string, store): () => void` — reconnects with backoff 1 s → 10 s, resets on `snapshot`.
- Dev server proxies `/v1` and `/health` to `http://localhost:8000` (WebSocket proxy enabled).

- [ ] **Step 1: Failing tests** (`world.test.ts`, vitest): `applySnapshot` then `applyEvent(move_started)` sets `activity "walking"` with path; `positionAt` at half of `etaS` along a 2-point path returns the midpoint; `applyEvent(arrived)` sets idle at the final point; events with `seq <= state.seq` are ignored.
- [ ] **Step 2:** `pnpm --filter web test` → FAIL.
- [ ] **Step 3:** Implement. `MapView2D`: SVG of edges, place labels, agent dots + names animated with `requestAnimationFrame`. `CityScene3D`: R3F canvas with ground plane (120 × 120), building boxes from `buildings`, capsule avatars at `positionAt`, drei `Text` billboard name labels, `OrbitControls`. Toggle 2D/3D in `App`.
- [ ] **Step 4:** `pnpm --filter web test`, `pnpm --filter web lint`, `pnpm --filter web typecheck`, `pnpm --filter web build` → all pass. CI job `web`: `corepack enable`, `pnpm install --frozen-lockfile`, gen-types check, lint, typecheck, test, build.
- [ ] **Step 5:** Commit `feat(web): 2D map and greybox 3D city from the spectator stream`.

### Task 8: Raw-WebSocket test bot and end-to-end smoke test

**Files:** Create `examples/raw_ws/bot.py`, `examples/raw_ws/README.md`, `scripts/e2e_smoke.sh`; modify `ci.yml`.

**Interfaces:**
- `bot.py`: `python examples/raw_ws/bot.py --url ws://localhost:8000/v1/awp --name raw-bot --route loc:cafe,loc:library,loc:plaza --timeout 90` — uses only `websockets` + `json` (no SDK); sends `hello`, answers `ping` with `pong`, sends `move` acts with fresh ULIDs, waits for `arrived` with matching place for each stop; exits 0 after the full route, 1 on rejection/timeout, printing each message received.

- [ ] **Step 1:** `scripts/e2e_smoke.sh`: `docker compose -f infra/docker-compose.yml up -d --build --wait`, poll `/health` until 200 (60 s max), run the bot with the 3-stop route, always `docker compose down -v`; exit with the bot's code.
- [ ] **Step 2:** Run it locally → expected final line `route complete: 3/3 arrived`, exit 0.
- [ ] **Step 3:** CI job `e2e` (needs `python`, `web`): runs `scripts/e2e_smoke.sh`.
- [ ] **Step 4:** Commit `test(e2e): raw WebSocket bot walks a 3-stop route against Compose`.

### Task 9: Spec, ADRs, status and protocol tag

**Files:** Create `protocol/SPEC.md`, `docs/adr/0001-single-process-monolith.md`, `0002-walk-graph-not-navmesh.md`, `0003-websocket-only-live-actions.md`, `0004-event-log-with-snapshots.md`, `0005-licences.md`; modify `README.md`, `docs/STATUS.md`.

- [ ] **Step 1:** `SPEC.md`: envelope, message table, handshake (incl. week-1 dev token note), actions available in week 1, events, error codes, limits, versioning rule (ignore unknown fields/events) — each with the JSON examples from the schemas.
- [ ] **Step 2:** ADRs, one page each: context, decision, consequences (from the Phase 1 plan's rationale).
- [ ] **Step 3:** README "Run it locally": `uv sync --all-packages`, `docker compose -f infra/docker-compose.yml up -d`, `pnpm install && pnpm --filter web dev`, run the bot. STATUS updated.
- [ ] **Step 4:** Full check: `uv run ruff check . && uv run mypy packages/protocol/src server/agentworld && uv run pytest && pnpm -r test && scripts/e2e_smoke.sh` → all green.
- [ ] **Step 5:** Commit `docs: AWP v0.1 spec, ADR-001..005, status`; push branch; open PR to `main`. Tag `protocol-v0.1` on `main` after merge.

## Deferred out of this plan (needs the owner)

- Staging VM (Oracle Always Free), Caddy + TLS, deploy workflow, Cloudflare Pages project — needs the owner's cloud accounts. The week-1 exit check runs against local Compose and CI instead of staging until then.
- Open decisions D1–D10 are taken at their defaults here; D5 (name) stays open.
