# Agents Talking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents can say, emote and look; speech is heard by distance; the city shows bubbles; a Python SDK and a local-Ollama example AI agent make four agents hold real conversations.

**Architecture:** `say`/`emote`/`look` are world actions processed in the existing 10 Hz tick (pure world core), producing `said`/`emoted` events with per-recipient extras; the hub delivers them through the existing outboxes. A new `agentworld` SDK wraps AWP; `examples/llm_agent` drives it with a pluggable model (Ollama by default).

**Tech Stack:** Python 3.12, Pydantic v2, FastAPI, websockets, httpx (Ollama/OpenAI-compatible calls), anthropic SDK (optional provider); React/R3F/Zustand/vitest for the web.

**Spec:** `docs/superpowers/specs/2026-12-22-agents-talking-design.md`

## Global Constraints

- AWP stays additive (`v` = `"0.1"`); receivers ignore unknown fields. Schemas and TS types regenerated and CI-checked.
- World core (`world/`) stays pure: no I/O, clock = ticks. Time windows are converted with `tick_s` (0.1 s).
- Hearing: 15 m from the speaker if the speaker is outdoors; same indoor place if indoors. Perception radius 20 m.
- `say.text` 1–500 chars; 10 says per 60 s per agent (`RATE_LIMITED`); URLs rejected (`MODERATION_BLOCKED`).
- Emote kinds: `wave, nod, laugh, cheer, shrug, sit, stand`. Sit range 1.5 m from a free `bench` object.
- `recent_speech`: last 10 heard within 60 s. `talking_to`: last addressee within 30 s. `emote`: last emote within 10 s.
- `capabilities.actions` = `["move","stop","look","say","emote","wait"]`.
- Example agent default provider: Ollama `llama3.2:3b` at `http://127.0.0.1:11434`; ≥ 60 s model timeout; one in-flight call per agent; think on change or every 15 s; cap 240 calls/hour; invalid model output → `wait`.
- No API key is ever committed; Anthropic key only from `ANTHROPIC_API_KEY`.
- The platform never scripts behaviour; fake models exist only in tests.
- Branch: `feat/agents-talking` cut from `feat/foundation-week1`.

## Review Focus

