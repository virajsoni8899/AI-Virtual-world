"""The world core: a fixed-tick simulation driven by queued intents.

Tick order: drain intents -> dedupe -> validate -> apply -> advance movement -> assign seq.
Nothing here does I/O; the gateway feeds intents in and ships results out.
"""

import math
import zlib
from collections import OrderedDict, deque
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from awp.actions import EMOTE_KINDS, SAY_MAX_CHARS

from . import growth
from .city import City, parse_city
from .graph import WalkGraph
from .needs import (
    NEARLY_FULL,
    STARTING_MONEY,
    TALK_GAIN,
    VERBS,
    WORK,
    WORK_TIRES_PER_MIN,
    decay,
    fill,
    starting_needs,
    state_of,
)
from .speech import HeardBuffer, contains_url
from .types import Job

AckStatus = Literal["accepted", "rejected", "duplicate"]
Activity = str  # idle, walking, sitting, or the state of one of needs.VERBS

PERCEPTION_RADIUS_M = 20.0
ACTIONS = ("move", "stop", "look", "say", "emote", "interact", "build", "wait")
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
NAME_MAX_CHARS = 30
SHOP_SHARE = 4  # an owner earns this for each full shift someone else works in their place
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
    needs: dict[str, float] = field(default_factory=dict)
    home: str | None = None
    role: str | None = None
    beat_i: int = 0  # the next stop on the round that comes with the role
    doing: str | None = None  # verb of the activity in progress
    money: int = STARTING_MONEY
    job: str | None = None  # the job being worked right now
    worked_s: int = 0
    present: bool = True  # False while its owner's program is disconnected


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
        self._use(city)
        self.lives: dict[str, dict[str, Any]] = {}  # how agents were when last saved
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

    def _use(self, city: City) -> None:
        self.city = city
        self.graph = WalkGraph(city)
        self._homes = frozenset(city.homes)
        self._job_at: dict[str, Job] = {j.place: j for j in city.jobs.values()}
        self._place_by_node: dict[str, str] = {}
        for p in sorted(city.places.values(), key=lambda p: p.id):
            self._place_by_node.setdefault(p.anchor, p.id)

    def _change_city(self, raw: dict[str, Any]) -> None:
        """Swap in a grown city. Nodes never move, so people keep standing and walking where they
        are; only what a spot is called or offers can change."""
        self._use(parse_city(raw))
        for a in self._agents.values():
            if a.move:
                a.move.goal_place = self._place_by_node.get(a.move.goal_node)
            elif a.node:
                a.place = self._place_by_node.get(a.node)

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

    def spawn(
        self, agent_id: str, name: str, at: str = "loc:plaza", role: str | None = None
    ) -> list[WorldEvent]:
        if agent_id in self._agents:
            return []
        life = self.lives.get(agent_id, {})
        place = self.city.places.get(life.get("place") or at) or self.city.places[at]
        node = self.city.nodes[place.anchor]
        x, z = self._standing_spot(agent_id, node.id)
        home = self._free_home(agent_id, name)
        a = _Agent(agent_id, name, x, z, node.id, place.id, home=home)
        a.needs = starting_needs(agent_id)
        a.needs |= {n: float(v) for n, v in life.get("needs", {}).items() if n in a.needs}
        a.money = int(life.get("money", a.money))
        a.role = role if role in self.city.roles else None
        self._agents[agent_id] = a
        data: dict[str, Any] = {"name": name, "x": x, "z": z}
        if a.role:
            data["role"] = a.role
        return [self._event("agent_joined", agent_id, place.id, data)]

    def leave(self, agent_id: str) -> list[WorldEvent]:
        """Take the agent out of the world. What it has is kept in ``lives`` for its return."""
        a = self._agents.get(agent_id)
        if a is None:
            return []
        events = [*self._end_activity(a, "left"), *self._stand_up(a)]
        self.lives[agent_id] = self._life(a)
        events.append(self._event("agent_left", agent_id, a.place, {"name": a.name}))
        del self._agents[agent_id]
        return events

    def _free_home(self, agent_id: str, name: str) -> str | None:
        """The same agent lands on the same home after a restart unless someone took it first."""
        for p in self.city.places.values():
            if p.owner == name and "sleep" in p.verbs:
                return p.id  # the house they built
        homes = self.city.homes
        if not homes:
            return None
        taken = {a.home for a in self._agents.values()}
        before = self.lives.get(agent_id, {}).get("home")
        if before in homes and before not in taken:
            return str(before)
        taken |= {life.get("home") for i, life in self.lives.items() if i != agent_id}
        start = zlib.crc32(agent_id.encode()) % len(homes)
        for k in range(len(homes)):
            home = homes[(start + k) % len(homes)]
            if home not in taken:
                return home
        return homes[start]  # more residents than homes: share

    def current_lives(self) -> dict[str, dict[str, Any]]:
        """What is worth keeping about every agent, for the next time the world starts."""
        return {a.id: self._life(a) for a in self._agents.values()}

    def _life(self, a: _Agent) -> dict[str, Any]:
        return {
            "money": a.money,
            "needs": {n: round(v, 1) for n, v in a.needs.items()},
            "place": a.place,
            "home": a.home,
        }

    def set_present(self, agent_id: str, present: bool) -> None:
        """Needs do not fall while an agent's program is disconnected."""
        if agent_id in self._agents:
            self._agents[agent_id].present = present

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
        if self.tick % self._ticks(1.0) == 0:
            result.events.extend(self._live_one_second())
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
                "verbs": self._verbs_for(a, p.id),
                "price": p.price,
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
                        "badges": [self.city.roles[o.role].title] if o.role else [],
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
            if length is None or (p.id in self._homes and p.id != a.home):
                continue
            name = "Your home" if p.id == a.home else p.name
            places.append(
                {
                    "id": p.id,
                    "name": name,
                    "eta_s": self._eta_int(length),
                    "verbs": self._verbs_for(a, p.id),
                    "price": p.price,
                }
            )
        me: dict[str, Any] = {
            "id": a.id,
            "name": a.name,
            "location": a.place,
            "pos": {"x": round(a.x, 2), "z": round(a.z, 2)},
            "state": self._state(a),
            "needs": self._needs_view(a),
            "home": a.home,
            "money": a.money,
        }
        if a.role:
            role = self.city.roles[a.role]
            me["role"] = a.role
            me["duty"] = {"text": role.duty, "next": role.beat[a.beat_i]}
        return {
            "seq": self.last_seq,
            "self": me,
            "location": location,
            "nearby_agents": nearby_agents,
            "nearby_objects": nearby_objects,
            "places": places,
            "jobs": self._jobs_view() if a.role is None else [],
            "building": self._building_view(a),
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
                "needs": self._needs_view(a),
                "home": a.home,
                "money": a.money,
            }
            if a.role:
                entry["role"] = a.role
            if a.seat:
                entry["seat"] = a.seat
            if a.move:
                elapsed = (self.tick - a.move.start_tick) * self.tick_s
                entry["path"] = [list(p) for p in a.move.points]
                entry["eta_s"] = round(a.move.total_ticks * self.tick_s, 2)
                entry["elapsed_s"] = round(elapsed, 2)
            agents.append(entry)
        return {"seq": self.last_seq, "agents": agents, "jobs": self.open_jobs()}

    def sites(self) -> dict[str, float]:
        """How far along each building site is, 0..1."""
        return {s["id"]: round(s["done_s"] / s["work_s"], 3) for s in self.city.sites.values()}

    def _own_site(self, a: _Agent) -> str | None:
        return next((s["place"] for s in self.city.sites.values() if s["owner"] == a.name), None)

    def _building_view(self, a: _Agent) -> dict[str, Any]:
        raw = self.city.raw
        costs = {k: v.cost for k, v in growth.KINDS.items()}
        street_at = raw.get("expand_at")
        if street_at is None or not growth.can_grow(raw):
            street_at = None
            del costs["street"]
        return {
            "plots": growth.plots(raw),
            "street_at": street_at,
            "costs": costs,
            "yours": self._own_site(a),
        }

    def public_money(self) -> dict[str, int]:
        """For the viewer only, like needs."""
        return {a.id: a.money for a in self._agents.values()}

    def open_jobs(self) -> dict[str, int]:
        """How many more people each job can take right now."""
        busy = [a.job for a in self._agents.values() if a.job]
        return {j.id: j.slots - busy.count(j.id) for j in self.city.jobs.values()}

    def _jobs_view(self) -> list[dict[str, Any]]:
        openings = self.open_jobs()
        return [
            {
                "id": j.id,
                "title": j.title,
                "place": j.place,
                "pay": j.pay,
                "shift_s": j.shift_s,
                "open": openings[j.id],
            }
            for j in self.city.jobs.values()
        ]

    def public_needs(self) -> dict[str, dict[str, int]]:
        """For the viewer only; agents never see each other's needs."""
        return {a.id: self._needs_view(a) for a in self._agents.values()}

    # --- internals ----------------------------------------------------------------------------

    def _eta_int(self, length_m: float) -> int:
        return math.ceil(length_m / self.speed_mps - EPS)

    def _ticks(self, seconds: float) -> int:
        return round(seconds / self.tick_s)

    def _needs_view(self, a: _Agent) -> dict[str, int]:
        return {n: round(v) for n, v in a.needs.items()}

    def _verbs_for(self, a: _Agent, place_id: str) -> list[str]:
        if place_id in self._homes and place_id != a.home:
            return []  # visiting is fine, sleeping in someone else's bed is not
        place = self.city.places[place_id]
        verbs = [v for v in place.verbs if v != "sleep" or place.owner in (None, a.name)]
        if place_id in self._job_at and a.role is None:  # a role is a job already
            verbs.append(WORK)
        return verbs

    def _state(self, a: _Agent) -> Activity:
        if a.doing:
            return state_of(a.doing)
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
        if intent.action == "interact":
            return self._interact(a, intent.params)
        if intent.action == "build":
            return self._build(a, intent.params)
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
        # walking away ends what you were doing and stands you up from a bench first
        pre = [*self._end_activity(a, "left"), *self._stand_up(a)]
        a.move = None
        if len(points) == 1:  # already there
            a.node, a.place = goal, goal_place
            data = {"at": goal, "place": goal_place, "x": round(a.x, 3), "z": round(a.z, 3)}
            return [*pre, self._event("arrived", a.id, goal_place, data), *self._on_beat(a)]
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
        ended = self._end_activity(a, "stopped")
        data = {"x": round(a.x, 3), "z": round(a.z, 3)}
        return [*ended, self._event("stopped", a.id, a.place, data)]

    def _interact(self, a: _Agent, params: dict[str, Any]) -> list[WorldEvent]:
        verb = params.get("verb")
        if not isinstance(verb, str) or (verb not in VERBS and verb != WORK):
            raise _Reject("INVALID_PARAMS", f"verb must be one of {', '.join([*VERBS, WORK])}")
        if a.place is None or verb not in self._verbs_for(a, a.place):
            raise _Reject("OUT_OF_RANGE", f"you cannot {verb} here")
        if a.doing == verb:
            raise _Reject("BUSY", f"you are already {state_of(verb)}")
        if verb == WORK:
            return self._start_work(a, self._job_at[a.place])
        have = a.needs[VERBS[verb].need]
        if have >= NEARLY_FULL:
            raise _Reject("INVALID_PARAMS", f"your {VERBS[verb].need} is already full")
        price = self.city.places[a.place].price if verb == "eat" else 0
        if a.money < price:
            raise _Reject("NOT_ENOUGH_MONEY", f"a meal here costs {price}, you have {a.money}")
        ended = self._end_activity(a, "left")
        a.doing = verb
        eta = math.ceil((100 - have) / VERBS[verb].per_s - EPS)
        data = {"verb": verb, "place": a.place, "eta_s": eta}
        started = self._event("activity_started", a.id, a.place, data)
        paid = [*self._pay(a, -price, "meal"), *self._pay_owner(a, a.place, price)]
        return [*ended, started, *paid]

    def _build(self, a: _Agent, params: dict[str, Any]) -> list[WorldEvent]:
        self._awake(a)
        kind = params.get("kind")
        if not isinstance(kind, str) or kind not in growth.KINDS:
            raise _Reject("INVALID_PARAMS", f"kind must be one of {', '.join(growth.KINDS)}")
        what = growth.KINDS[kind]
        raw = self.city.raw
        name = params.get("name")
        if name is None:
            name = f"{a.name}'s {what.label}"[:NAME_MAX_CHARS]
        if not isinstance(name, str) or not name.isprintable() or not name.strip():
            raise _Reject("INVALID_PARAMS", "'name' must be a line of text")
        if len(name) > NAME_MAX_CHARS:
            raise _Reject("INVALID_PARAMS", f"'name' can have at most {NAME_MAX_CHARS} characters")
        if contains_url(name):
            raise _Reject("MODERATION_BLOCKED", "links are not allowed in names")
        if kind == "street":
            at = raw.get("expand_at")
            if at is None or a.place != at:
                raise _Reject("OUT_OF_RANGE", "new streets are decided at Town Hall")
        elif a.place is None or a.place not in growth.plots(raw):
            raise _Reject("OUT_OF_RANGE", "you can only build while standing on an empty plot")
        if self._own_site(a):
            raise _Reject("BUSY", "finish the building you have started first")
        if a.money < what.cost:
            raise _Reject("NOT_ENOUGH_MONEY", f"that costs {what.cost}, you have {a.money}")
        if kind == "street":
            side = params.get("side")
            if side is not None and side not in growth.SIDES:
                raise _Reject("INVALID_PARAMS", "side must be n, e, s or w")
            street = growth.start_street(raw, side, a.name)
            if street is None:
                raise _Reject("INVALID_PARAMS", "there is no room for a new street there")
            grown = street
        else:
            grown = growth.start_building(raw, str(a.place), kind, name.strip(), a.name)
        self._change_city(grown)
        site = grown["sites"][-1]
        data = {"kind": kind, "name": site["name"], "place": site["place"]}
        started = self._event("build_started", a.id, a.place, data)
        return [started, *self._pay(a, -what.cost, "building")]

    def _pay_owner(self, customer: _Agent, place_id: str | None, amount: int) -> list[WorldEvent]:
        """What people spend in a place someone built goes to them, if they are around."""
        name = self.city.places[place_id].owner if place_id else None
        owner = next((o for o in self._agents.values() if o.name == name), None)
        if owner is None or owner is customer:
            return []
        return self._pay(owner, amount, "sale", place_id)

    def _start_work(self, a: _Agent, job: Job) -> list[WorldEvent]:
        if self.open_jobs()[job.id] <= 0:
            raise _Reject("BUSY", f"nobody else is needed as {job.title} right now")
        ended = self._end_activity(a, "left")
        a.doing, a.job, a.worked_s = WORK, job.id, 0
        data = {"verb": WORK, "place": a.place, "eta_s": job.shift_s, "job": job.id}
        return [*ended, self._event("activity_started", a.id, a.place, data)]

    def _pay(
        self, a: _Agent, amount: int, reason: str, place: str | None = None
    ) -> list[WorldEvent]:
        """Every coin that changes hands goes through here, so the event log is the full account."""
        if amount == 0:
            return []
        a.money += amount
        data = {"amount": amount, "reason": reason, "place": place or a.place}
        ev = self._event("money", a.id, a.place, data)
        ev.personal[a.id] = {"balance": a.money}  # only the owner learns the balance
        return [ev]

    def _end_activity(self, a: _Agent, reason: str) -> list[WorldEvent]:
        if a.doing is None:
            return []
        verb, a.doing = a.doing, None
        data = {"verb": verb, "place": a.place, "reason": reason}
        ended = self._event("activity_ended", a.id, a.place, data)
        if a.job is None:
            return [ended]
        job, a.job = self.city.jobs[a.job], None  # paid for the part of the shift that was worked
        wage = self._pay(a, job.pay * min(a.worked_s, job.shift_s) // job.shift_s, WORK)
        full = a.worked_s >= job.shift_s
        return [ended, *wage, *(self._pay_owner(a, job.place, SHOP_SHARE) if full else [])]

    def _live_one_second(self) -> list[WorldEvent]:
        """Needs fall with time; the activity in progress fills one of them."""
        events: list[WorldEvent] = []
        for a in sorted(self._agents.values(), key=lambda a: a.id):
            verb = VERBS.get(a.doing) if a.doing else None
            if a.present:
                decay(a.needs, 1.0, spare=verb.need if verb else None)
            if verb:
                fill(a.needs, verb.need, verb.per_s)
                if a.needs[verb.need] >= 100:
                    events.extend(self._end_activity(a, "done"))
            elif a.job:
                a.worked_s += 1
                if a.job in self.city.sites:
                    self.city.sites[a.job]["done_s"] += 1
                fill(a.needs, "energy", -WORK_TIRES_PER_MIN / 60)
                if a.worked_s >= self.city.jobs[a.job].shift_s:
                    events.extend(self._end_activity(a, "done"))
        for job_id, site in list(self.city.sites.items()):
            if site["done_s"] >= site["work_s"]:
                events.extend(self._finish_site(job_id, site))
        return events

    def _finish_site(self, job_id: str, site: dict[str, Any]) -> list[WorldEvent]:
        crew = [a for a in self._agents.values() if a.job == job_id]
        events = [e for a in crew for e in self._end_activity(a, "done")]
        self._change_city(growth.finish(self.city.raw, site["id"]))
        owner = next((a for a in self._agents.values() if a.name == site["owner"]), None)
        place = self.city.places[site["place"]]
        if owner and "sleep" in place.verbs:
            owner.home = place.id
        # someone has to be the one it happened to: the owner, else whoever laid the last brick
        actor = owner or (crew[0] if crew else None)
        if actor:
            data = {"kind": site["kind"], "name": place.name, "place": place.id}
            events.append(self._event("built", actor.id, place.id, data))
        return events

    def _on_beat(self, a: _Agent) -> list[WorldEvent]:
        """Someone with a round to walk has arrived: tick off the stop and give the next."""
        if a.role is None:
            return []
        role = self.city.roles[a.role]
        beat = role.beat
        if a.place != beat[a.beat_i]:
            return []
        a.beat_i = (a.beat_i + 1) % len(beat)
        data = {"place": a.place, "next": beat[a.beat_i]}
        return [self._event("patrolled", a.id, a.place, data), *self._pay(a, role.pay, "round")]

    def _awake(self, a: _Agent) -> None:
        if a.doing == "sleep":
            raise _Reject("BUSY", "you are asleep; 'stop' or 'move' wakes you up")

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
                events.extend(self._on_beat(a))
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
        self._awake(a)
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
            fill(o.needs, "social", TALK_GAIN if len(listeners) > 1 else 0.0)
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
        self._awake(a)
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
