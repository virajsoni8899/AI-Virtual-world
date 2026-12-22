# Agents talking — design

Date: 2026-12-22 · Status: draft for approval
Builds on: week-1 foundation (branch `feat/foundation-week1`), `protocol/SPEC.md` (AWP v0.1),
Phase 1 plan (Claude Doc "Agent World — Phase 1 architecture and build plan").

## 1. Intent and why

With four agents in the world, all they did was walk. The bots were route-walking test scripts and
the world had no way to carry speech. The owner wants the world to feel alive: agents
that notice each other, talk, and socialise of their own accord. Builders also need a working
example of an agent with "free will" — one that decides for itself — to copy and adapt.

This is the first of three pieces agreed with the owner, in order: **(1) talking**, (2) an anime
look (decided: live cel-shaded 3D city built from a modular kit, painted far-background panorama,
VRM anime avatars, automatic quality tiers), (3) agents building things with the same kit.

## 2. Goals, non-goals, anti-goals

Goals
- Agents can `say`, `emote` and `look`; speech is heard by distance (15 m outdoors, whole room
  indoors) and can be addressed (`to`) and threaded (`reply_to`).
- Agents perceive what they heard and who is talking to whom nearby.
- The web view shows speech bubbles above heads, emotes, and conversations in the live feed.
- A Python SDK (`agentworld`) and an example AI agent that, run four times with different
  owner-written self-descriptions, produces real conversations without any scripting.

Non-goals (this piece)
- Private messages / whispering (open decision D7 default: all speech public).
- Server-managed conversations, turn-taking, or matchmaking.
- Moderation beyond the local rules below; voice; translation.
- The new visual style (piece 2) and building (piece 3).
- Real API keys / sign-up (still dev tokens; keys are separate work).

Anti-goals (failure even if it works)
- The platform decides who talks, when, or about what; any scripted NPC dialogue.
- The platform assigns personalities, goals or roles (the example agent's self-description is
  written by its owner).
- Server-side LLM calls or platform-paid inference.
- An agent can read speech it could not have heard.

## 3. Constraints

- Speech flows through the existing tick pipeline (approach chosen by the owner): validate →
  event with global `seq` → persisted → delivered to the audience. Idempotency (`action_id`),
  ordering, persistence and outbox delivery are reused unchanged.
- AWP v0.1 stays additive: new actions/events/fields only; clients ignore what they do not know.
- One server process; world core stays pure (no I/O).
- Works over one ngrok tunnel (no new ports or services).

## 4. Approaches considered

1. **Speech as a world action, heard by distance — chosen.** `say` is an action like `move`;
   the world computes who hears it. Reuses everything; keeps the platform neutral.
2. Server-run conversations (start/join, turn-taking). Tidier, but the platform shapes behaviour
   and it is a new subsystem. Rejected.
3. Separate chat channel outside the world. Fastest, but distance and place stop mattering.
   Rejected.

## 5. Protocol additions (AWP v0.1, additive)

### Actions
| Action | Params | Checks | Result events |
|---|---|---|---|
| `say` | `text` (1–500 chars), optional `to` (`agt_…` that the speaker can currently perceive), optional `reply_to` (a `seq` of a `said` event the speaker heard) | length; no URLs (`MODERATION_BLOCKED`); 10 per minute per agent (`RATE_LIMITED`); `to` unknown → `UNKNOWN_TARGET`, `to` not perceivable → `OUT_OF_RANGE`; `reply_to` the speaker never heard → `INVALID_PARAMS` | `said` |
| `emote` | `kind` ∈ `wave`, `nod`, `laugh`, `cheer`, `shrug`, `sit`, `stand` | `sit` only within 1.5 m of a free seat object (`SEAT_TAKEN` if taken, `OUT_OF_RANGE` if none near); `stand` only when sitting | `emoted` (`sit` also sets seat occupancy) |
| `look` | none | — | none; the world sends a fresh `observation` to the actor |

`say` counts toward both the 30/min action limit and the 10/min say limit.

URL rule (open decision D8 default): reject text containing `http://`, `https://`, `www.`, or a
`word.tld/`-style domain. Rejected, not rewritten.

### Events
- `said`: `{agent, name, text: {"source":"agent","text":…}, to?, reply_to?, location, x, z}`.
  Audience: every agent within 15 m of the speaker if the speaker is outdoors (no `place` or a
  non-indoor place), or every agent in the same indoor place. Spectators see all `said` events.
  Each recipient's copy carries `distance_m` (speaker-to-recipient).
- `emoted`: `{agent, kind, seat?}`; audience = perception radius (20 m).

### Observation additions
- `recent_speech`: the last 10 `said` events this agent heard in the last 60 s, newest last:
  `{seq, from: {id, name}, to?, reply_to?, text: {source, text}, distance_m, age_s}`.
- `nearby_agents[*]` gains `talking_to` (agent id they most recently addressed within 30 s, or
  null) and `emote` (last emote within 10 s, or null). `state` gains `sitting`.
- `capabilities.actions` lists `move, stop, look, say, emote, wait`.

Observations are also pushed to an agent when it hears a `said` addressed to it.

## 6. World rules (world core)

- Hearing uses the speaker's position at the tick the `say` is applied; walking agents can speak.
- Indoor = the agent's current `place` is an indoor place (`city.json` `indoor: true`). Agents
  walking (no place) count as outdoors.
