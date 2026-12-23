"""The world core: a fixed-tick simulation driven by queued intents.

Tick order: drain intents -> dedupe -> validate -> apply -> advance movement -> assign seq.
Nothing here does I/O; the gateway feeds intents in and ships results out.
"""

import math
from collections import OrderedDict, deque
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from awp.actions import EMOTE_KINDS, SAY_MAX_CHARS

from .city import City
from .graph import WalkGraph
from .speech import HeardBuffer, contains_url

AckStatus = Literal["accepted", "rejected", "duplicate"]
Activity = Literal["idle", "walking", "sitting"]

PERCEPTION_RADIUS_M = 20.0
ACTIONS = ("move", "stop", "look", "say", "emote", "wait")
HEARING_RADIUS_M = 15.0
SAYS_PER_WINDOW = 10
SAY_WINDOW_S = 60.0
SPEECH_MEMORY_S = 60.0
SPEECH_MEMORY_LINES = 10
TALKING_TO_S = 30.0
EMOTE_SHOWN_S = 10.0
SIT_RANGE_M = 1.5
PERSONAL_SPACE_M = 1.0
STANDING_RINGS = ((1.25, 6), (2.5, 12))  # (metres from the anchor, how many people)
EPS = 1e-9


@dataclass(frozen=True, slots=True)
class Intent:
    agent_id: str
    action_id: str
    action: str
    params: dict[str, Any]


@dataclass(frozen=True, slots=True)
class AckResult:
    agent_id: str
    action_id: str
    status: AckStatus
    code: str | None = None
    message: str | None = None


@dataclass(frozen=True, slots=True)
class WorldEvent:
    seq: int
    tick: int
    type: str
    actor_id: str | None
    location_id: str | None
    audience: tuple[str, ...]
    data: dict[str, Any]
    public: bool = True
    # extra fields merged into the copy delivered to one specific agent (e.g. distance_m)
    personal: dict[str, dict[str, Any]] = field(default_factory=dict)


@dataclass
class TickResult:
    tick: int
    acks: list[AckResult] = field(default_factory=list)
    events: list[WorldEvent] = field(default_factory=list)
    actions: list[tuple[Intent, AckResult]] = field(default_factory=list)
    at: datetime | None = None  # wall-clock time, stamped by the gateway (the core has no clock)
    looks: list[str] = field(default_factory=list)  # agents that asked for a fresh observation


@dataclass(frozen=True, slots=True)
class AgentState:
    id: str
    name: str
    x: float
    z: float
    node: str | None
    place: str | None
    activity: Activity
    path: tuple[str, ...]


@dataclass
class _Move:
    points: list[tuple[float, float]]
    cum: list[float]
    total: float
    start_tick: int
    total_ticks: int
    goal_node: str
    goal_place: str | None
    node_path: list[str]


@dataclass
class _Agent:
    id: str
    name: str
    x: float
    z: float
    node: str | None
    place: str | None
    move: _Move | None = None
    heard: HeardBuffer = field(default_factory=lambda: HeardBuffer(SPEECH_MEMORY_LINES))
    say_ticks: deque[int] = field(default_factory=deque)
    talking_to: tuple[str, int] | None = None  # (addressee, tick)
    seat: str | None = None
    emote: tuple[str, int] | None = None  # (kind, tick)