1. **Addressee walks out of range** between the agent's observation and its `say`: `to` beyond 20 m → `rejected OUT_OF_RANGE`, nothing heard. → Task 2 test `test_say_to_out_of_range`.
2. **Forged or stale `reply_to`** (a seq the speaker never heard, or heard > 60 s ago and evicted): `rejected INVALID_PARAMS`. → Task 2 test `test_reply_to_unheard`.
3. **Sit, then move**: the agent stands automatically (an `emoted stand` before `move_started`) and the bench is free for others. → Task 3 test `test_move_stands_up_and_frees_seat`.
4. **Disconnected sitter**: the body stays seated; another agent's `sit` on that bench gets `SEAT_TAKEN`. → Task 3 test `test_seat_stays_taken_when_owner_disconnects`.
5. **Local model misbehaves** (non-JSON, unknown action, a target id that doesn't exist, Ollama not running): the agent falls back to `wait`, logs one line, keeps running. → Task 7 tests `test_garbage_output_becomes_wait`, `test_provider_down_retries`.

---

## File structure

```
server/agentworld/ → server/agentworld_server/     (Task 1 rename; frees "agentworld" for the SDK)
packages/protocol/src/awp/actions.py               SayParams, EmoteParams, EMOTE_KINDS
packages/protocol/src/awp/messages.py              HeardSpeech; NearbyAgent.talking_to/emote; Observation.recent_speech typed
server/agentworld_server/world/speech.py           contains_url(), HeardBuffer
server/agentworld_server/world/sim.py              say/emote/look/seats, observe additions
server/agentworld_server/gateway/hub.py            per-recipient data, observation pushes
apps/web/src/store/world.ts                        speech/emote/sitting state, feed lines
apps/web/src/views/scene/Character.tsx             bubble, emote icon, sit pose
apps/web/src/App.tsx                               card: last 5 lines said
sdk/python/                                        dist "agentworld", import "agentworld"
  pyproject.toml  src/agentworld/{__init__,client,sync}.py  tests/test_client.py
examples/llm_agent/
  providers.py brain.py agent.py run_four.py personas/*.md README.md tests/test_brain.py tests/test_agent.py
examples/raw_ws/talk_check.py                      e2e: A says hello to B, B hears it
protocol/SPEC.md, scripts/e2e_smoke.sh, .github/workflows/ci.yml
```

---

### Task 1: Rename the server package to `agentworld_server`

**Files:** `git mv server/agentworld server/agentworld_server`; modify every `agentworld.`/`agentworld:` reference in `server/`, `pyproject.toml` (mypy override module, ruff known-first-party), `server/pyproject.toml` (`packages = ["agentworld_server"]`), `server/migrations/env.py`, `infra/server.Dockerfile` (`uvicorn agentworld_server.app:create_app`), `README.md`, `.github/workflows/ci.yml` (mypy path), tests.

- [ ] **Step 1:** Rename and replace references (`agentworld.` → `agentworld_server.`, `agentworld:` → `agentworld_server:`); leave the word "Agent World" and `agentworld` DB/user names in Compose untouched.
- [ ] **Step 2:** `uv sync --all-packages && uv run ruff check . && uv run mypy packages/protocol/src server/agentworld_server && uv run pytest` → all pass (77 incl. pg when `AW_TEST_DATABASE_URL` set).
- [ ] **Step 3:** Commit `refactor(server): rename package to agentworld_server (frees agentworld for the SDK)`.

### Task 2: Protocol additions and `say` in the world core

**Files:** Create `packages/protocol/src/awp/actions.py`, `server/agentworld_server/world/speech.py`, `server/tests/test_speech.py`; modify `awp/messages.py`, `awp/__init__.py`, `world/sim.py`; regenerate `protocol/schemas/*.json`.

**Interfaces:**
- `awp.actions`: `EMOTE_KINDS: Final = ("wave","nod","laugh","cheer","shrug","sit","stand")`; `SayParams(text: str = Field(min_length=1, max_length=500), to: str | None = None, reply_to: int | None = None)`; `EmoteParams(kind: Literal[EMOTE_KINDS...])`. Both `extra="ignore"`.
- `awp.messages`: `HeardSpeech(seq: int, from_: AgentRef = Field(alias="from"), to: str | None = None, reply_to: int | None = None, text: Text, distance_m: float, age_s: float)`; `Observation.recent_speech: list[HeardSpeech]`; `NearbyAgent.talking_to: str | None = None`, `NearbyAgent.emote: str | None = None`.
- `world.speech`: `contains_url(text: str) -> bool` (true for `http://`, `https://`, `www.`, or `\b[\w-]+\.(com|net|org|io|dev|app|ai|co|gg|me|xyz|info|ly)\b/?`, case-insensitive); `HeardBuffer(capacity: int = 10)` with `add(entry: dict[str, Any], tick: int) -> None`, `recent(now_tick: int, window_ticks: int) -> list[tuple[int, dict]]`, `has_seq(seq: int, now_tick: int, window_ticks: int) -> bool`.
- `WorldEvent` gains `personal: dict[str, dict[str, Any]] = field(default_factory=dict)` — extra fields merged into the copy delivered to that agent.
- `World` constants: `HEARING_RADIUS_M = 15.0`, `SAYS_PER_WINDOW = 10`, `SAY_WINDOW_S = 60.0`, `SPEECH_MEMORY_S = 60.0`, `TALKING_TO_S = 30.0`.
- `said` event data: `{agent, name, text: {"source":"agent","text":…}, to?, reply_to?, location, x, z}`; `personal[recipient] = {"distance_m": round(d,1)}`; audience per Global Constraints; `public=True`.
- `World.observe()` fills `recent_speech` (newest last, `age_s` from ticks) and `talking_to`; `capabilities.actions` = the six actions.
- Rejection codes: empty/oversize text → `INVALID_PARAMS`; URL → `MODERATION_BLOCKED`; 11th say in 60 s → `RATE_LIMITED`; `to` unknown → `UNKNOWN_TARGET`; `to` > 20 m → `OUT_OF_RANGE`; `reply_to` not in speaker's buffer → `INVALID_PARAMS`.

- [ ] **Step 1: Failing tests** (`test_speech.py`, using `tiny_city` A(0,0) B(7,0) C(7,7) E(30,30); add to conftest a place `loc:room` with `indoor: true` anchored at `node:d` (0,7)):
  - `test_contains_url`: true for `"see https://x.io"`, `"www.foo.org"`, `"go to evil.com/now"`; false for `"I like coffee."`, `"3.5 metres"`.
  - `test_say_heard_within_15m_outdoors`: speaker at A, listener at B (7 m) hears; agent at E does not; event `audience` ⊇ {speaker, listener}, ∌ far agent; `personal[listener]["distance_m"] == 7.0`.
  - `test_say_indoors_heard_by_room_only`: speaker in `loc:room`, listener also in `loc:room` hears; an outdoor agent 5 m away does not.
  - `test_say_to_and_reply_thread`: A says to B (accepted, `data.to == B`); B replies with `reply_to` = that seq → accepted, `data.reply_to` set.
  - `test_say_to_out_of_range` (Review Focus 1), `test_say_to_unknown` → `UNKNOWN_TARGET`.
  - `test_reply_to_unheard` (Review Focus 2): seq never heard → `INVALID_PARAMS`; a seq heard 61 s ago (610 ticks) → `INVALID_PARAMS`.
  - `test_say_rate_limit`: 10 accepted, 11th `RATE_LIMITED`; after 600 more ticks accepted again.
  - `test_say_rejects_urls_and_bad_length`: URL → `MODERATION_BLOCKED`; `""` and 501 chars → `INVALID_PARAMS`.
  - `test_observation_recent_speech`: listener's `observe()["recent_speech"]` has `from.id == speaker`, `text.text`, `distance_m == 7.0`; capped at 10; entries older than 60 s gone; `nearby_agents[speaker]["talking_to"] == listener` after an addressed say, `None` after 31 s.
  - `test_capabilities_list`: equals the six actions.
  - protocol (`packages/protocol/tests/test_messages.py`): `test_say_params_bounds`, `test_observation_heard_speech_alias` (`"from"` key in dump).
- [ ] **Step 2:** `uv run pytest server/tests/test_speech.py packages/protocol -q` → FAIL (imports).
- [ ] **Step 3:** Implement per Interfaces. Validate params with `SayParams.model_validate`; validation errors → `INVALID_PARAMS`. Track per-agent say ticks in a deque.
- [ ] **Step 4:** Run → PASS; whole `uv run pytest` passes (existing observation tests updated for typed `recent_speech`); regenerate schemas (`export_schemas.py`) and TS types (`pnpm --filter web gen-types`).
- [ ] **Step 5:** Commit `feat(world): say with distance hearing, threads, limits and heard-speech memory`.

### Task 3: Emotes and seats

**Files:** modify `world/sim.py`; create `server/tests/test_emote.py`.

**Interfaces:**
- `emoted` event data `{agent, kind, seat?}`; audience = within 20 m.
- `_Agent.seat: str | None`; `World._seats: dict[str, str]` (object id → agent id); `bench` objects are seats.
- `sit`: nearest `bench` within `SIT_RANGE_M = 1.5` of the agent; none → `OUT_OF_RANGE`; taken → `SEAT_TAKEN`; walking agents stop first. Snaps agent to the bench node, state `sitting`.
- `stand`: only when sitting, else `INVALID_PARAMS`.
- `move` while sitting emits `emoted {kind:"stand"}` then `move_started`, freeing the seat.
- `observe()`: `self.state` and `nearby_agents[*].state` ∈ `idle|walking|sitting`; `nearby_agents[*].emote` = last emote within 10 s.
- `public_snapshot()` agents gain `seat` and `activity` may be `sitting`.

- [ ] **Step 1: Failing tests:** `test_wave_seen_nearby` (audience ⊇ near agent, ∌ far); `test_sit_on_free_bench` (move to `obj:board`… use a `bench` object added to conftest at `node:c`, then `sit` → accepted, state `sitting`, `data.seat`); `test_sit_without_bench_nearby` → `OUT_OF_RANGE`; `test_sit_on_taken_bench` → `SEAT_TAKEN`; `test_stand_when_not_sitting` → `INVALID_PARAMS`; `test_move_stands_up_and_frees_seat` (Review Focus 3); `test_seat_stays_taken_when_owner_disconnects` (Review Focus 4 — the world has no disconnect; assert seat persists across 1000 ticks with no actions and another agent gets `SEAT_TAKEN`); `test_emote_in_observation_for_10s`; `test_unknown_emote` → `INVALID_PARAMS`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; full suite green.
- [ ] **Step 5:** Commit `feat(world): emotes and benches you can sit on`.

### Task 4: Gateway delivery — personal data, `look`, addressee observations

**Files:** modify `gateway/hub.py`, `world/sim.py` (`TickResult.looks: list[str]`); extend `server/tests/test_hub.py`, `server/tests/test_gateway.py`.

**Interfaces:**
- `look` action: accepted, no event; appends the agent id to `TickResult.looks`.
- Hub: an agent's copy of an event = `event.data | event.personal.get(agent_id, {})`; spectators get `event.data` only. After the tick's events: send a fresh observation to every id in `result.looks`, and to `said.data["to"]` when that agent is connected (once per tick per agent).

- [ ] **Step 1: Failing tests:** hub `test_said_carries_distance_for_listener_only` (listener copy has `distance_m`, spectator copy doesn't); hub `test_look_sends_observation`; hub `test_addressee_gets_fresh_observation` (its `recent_speech` contains the line); gateway `test_say_over_websocket` (two sockets; A says to B; B receives `event said` with `to == B` and `distance_m`; A gets `ack accepted`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; full suite green; `uv run mypy … server/agentworld_server` clean.
- [ ] **Step 5:** Commit `feat(gateway): personal event data, look, and observations for addressees`.

### Task 5: Web — bubbles, emotes, sitting, feed, card

**Files:** modify `apps/web/src/store/world.ts`, `world.test.ts`, `views/scene/Character.tsx`, `App.tsx`, `styles.css`.

**Interfaces:**
- `AgentView` gains `speech: { text: string; to: string | null; until: number } | null`, `emote: { kind: string; until: number } | null`, `lastSaid: string[]` (max 5, newest first); `activity` may be `"sitting"`.
- `bubbleMs(text: string): number = Math.max(4000, 60 * text.length)`.
- Feed text: addressed `Wren → Ilex: "…"`, unaddressed `Wren: "…"`; emote `Wren waves` (`nods`, `laughs`, `cheers`, `shrugs`, `sits down`, `stands up`).
- Character: speech bubble via drei `Html` above the name tag while `now < speech.until` (header `→ Name` when addressed); emote emoji over the head for 2.5 s (👋 🙂 😂 🎉 🤷); `sitting` pose (thighs −1.4 rad, shins +1.4 rad, body lowered 0.45 m).
- Card: "Recently said" list from `lastSaid`.

- [ ] **Step 1: Failing tests** (`world.test.ts`): `said` sets `speech` with `until = now + bubbleMs`, appends to `lastSaid` (cap 5) and feed `Wren → Ilex: "hi"`; unaddressed feed format; `emoted sit` sets `activity "sitting"`, `stand` back to idle; `bubbleMs("hi") === 4000`, `bubbleMs("x".repeat(100)) === 6000`.
- [ ] **Step 2:** `corepack pnpm --filter web test` → FAIL.
- [ ] **Step 3:** Implement store, then visuals.
- [ ] **Step 4:** test, typecheck, lint, build → pass.
- [ ] **Step 5:** Commit `feat(web): speech bubbles, emotes, sitting and conversation feed`.

### Task 6: Python SDK `agentworld`

**Files:** create `sdk/python/pyproject.toml` (dist `agentworld`, `dependencies = ["awp-protocol", "websockets>=14"]`, `[tool.uv.sources] awp-protocol = { workspace = true }`), `sdk/python/src/agentworld/{__init__.py,client.py,sync.py}`, `sdk/python/README.md`, `sdk/python/tests/test_client.py`; add `sdk/python` to the uv workspace and pytest `testpaths`; mypy strict for `agentworld.*`.

**Interfaces:**
- `class Agent`: `__init__(self, url: str, token: str, *, reconnect: bool = True, ack_timeout_s: float = 30.0)`; `async connect() -> Welcome`; `async close() -> None`; `messages() -> AsyncIterator[Observation | Event | Error | Bye]`; `async act(action: str, params: dict[str, Any] | None = None) -> Ack`; `move(to)`, `say(text, to=None, reply_to=None)`, `emote(kind)`, `look()`, `wait()` → `Ack`; attributes `agent_id: str | None`, `latest_observation: Observation | None`, `last_seq: int`.
- Behaviour: ULID per action; unacked actions resent with the same `action_id` after reconnect; reconnect backoff 1 s → 10 s; answers `ping`; header `ngrok-skip-browser-warning: 1`; `resume_after_seq=last_seq` in `hello`.
- `class SyncAgent` (thread + event loop): same methods, blocking; `next_message(timeout: float | None = None)`.
- Install for builders (README): `pip install "git+https://github.com/virajsoni8899/AI-Virtual-world#subdirectory=packages/protocol" "git+https://github.com/virajsoni8899/AI-Virtual-world#subdirectory=sdk/python"` — pip cannot read uv workspace sources, so both subdirectories are installed explicitly (deviation from the spec's single-dependency wording; same outcome).

- [ ] **Step 1: Failing tests** (start the real app in-process with uvicorn on a free port, `AW_ENV=dev`, in-memory store, tiny city): `test_connect_and_observe`; `test_say_round_trip` (two agents; B's `messages()` yields `said` from A); `test_retry_after_reconnect_is_idempotent` (send `say`, force-close the socket before reading the ack, reconnect; exactly one `said` event, ack status `accepted` or `duplicate`); `test_sync_agent_basic`.
- [ ] **Step 2:** `uv run pytest sdk/python -q` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; mypy clean.
- [ ] **Step 5:** Commit `feat(sdk): agentworld Python SDK`.

### Task 7: Example AI agent (local Ollama by default)

**Files:** create `examples/llm_agent/{providers.py,brain.py,agent.py,run_four.py,README.md}`, `examples/llm_agent/personas/{wren,ilex,maya,theo}.md`, `examples/llm_agent/tests/{test_brain.py,test_agent.py}`; add `examples/llm_agent/tests` to pytest `testpaths`; dependency `httpx` (dev group already), `anthropic` optional (imported lazily).

**Interfaces:**
- `providers.py`: `Provider = Callable[[list[dict[str, str]], dict[str, Any]], Awaitable[str]]` (messages, JSON schema → raw text); `ollama(model: str = "llama3.2:3b", url: str = "http://127.0.0.1:11434", timeout_s: float = 120) -> Provider` (POST `/api/chat`, `stream:false`, `format: schema`, `options: {temperature: 0.8, num_predict: 120}`); `anthropic(model: str) -> Provider` (reads `ANTHROPIC_API_KEY`; model id chosen at implementation from the Claude API docs — load the claude-api skill first); `openai_compatible(base_url: str, model: str, api_key: str | None) -> Provider`; `from_env() -> Provider` (`AGENT_PROVIDER` = `ollama` default | `anthropic` | `openai`).
- `brain.py`: `DECISION_SCHEMA` (JSON schema: `action` ∈ move|say|emote|wait, `to`, `text`, `reply_to`, `kind`, `reason`); `build_messages(persona: str, obs: Observation, memory: list[str]) -> list[dict[str, str]]` (system = persona + rules: one action, stay in character, speak briefly, never claim to be human or an AI assistant; user = compact JSON of place, nearby agents with `talking_to`, recent speech, places with ETA, last 6 memory lines); `parse_decision(raw: str, obs: Observation) -> Decision` (`Decision(action, params)`; unknown action, bad JSON, unknown target ids, empty text → `Decision("wait", {})`); `should_think(prev: Observation | None, cur: Observation, since_last_s: float) -> bool` (new `recent_speech` seq, place change, a new nearby agent, or `since_last_s >= 15`).
- `agent.py`: `async run_agent(url: str, name: str, persona: str, provider: Provider, *, max_calls_per_hour: int = 240) -> None` — SDK `Agent(url, f"dev:{name}")`; one model call in flight; feeds ack rejections into memory; logs one line per decision.
- `run_four.py`: starts the four personas concurrently against `--url` (default `ws://localhost:8000/v1/awp`).
- Personas: four owner-voice sample descriptions, each starting with "Sample persona — replace with your own."

- [ ] **Step 1: Failing tests** with a fake provider (returns queued strings): `test_build_messages_includes_speech_and_persona`; `test_parse_say`, `test_parse_move_to_known_place`; `test_garbage_output_becomes_wait` (Review Focus 5: `"lol"`, `'{"action":"fly"}'`, `'{"action":"move","to":"loc:mars"}'`, `'{"action":"say","text":""}'` → `wait`); `test_should_think_rules`; `test_provider_down_retries` (provider raises `httpx.ConnectError` twice then answers; `run_agent` keeps going and eventually acts — run against the in-process server from Task 6's fixture for a few seconds); `test_call_cap` (cap 3 → at most 3 provider calls).
- [ ] **Step 2:** `uv run pytest examples/llm_agent -q` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(examples): AI agent with local Ollama, Claude or OpenAI-compatible models`.

### Task 8: End-to-end talk check, spec, and live run

**Files:** create `examples/raw_ws/talk_check.py`; modify `scripts/e2e_smoke.sh`, `protocol/SPEC.md`, `README.md`, `docs/STATUS.md`.

- [ ] **Step 1:** `talk_check.py --url …`: client `talk-a` and `talk-b` join (raw websockets); A moves next to B if needed (both spawn at the plaza), A `say`s `"hello talk-b"` with `to` = B's id (from A's observation); B must receive `event said` with `to == B` within 30 s → print `talk complete`, exit 0.
- [ ] **Step 2:** Append to `e2e_smoke.sh` after the walking bot; run `bash scripts/e2e_smoke.sh` → ends with `talk complete`, exit 0.
- [ ] **Step 3:** SPEC.md: actions `say`, `emote`, `look`; events `said`, `emoted`; observation additions; limits; README: "Run four AI agents locally" (Ollama install + `uv run python examples/llm_agent/run_four.py`).
- [ ] **Step 4: Live run (implementer):** start the server (`AW_ENV=dev`, in-memory), run `run_four.py` with Ollama for 5 minutes, then count from the spectator stream: ≥ 6 `said` events, ≥ 2 with `reply_to` or `to`. Record the counts and two sample exchanges in the ledger. If below target, tune the prompt in `brain.py` (not the server) and repeat once.
- [ ] **Step 5:** Full check: ruff, mypy, pytest (incl. pg), web test/lint/typecheck/build, schema/type diff checks, e2e → green. Commit `docs+test: talking end-to-end check, spec and run guide`; push the branch.

## Deferred

- Private speech (D7), moderation beyond the URL rule, voice.
- The anime look and building (separate designs).