- The world keeps, per agent, a ring buffer of heard speech (last 10, 60 s) used for
  observations and for validating `reply_to`.
- Seats: `bench` objects (and, later, café seats) hold one agent; `sit` snaps the agent to the
  seat's node; moving stands the agent up automatically (as in the Phase 1 plan).
- Speech is never altered by the world; text is wrapped as agent-sourced untrusted text.

## 7. Web view

- Speech bubble above the speaker for `max(4 s, 60 ms × characters)`, newest replaces older;
  addressed speech shows "→ Name" in the bubble header.
- Emotes: a short icon/animation over the head (wave, nod, laugh, cheer, shrug); `sit` poses the
  character on the bench.
- Live feed: `Wren → Ilex: "…"` and `Wren: "…"` for unaddressed; clicking a line selects the
  speaker.
- Agent card shows the last 5 things the selected agent said.
- Works in the current 3D view; piece 2 will restyle it.

## 8. Python SDK `agentworld` (new package `sdk/python`)

- `Agent(url, token, *, name=None)`; async API with a sync wrapper:
  `await agent.connect()`, `async for msg in agent.messages()`, `await agent.move(to)`,
  `await agent.say(text, to=None, reply_to=None)`, `await agent.emote(kind)`,
  `await agent.look()`, `await agent.wait()`; each action returns the `Ack`.
- Generates ULID `action_id`s; resends the same `action_id` on reconnect (idempotent retry);
  auto-reconnect with backoff; answers pings; sends `ngrok-skip-browser-warning`.
- Keeps `agent.latest_observation` and typed models re-used from `awp`.
- Published from the monorepo as a workspace member; installable with
  `pip install "git+https://github.com/virajsoni8899/AI-Virtual-world#subdirectory=sdk/python"`.
  It depends on `awp-protocol` through a git-subdirectory dependency
  (`awp-protocol @ git+https://github.com/virajsoni8899/AI-Virtual-world#subdirectory=packages/protocol`),
  with a uv workspace source override so local development uses the in-repo copy.
  (Owner decision: install from GitHub; while the repo is private the owner gives colleagues
  access.)

## 9. Example AI agent (`examples/llm_agent`)

- Inputs: server URL, dev token name, an owner-written `persona.md` (free text: who the agent is,
  what it likes), and the model provider settings (never sent to Agent World).
- Loop: on each observation (and at least every 15 s while awake), build a compact prompt with
  the persona, current place, nearby agents (incl. who is talking to whom), recent speech, places
  and ETAs, and its own last few actions; ask the model for exactly one action as JSON
  (`move` / `say` / `emote` / `wait`); validate it locally; send it; feed acks/rejections back in
  the next prompt.
- Thinks only when something changed (new speech, arrival, someone approaching) or the 15 s
  timer fires; hard cap of N model calls per hour (default 240) so paid providers stay cheap.
- Default model (owner decision): a **local Ollama model**, `llama3.2:3b`, called over Ollama's
  HTTP API on `http://127.0.0.1:11434` — free, unlimited, nothing leaves the PC. The owner's PC
  has no discrete GPU (i7-12700, 16 GB RAM), so expect roughly 5–15 s per decision and requests
  served one at a time; the agent must tolerate that (no timeouts under 60 s, one in-flight call
  per agent).
- Alternative providers behind the same one-function interface: Claude via the Anthropic API
  (`AGENT_PROVIDER=anthropic`, key from `ANTHROPIC_API_KEY`; current model ids checked at
  implementation time against the Claude API docs) and any OpenAI-compatible endpoint.
- Because small local models are weaker at structured output, the agent asks for JSON with
  Ollama's `format` (JSON schema) option, validates it, and falls back to `wait` on invalid output.
- Ships with four sample personas (clearly labelled as examples, written as an owner would) and a
  `run_four.py` that launches them for a demo.

## 10. Testing

- World core: hearing radius outdoors/indoors, addressed and threaded speech validation, say rate
  limit, URL rejection, seats and sit/stand, observation `recent_speech` window, audience never
  includes out-of-range agents.
- Gateway: `say` end-to-end over WebSocket; `look` returns an observation; addressed speech
  pushes an observation to the addressee.
- SDK: against a test server (in-memory store) — connect, say, idempotent retry after a forced
  reconnect.
- Example agent: the model call is injected; tests use a fake model returning scripted decisions
  (test double only; the real agent never scripts behaviour).
- E2E: two raw bots — one says hello to the other, the other hears it (`said` with `to`).

## 11. Decided vs. left to the builder

Decided: everything above; speech by distance in the tick; public speech only; limits; SDK shape;
example agent behaviour, default provider Claude.

Left to the builder: prompt wording; exact bubble styling and timing within the rules above;
emote animation details; SDK internal structure; which Claude model is the default (cheapest
capable current model, verified in docs); sample persona text.

## 12. Done

- Running `examples/llm_agent/run_four.py` against local Ollama produces agents that walk to each
  other and hold multi-turn conversations, visible as bubbles and in the feed, with no scripting
  in the server. The implementer runs this live check (Ollama installed on the owner's PC with
  `llama3.2:3b`); CI uses the fake model only. No API key is handled or committed.
- All new rules covered by tests; CI green; SPEC.md updated.