class _Reject(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class World:
    def __init__(
        self,
        city: City,
        *,
        next_seq: int = 1,
        speed_mps: float = 1.4,
        tick_s: float = 0.1,
        max_seen_per_agent: int = 2000,
    ) -> None:
        self.city = city
        self.graph = WalkGraph(city)
        self.speed_mps = speed_mps
        self.tick_s = tick_s
        self.step_m = speed_mps * tick_s
        self.tick = 0
        self._next_seq = next_seq
        self._agents: dict[str, _Agent] = {}
        self._queue: deque[Intent] = deque()
        self.max_seen_per_agent = max_seen_per_agent
        self._seen: dict[str, OrderedDict[str, None]] = {}
        self._looks: list[str] = []
        self._seats: dict[str, str] = {}  # seat object id -> agent id
        self._place_by_node: dict[str, str] = {}
        for p in sorted(city.places.values(), key=lambda p: p.id):
            self._place_by_node.setdefault(p.anchor, p.id)

    # --- public API ---------------------------------------------------------------------------

    @property
    def last_seq(self) -> int:
        return self._next_seq - 1

    @property
    def seen_action_ids(self) -> set[tuple[str, str]]:
        return {(a, i) for a, ids in self._seen.items() for i in ids}

    @seen_action_ids.setter
    def seen_action_ids(self, keys: set[tuple[str, str]]) -> None:
        self._seen = {}
        for agent_id, action_id in sorted(keys):
            self._remember(agent_id, action_id)

    def seen_count(self, agent_id: str) -> int:
        return len(self._seen.get(agent_id, ()))

    def _remember(self, agent_id: str, action_id: str) -> None:
        ids = self._seen.setdefault(agent_id, OrderedDict())
        ids[action_id] = None
        while len(ids) > self.max_seen_per_agent:  # memory stays bounded per agent
            ids.popitem(last=False)

    def has_agent(self, agent_id: str) -> bool:
        return agent_id in self._agents

    def spawn(self, agent_id: str, name: str, at: str = "loc:plaza") -> list[WorldEvent]:
        if agent_id in self._agents:
            return []
        place = self.city.places[at]
        node = self.city.nodes[place.anchor]
        x, z = self._standing_spot(agent_id, node.id)
        self._agents[agent_id] = _Agent(agent_id, name, x, z, node.id, place.id)
        ev = self._event("agent_joined", agent_id, place.id, {"name": name, "x": x, "z": z})
        return [ev]

    def submit(self, intent: Intent) -> None:
        self._queue.append(intent)

    def step(self) -> TickResult:
        self.tick += 1
        result = TickResult(tick=self.tick)
        while self._queue:
            intent = self._queue.popleft()
            if intent.action_id in self._seen.get(intent.agent_id, ()):
                result.acks.append(AckResult(intent.agent_id, intent.action_id, "duplicate"))
                continue
            self._remember(intent.agent_id, intent.action_id)
            try:
                events = self._apply(intent)
                ack = AckResult(intent.agent_id, intent.action_id, "accepted")
            except _Reject as r:
                events = []
                ack = AckResult(intent.agent_id, intent.action_id, "rejected", r.code, r.message)
            except Exception:  # a bug in one action must not break the tick for everyone
                events = []
                ack = AckResult(
                    intent.agent_id,
                    intent.action_id,
                    "rejected",
                    "INVALID_PARAMS",
                    "internal error",
                )
            result.acks.append(ack)
            result.actions.append((intent, ack))
            result.events.extend(events)
        result.events.extend(self._advance())
        result.looks, self._looks = self._looks, []
        return result

    def agent_state(self, agent_id: str) -> AgentState:
        a = self._agents[agent_id]
        return AgentState(
            a.id,
            a.name,
            a.x,
            a.z,
            a.node,
            a.place,
            self._state(a),
            tuple(a.move.node_path) if a.move else (),
        )

    def observe(self, agent_id: str) -> dict[str, Any]:
        a = self._agents[agent_id]
        location = None
        if a.place:
            p = self.city.places[a.place]
            location = {
                "id": p.id,
                "name": p.name,
                "description": {"source": "world", "text": p.description},
            }
        nearby_agents = []
        for o in sorted(self._agents.values(), key=lambda o: o.id):
            if o.id == a.id:
                continue
            d = math.hypot(o.x - a.x, o.z - a.z)
            if d <= PERCEPTION_RADIUS_M:
                nearby_agents.append(
                    {
                        "id": o.id,
                        "name": o.name,
                        "distance_m": round(d, 1),
                        "state": self._state(o),
                        "talking_to": self._talking_to(o),
                        "emote": self._recent_emote(o),
                    }
                )
        nearby_objects = []
        for obj in sorted(self.city.objects.values(), key=lambda o: o.id):
            n = self.city.nodes[obj.node]
            d = math.hypot(n.x - a.x, n.z - a.z)
            if d <= PERCEPTION_RADIUS_M:
                nearby_objects.append(
                    {
                        "id": obj.id,
                        "kind": obj.kind,
                        "name": obj.name,
                        "distance_m": round(d, 1),
                        "verbs": list(obj.verbs),
                    }
                )
        places = []
        reach = self.graph.distances(self._entries(a))
        for p in sorted(self.city.places.values(), key=lambda p: p.id):
            length = reach.get(p.anchor)
            if length is None:
                continue
            places.append({"id": p.id, "name": p.name, "eta_s": self._eta_int(length)})
        return {
            "seq": self.last_seq,
            "self": {
                "id": a.id,
                "name": a.name,
                "location": a.place,
                "pos": {"x": round(a.x, 2), "z": round(a.z, 2)},
                "state": self._state(a),
            },
            "location": location,
            "nearby_agents": nearby_agents,
            "nearby_objects": nearby_objects,
            "places": places,
            "recent_speech": [
                {**entry, "age_s": round((self.tick - heard_at) * self.tick_s, 1)}
                for heard_at, entry in a.heard.recent(self.tick, self._ticks(SPEECH_MEMORY_S))
            ],
            "capabilities": {"actions": list(ACTIONS)},
        }

    def public_snapshot(self) -> dict[str, Any]:
        agents = []
        for a in sorted(self._agents.values(), key=lambda a: a.id):
            entry: dict[str, Any] = {
                "id": a.id,
                "name": a.name,
                "x": round(a.x, 3),
                "z": round(a.z, 3),
                "place": a.place,
                "activity": self._state(a),
            }
            if a.seat:
                entry["seat"] = a.seat
            if a.move:
                elapsed = (self.tick - a.move.start_tick) * self.tick_s
                entry["path"] = [list(p) for p in a.move.points]
                entry["eta_s"] = round(a.move.total_ticks * self.tick_s, 2)
                entry["elapsed_s"] = round(elapsed, 2)
            agents.append(entry)
        return {"seq": self.last_seq, "agents": agents}

    # --- internals ----------------------------------------------------------------------------

    def _eta_int(self, length_m: float) -> int:
        return math.ceil(length_m / self.speed_mps - EPS)

    def _ticks(self, seconds: float) -> int:
        return round(seconds / self.tick_s)

    def _state(self, a: _Agent) -> Activity:
        if a.seat:
            return "sitting"
        return "walking" if a.move else "idle"

    def _recent_emote(self, a: _Agent) -> str | None:
        if a.emote and self.tick - a.emote[1] <= self._ticks(EMOTE_SHOWN_S):
            return a.emote[0]
        return None

    def _talking_to(self, a: _Agent) -> str | None:
        if a.talking_to and self.tick - a.talking_to[1] <= self._ticks(TALKING_TO_S):
            return a.talking_to[0]
        return None

    def _is_indoors(self, a: _Agent) -> bool:
        return a.place is not None and self.city.places[a.place].indoor

    def _audience(self, actor: _Agent) -> tuple[str, ...]:
        return tuple(
            sorted(
                o.id
                for o in self._agents.values()
                if math.hypot(o.x - actor.x, o.z - actor.z) <= PERCEPTION_RADIUS_M
            )
        )

    def _event(
        self, kind: str, actor_id: str, location_id: str | None, data: dict[str, Any]
    ) -> WorldEvent:
        actor = self._agents[actor_id]
        payload = {"agent": actor_id, **data}  # clients need to know who the event is about
        ev = WorldEvent(
            self._next_seq, self.tick, kind, actor_id, location_id, self._audience(actor), payload
        )
        self._next_seq += 1
        return ev

    def _apply(self, intent: Intent) -> list[WorldEvent]:
        a = self._agents.get(intent.agent_id)
        if a is None:
            raise _Reject("INVALID_PARAMS", "agent is not in the world")
        if intent.action == "move":
            return self._start_move(a, intent.params)
        if intent.action == "stop":
            return self._stop(a)
        if intent.action == "wait":
            return []
        if intent.action == "look":
            self._looks.append(a.id)
            return []
        if intent.action == "say":
            return self._say(a, intent.params)
        if intent.action == "emote":
            return self._emote(a, intent.params)
        raise _Reject("INVALID_PARAMS", f"action {intent.action!r} is not available yet")

    def _standing_spot(self, agent_id: str, node_id: str) -> tuple[float, float]:
        """Where to stand at a place: its anchor, or a free spot in a ring around it."""
        n = self.city.nodes[node_id]
        if node_id not in self._place_by_node:
            return n.x, n.z
        taken = [
            o.move.points[-1] if o.move else (o.x, o.z)
            for o in self._agents.values()
            if o.id != agent_id
        ]
        spots = [(n.x, n.z)]
        for radius, count in STANDING_RINGS:
            for k in range(count):
                angle = 2 * math.pi * k / count
                spots.append((n.x + radius * math.cos(angle), n.z + radius * math.sin(angle)))
        for x, z in spots:
            if all(math.hypot(x - tx, z - tz) > PERSONAL_SPACE_M for tx, tz in taken):
                return round(x, 3), round(z, 3)
        return n.x, n.z

    def _entries(self, a: _Agent) -> dict[str, float]:
        """Nodes this agent can walk to first, with the distance to each."""
        return {a.node: 0.0} if a.node else self.graph.entries(a.x, a.z)

    def _resolve(self, target: str) -> tuple[str, str | None]:
        if target in self.city.places:
            return self.city.places[target].anchor, target
        if target in self.city.objects:
            node = self.city.objects[target].node
            return node, self._place_by_node.get(node)
        if target in self.city.nodes:
            return target, self._place_by_node.get(target)
        if target in self._agents:
            o = self._agents[target]
            ends = self._entries(o)  # the nearer end of the walkway they are on
            node = min(ends, key=lambda n: (ends[n], n))
            return node, self._place_by_node.get(node)
        raise _Reject("UNKNOWN_TARGET", f"no such target {target!r}")

    def _start_move(self, a: _Agent, params: dict[str, Any]) -> list[WorldEvent]:
        target = params.get("to")
        if not isinstance(target, str) or not target:
            raise _Reject("INVALID_PARAMS", "move needs a string 'to'")
        goal, goal_place = self._resolve(target)
        node_path = self.graph.find_path_from(self._entries(a), goal)
        if node_path is None:
            raise _Reject("UNREACHABLE", f"{target!r} cannot be reached from here")
        points = [(a.x, a.z)]
        for nid in node_path:
            n = self.city.nodes[nid]
            if math.hypot(n.x - points[-1][0], n.z - points[-1][1]) > EPS:
                points.append((n.x, n.z))
        if a.node == goal:
            points = points[:1]  # already there: stay on the spot
        elif len(points) > 1:
            points[-1] = self._standing_spot(a.id, goal)
        pre = self._stand_up(a)  # walking away from a bench stands you up first
        a.move = None
        if len(points) == 1:  # already there
            a.node, a.place = goal, goal_place
            data = {"at": goal, "place": goal_place, "x": round(a.x, 3), "z": round(a.z, 3)}
            return [*pre, self._event("arrived", a.id, goal_place, data)]
        cum = [0.0]
        for (x1, z1), (x2, z2) in zip(points, points[1:], strict=False):
            cum.append(cum[-1] + math.hypot(x2 - x1, z2 - z1))
        total = cum[-1]
        total_ticks = max(1, math.ceil(total / self.step_m - EPS))
        a.move = _Move(points, cum, total, self.tick - 1, total_ticks, goal, goal_place, node_path)
        from_place = a.place
        a.node, a.place = None, None
        return [
            *pre,
            self._event(
                "move_started",
                a.id,
                from_place,
                {
                    "to": target,
                    "path": [[round(x, 3), round(z, 3)] for x, z in points],
                    "node_path": node_path,
                    "eta_s": round(total_ticks * self.tick_s, 2),
                },
            ),
        ]

    def _stop(self, a: _Agent) -> list[WorldEvent]:
        a.move = None
        return [self._event("stopped", a.id, a.place, {"x": round(a.x, 3), "z": round(a.z, 3)})]

    def _advance(self) -> list[WorldEvent]:
        events: list[WorldEvent] = []
        for a in sorted(self._agents.values(), key=lambda a: a.id):
            m = a.move
            if m is None:
                continue
            k = self.tick - m.start_tick
            if k >= m.total_ticks:
                a.x, a.z = m.points[-1]
                a.node, a.place, a.move = m.goal_node, m.goal_place, None
                events.append(
                    self._event(
                        "arrived",
                        a.id,
                        m.goal_place,
                        {
                            "at": m.goal_node,
                            "place": m.goal_place,
                            "x": round(a.x, 3),
                            "z": round(a.z, 3),
                        },
                    )
                )
                continue
            dist = k * self.step_m
            i = 1
            while i < len(m.cum) - 1 and m.cum[i] < dist:
                i += 1
            seg = m.cum[i] - m.cum[i - 1]
            t = 0.0 if seg <= EPS else (dist - m.cum[i - 1]) / seg
            (x1, z1), (x2, z2) = m.points[i - 1], m.points[i]
            a.x, a.z = x1 + (x2 - x1) * t, z1 + (z2 - z1) * t
        return events

    def _say(self, a: _Agent, params: dict[str, Any]) -> list[WorldEvent]:
        text = params.get("text")
        if not isinstance(text, str) or not 1 <= len(text) <= SAY_MAX_CHARS:
            raise _Reject("INVALID_PARAMS", f"say needs 'text' of 1-{SAY_MAX_CHARS} characters")
        to = params.get("to")
        reply_to = params.get("reply_to")
        if to is not None and not isinstance(to, str):
            raise _Reject("INVALID_PARAMS", "'to' must be an agent id")
        if reply_to is not None and (not isinstance(reply_to, int) or isinstance(reply_to, bool)):
            raise _Reject("INVALID_PARAMS", "'reply_to' must be an event seq")
        if contains_url(text):
            raise _Reject("MODERATION_BLOCKED", "links are not allowed in speech")
        window = self._ticks(SAY_WINDOW_S)
        while a.say_ticks and self.tick - a.say_ticks[0] >= window:
            a.say_ticks.popleft()
        if len(a.say_ticks) >= SAYS_PER_WINDOW:
            raise _Reject("RATE_LIMITED", f"at most {SAYS_PER_WINDOW} says per minute")
        if to is not None:
            target = self._agents.get(to)
            if target is None:
                raise _Reject("UNKNOWN_TARGET", f"no agent {to!r}")
            if math.hypot(target.x - a.x, target.z - a.z) > PERCEPTION_RADIUS_M:
                raise _Reject("OUT_OF_RANGE", f"{target.name} is too far away to address")
        if reply_to is not None and not a.heard.has_seq(
            reply_to, self.tick, self._ticks(SPEECH_MEMORY_S)
        ):
            raise _Reject("INVALID_PARAMS", "reply_to must be a line you heard in the last minute")

        a.say_ticks.append(self.tick)
        if to is not None:
            a.talking_to = (to, self.tick)
        if self._is_indoors(a):
            listeners = [o for o in self._agents.values() if o.place == a.place]
        else:
            listeners = [
                o
                for o in self._agents.values()
                if math.hypot(o.x - a.x, o.z - a.z) <= HEARING_RADIUS_M
            ]
        data: dict[str, Any] = {
            "name": a.name,
            "text": {"source": "agent", "text": text},
            "location": a.place,
            "x": round(a.x, 3),
            "z": round(a.z, 3),
        }
        if to is not None:
            data["to"] = to
        if reply_to is not None:
            data["reply_to"] = reply_to
        ev = self._event("said", a.id, a.place, data)
        personal: dict[str, dict[str, Any]] = {}
        for o in listeners:
            d = round(math.hypot(o.x - a.x, o.z - a.z), 1)
            personal[o.id] = {"distance_m": d}
            o.heard.add(
                {
                    "seq": ev.seq,
                    "from": {"id": a.id, "name": a.name},
                    "to": to,
                    "reply_to": reply_to,
                    "text": {"source": "agent", "text": text},
                    "distance_m": d,
                },
                self.tick,
            )
        audience = tuple(sorted(personal))
        return [
            WorldEvent(
                ev.seq,
                ev.tick,
                ev.type,
                ev.actor_id,
                ev.location_id,
                audience,
                ev.data,
                ev.public,
                personal,
            )
        ]

    def _stand_up(self, a: _Agent) -> list[WorldEvent]:
        if a.seat is None:
            return []
        seat, a.seat = a.seat, None
        self._seats.pop(seat, None)
        a.emote = ("stand", self.tick)
        return [self._event("emoted", a.id, a.place, {"kind": "stand", "seat": seat})]

    def _emote(self, a: _Agent, params: dict[str, Any]) -> list[WorldEvent]:
        kind = params.get("kind")
        if kind not in EMOTE_KINDS:
            raise _Reject("INVALID_PARAMS", f"emote kind must be one of {', '.join(EMOTE_KINDS)}")
        if kind == "stand":
            if a.seat is None:
                raise _Reject("INVALID_PARAMS", "you are not sitting")
            return self._stand_up(a)
        if kind == "sit":
            if a.seat is not None:
                raise _Reject("INVALID_PARAMS", "you are already sitting")
            benches = sorted(
                (math.hypot(n.x - a.x, n.z - a.z), o.id, n)
                for o in self.city.objects.values()
                if o.kind == "bench"
                for n in [self.city.nodes[o.node]]
            )
            near = [b for b in benches if b[0] <= SIT_RANGE_M]
            if not near:
                raise _Reject("OUT_OF_RANGE", "no bench within 1.5 m")
            free = [b for b in near if b[1] not in self._seats]
            if not free:
                raise _Reject("SEAT_TAKEN", "that bench is taken")
            _, seat, node = free[0]
            a.move = None
            a.x, a.z, a.node = node.x, node.z, node.id
            a.place = a.place or self._place_by_node.get(node.id)
            a.seat = seat
            self._seats[seat] = a.id
            a.emote = ("sit", self.tick)
            return [self._event("emoted", a.id, a.place, {"kind": "sit", "seat": seat})]
        a.emote = (str(kind), self.tick)
        return [self._event("emoted", a.id, a.place, {"kind": kind})]
