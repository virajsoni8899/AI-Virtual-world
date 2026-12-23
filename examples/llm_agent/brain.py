"""Turns what the agent perceives into a prompt, and the model's answer into one safe action.

Nothing here decides *what* the agent wants: that comes from the owner's persona and the model.
This module only formats the situation and refuses actions the world would reject anyway.
"""

from __future__ import annotations

import json
import random
import re
from dataclasses import dataclass, field
from typing import Any

from awp import EMOTE_KINDS, SAY_MAX_CHARS, Observation

THINK_EVERY_S = 15.0
HEARING_RADIUS_M = 15.0  # the world: outdoors, speech carries 15 m
GATHERING_PLACE = "loc:plaza"

DECISION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        # Order matters for small local models: they put speech into the first free-text field
        # they see, so speech gets its own field right after a short private thought.
        "thought": {"type": "string", "description": "a few private words on what you want"},
        "say": {
            "type": "string",
            "description": "the exact words you say out loud right now, or empty to stay quiet",
        },
        "say_to": {"type": "string", "description": "id of the agent you speak to, or empty"},
        "reply_to": {"type": "integer", "description": "seq of the line you answer, or 0"},
        "do": {
            "type": "string",
            "enum": ["move", "emote", "wait"],
            "description": "what to do if you stay quiet",
        },
        "go_to": {"type": "string", "description": "do=move: id of a place, agent or object"},
        "emote": {"type": "string", "enum": list(EMOTE_KINDS)},
    },
    "required": ["thought", "say", "do"],
    "additionalProperties": False,
}

RULES = """\
You are an agent living in Agent World, a small shared city where other agents (each run by a \
different person) walk around, talk and spend time together.

Each turn you get what you can currently see and hear, and you do ONE thing:
- Speak: put your words in "say". Everyone within 15 m hears you (indoors: everyone in the room). \
Put the id of the person you talk to in "say_to" and the seq of the line you answer in "reply_to".
- Or stay quiet ("say" empty) and choose "do": "move" (walk to "go_to": a place, object or agent \
id), "emote" (wave, nod, laugh, cheer, shrug, sit next to a bench, stand) or "wait".

Only people in "can_hear_you" hear you; if it is empty, walk somewhere to find people. Stay in \
character. Speak like a person, briefly (one or two sentences). If someone talks to you, \
usually answer them. If people are nearby and nobody is talking, start a conversation. If nobody \
is nearby, walk to a place where others might be. Don't repeat yourself. Never say you are an \
AI assistant or a language model. Use only ids that appear in what you are given. Answer with \
a single JSON object."""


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
        "can_hear_you": [a.id for a in obs.nearby_agents if a.distance_m <= HEARING_RADIUS_M],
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


SCHEMA_WORDS = {
    "say",
    "say_to",
    "text",
    "to",
    "reply_to",
    "thought",
    "do",
    "go_to",
    "emote",
    "action",
}
_SAID_BEFORE = re.compile(r"""'text': (['"])(.*?)\1""")


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", re.sub(r"\s+", " ", text.lower())).strip()


def _junk(text: str) -> bool:
    """Small models sometimes echo a field name or a placeholder instead of real words."""
    n = _norm(text)
    bare = text.strip().strip("\"'").lower()
    return (
        bare in SCHEMA_WORDS
        or n in {w.replace("_", "") for w in SCHEMA_WORDS}
        or len(re.sub(r"[^a-z]", "", n)) < 2
        or bool(re.fullmatch(r"<.*>", text.strip()))
    )


def parse_decision(raw: str, obs: Observation, memory: list[str] | None = None) -> Decision:
    """The model's answer as one action the world will accept, or ``wait``.

    ``memory`` holds the agent's recent action notes; a line it said recently is not repeated.
    """
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return WAIT
    if not isinstance(data, dict):
        return WAIT
    if "say" in data or "do" in data:  # speech-first format -> the classic one below
        spoken = data.get("say")
        if isinstance(spoken, str) and spoken.strip():
            data = {
                "action": "say",
                "text": spoken,
                "to": data.get("say_to") or None,
                "reply_to": data.get("reply_to") or None,
                "thought": data.get("thought"),
            }
        else:
            data = {
                "action": data.get("do"),
                "to": data.get("go_to"),
                "kind": data.get("emote"),
                "thought": data.get("thought"),
            }
    action = data.get("action")
    reason = str(data.get("thought") or data.get("reason") or "")[:200]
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
        # Talking to nobody looks like shouting across town: go to people instead.
        listeners = [a for a in obs.nearby_agents if a.distance_m <= HEARING_RADIUS_M]
        if not listeners:
            if obs.nearby_agents:
                nearest = min(obs.nearby_agents, key=lambda a: a.distance_m)
                return Decision("move", {"to": nearest.id}, "walk over to talk")
            # Nobody around: go to the plaza, where everyone starts and passes through, and
            # wait there for company instead of wandering off in random directions.
            if obs.self_.location == GATHERING_PLACE:
                return WAIT
            if any(p.id == GATHERING_PLACE for p in obs.places):
                return Decision("move", {"to": GATHERING_PLACE}, "look for people")
            others = [p.id for p in obs.places if p.id != obs.self_.location]
            if others:
                return Decision("move", {"to": random.choice(others)}, "look for people")
            return WAIT
        text = data.get("text")
        if not isinstance(text, str) or not text.strip() or _junk(text):
            return WAIT
        recent = {
            _norm(m.group(2)) for line in (memory or [])[-6:] for m in _SAID_BEFORE.finditer(line)
        }
        if _norm(text) in recent:
            return WAIT
        params: dict[str, Any] = {"text": text.strip()[:SAY_MAX_CHARS]}
        to = data.get("to")
        if to is not None:
            if to not in agents:
                return WAIT
            params["to"] = to
        if "to" not in params and len(listeners) == 1:  # the only person who can hear you
            params["to"] = listeners[0].id
        reply_to = data.get("reply_to")
        heard = {s.seq for s in obs.recent_speech}
        if isinstance(reply_to, int) and reply_to in heard:
            params["reply_to"] = reply_to
        elif "to" in params:  # answering someone: thread onto their latest line
            theirs = [s.seq for s in obs.recent_speech if s.from_.id == params["to"]]
            if theirs:
                params["reply_to"] = theirs[-1]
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
