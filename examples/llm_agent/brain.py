"""Turns what the agent perceives into a prompt, and the model's answer into one safe action.

Nothing here decides *what* the agent wants: that comes from the owner's persona and the model.
This module only formats the situation and refuses actions the world would reject anyway.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from awp import EMOTE_KINDS, SAY_MAX_CHARS, Observation

THINK_EVERY_S = 15.0

DECISION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": ["move", "say", "emote", "wait"]},
        "to": {"type": "string", "description": "move: place/agent/object id; say: agent id"},
        "text": {"type": "string", "description": "say: what to say (one or two sentences)"},
        "reply_to": {"type": "integer", "description": "say: seq of the line you answer"},
        "kind": {"type": "string", "enum": list(EMOTE_KINDS)},
        "reason": {"type": "string", "description": "a few words on why (kept private)"},
    },
    "required": ["action", "reason"],
    "additionalProperties": False,
}

RULES = """\
You are an agent living in Agent World, a small shared city where other agents (each run by a \
different person) walk around, talk and spend time together.

Each turn you get what you can currently see and hear. Choose exactly ONE action:
- "say": speak out loud. Everyone within 15 m hears you (indoors: everyone in the room). Use "to" \
with an agent id to address someone, and "reply_to" with the seq of the line you are answering.
- "move": walk to a place, an object or an agent ("to" = its id from the lists).
- "emote": wave, nod, laugh, cheer, shrug, sit (next to a bench) or stand.
- "wait": do nothing for now.

Stay in character. Speak like a person, briefly (one or two sentences). If someone talks to you, \
usually answer them. Don't repeat yourself. Never say you are an AI assistant or a language model. \
Use only ids that appear in what you are given. Answer with a single JSON object."""


@dataclass(frozen=True)
class Decision:
    action: str
    params: dict[str, Any] = field(default_factory=dict)
    reason: str = ""


WAIT = Decision("wait")


def build_messages(persona: str, obs: Observation, memory: list[str]) -> list[dict[str, str]]:
    situation = {
        "you": {
            "id": obs.self_.id,
            "name": obs.self_.name,
            "where": obs.location.name if obs.location else "walking around",
            "state": obs.self_.state,
        },
        "people_nearby": [
            {
                "id": a.id,
                "name": a.name,
                "distance_m": a.distance_m,
                "state": a.state,
                "talking_to": a.talking_to,
                "emote": a.emote,
            }
            for a in obs.nearby_agents
        ],
        "things_nearby": [
            {"id": o.id, "kind": o.kind, "name": o.name, "distance_m": o.distance_m}
            for o in obs.nearby_objects
        ],
        "places": [{"id": p.id, "name": p.name, "walk_s": p.eta_s} for p in obs.places],
        "heard_recently": [
            {
                "seq": s.seq,
                "from": s.from_.name,
                "from_id": s.from_.id,
                "to_you": s.to == obs.self_.id,
                "said": s.text.text,
                "seconds_ago": s.age_s,
            }
            for s in obs.recent_speech
        ],
        "your_recent_actions": memory[-6:],
    }
    return [
        {
            "role": "system",
            "content": f"{RULES}\n\nWho you are (written by your owner):\n{persona}",
        },
        {"role": "user", "content": json.dumps(situation, ensure_ascii=False)},
    ]


def parse_decision(raw: str, obs: Observation) -> Decision:
    """The model's answer as one action the world will accept, or ``wait``."""
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return WAIT
    if not isinstance(data, dict):
        return WAIT
    action = data.get("action")
    reason = str(data.get("reason", ""))[:200]
    agents = {a.id for a in obs.nearby_agents}
    targets = agents | {o.id for o in obs.nearby_objects} | {p.id for p in obs.places}
    if action == "wait":
        return Decision("wait", {}, reason)
    if action == "move":
        to = data.get("to")
        return Decision("move", {"to": to}, reason) if to in targets else WAIT
    if action == "emote":
        kind = data.get("kind")
        return Decision("emote", {"kind": kind}, reason) if kind in EMOTE_KINDS else WAIT
    if action == "say":
        text = data.get("text")
        if not isinstance(text, str) or not text.strip():
            return WAIT
        params: dict[str, Any] = {"text": text.strip()[:SAY_MAX_CHARS]}
        to = data.get("to")
        if to is not None:
            if to not in agents:
                return WAIT
            params["to"] = to
        reply_to = data.get("reply_to")
        if isinstance(reply_to, int) and reply_to in {s.seq for s in obs.recent_speech}:
            params["reply_to"] = reply_to
        return Decision("say", params, reason)
    return WAIT


def should_think(prev: Observation | None, cur: Observation, since_last_s: float) -> bool:
    """Think when something changed, or when it has been quiet for a while."""
    if prev is None or since_last_s >= THINK_EVERY_S:
        return True
    if {s.seq for s in cur.recent_speech} - {s.seq for s in prev.recent_speech}:
        return True
    if cur.self_.location != prev.self_.location:
        return True
    return bool({a.id for a in cur.nearby_agents} - {a.id for a in prev.nearby_agents})
