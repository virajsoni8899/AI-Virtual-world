"""Turns what the agent perceives into a prompt, and the model's answer into one safe action.

Nothing here decides *what* the agent wants: that comes from the owner's persona and the model.
This module only formats the situation and refuses actions the world would reject anyway.
"""

from __future__ import annotations

import copy
import json
import random
import re
from dataclasses import dataclass, field, replace
from typing import Any

from memory import Meeting, names, says_no, says_yes

from awp import BUILD_NAME_MAX_CHARS, EMOTE_KINDS, SAY_MAX_CHARS, VERBS, JobView, Observation

THINK_EVERY_S = 15.0
HEARING_RADIUS_M = 15.0  # the world: outdoors, speech carries 15 m
GATHERING_PLACE = "loc:plaza"
INVITE_PLACES = 8  # how many places to choose from when inviting someone
LONELY_BELOW = 60  # go and look for people once company has dropped this far
WORTH_IT_BELOW = 75  # offer an activity once the need it fills has dropped this far
CRITICAL_BELOW = 15  # food or energy this low cannot wait any longer
BUILD = "build_"  # do=build_cafe has a café built
BREAK_BELOW = 30  # food or energy this low comes before duty

NEED_OF = {"eat": "food", "sleep": "energy", "play": "fun", "read": "fun", "relax": "fun"}
COMPANY = "find_company"
NEED_OF[COMPANY] = "social"
FEELINGS = {
    "food": ("very hungry", "getting hungry"),
    "energy": ("exhausted", "getting tired"),
    "fun": ("very bored", "a bit bored"),
    "social": ("lonely", "in the mood for company"),
}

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
            "description": "what you do next",
        },
        "go_to": {"type": "string", "description": "do=move: id of a place, agent or object"},
        "emote": {"type": "string", "enum": list(EMOTE_KINDS)},
    },
    "required": ["thought", "say", "do"],
    "additionalProperties": False,
}


def _meal_price(obs: Observation) -> int:
    return min((p.price for p in obs.places if "eat" in p.verbs), default=0)


def _short_of_money(obs: Observation) -> bool:
    return obs.self_.money < 2 * _meal_price(obs)


def _open_jobs(obs: Observation) -> list[JobView]:
    """Jobs with an opening that we can walk to, the best pay for our time first."""
    walk = {p.id: p.eta_s for p in obs.places}
    jobs = [j for j in obs.jobs if j.open > 0 and j.place in walk]
    mine = obs.building.yours  # our own building comes first
    return sorted(jobs, key=lambda j: (j.place != mine, -j.pay / (j.shift_s + walk[j.place]), j.id))


def _building_spot(kind: str, obs: Observation) -> str | None:
    """Where to go to have this built, if we can walk there."""
    b = obs.building
    spots = [b.street_at] if kind == "street" else b.plots
    walk = {p.id: p.eta_s for p in obs.places}
    near = sorted((walk[s], s) for s in spots if s in walk)
    return near[0][1] if near else None


def _builds(obs: Observation) -> list[str]:
    """What we could have built now and still afford a meal."""
    if obs.building.yours:
        return []
    purse = obs.self_.money - _meal_price(obs)
    return [
        BUILD + kind
        for kind, cost in obs.building.costs.items()
        if cost <= purse and _building_spot(kind, obs)
    ]


def _in_earshot(obs: Observation) -> bool:
    return any(a.distance_m <= HEARING_RADIUS_M for a in obs.nearby_agents)


def _lonely(obs: Observation) -> bool:
    return obs.self_.needs.get("social", 100) < LONELY_BELOW and not _in_earshot(obs)


def _hungry_or_tired(obs: Observation) -> bool:
    return min(obs.self_.needs.get(n, 100) for n in ("food", "energy")) < BREAK_BELOW


def _where_company_is(obs: Observation) -> str | None:
    """Someone in sight, else the place where everybody passes through."""
    if obs.nearby_agents:
        return min(obs.nearby_agents, key=lambda a: a.distance_m).id
    return next((p.id for p in obs.places if p.id == GATHERING_PLACE), None)


def options(obs: Observation) -> list[str]:
    """The needs, work and duty choices that make sense right now, most pressing first."""
    offered = {v for p in obs.places for v in p.verbs}
    offered |= set(obs.location.verbs) if obs.location else set()
    if obs.self_.money < _meal_price(obs):
        offered.discard("eat")
    needs = obs.self_.needs
    verbs = [
        v for v in VERBS if v in offered and needs.get(NEED_OF.get(v, ""), 100) < WORTH_IT_BELOW
    ]
    if _lonely(obs) and _where_company_is(obs):
        verbs.append(COMPANY)
    verbs.sort(key=lambda v: needs[NEED_OF[v]])
    duty = obs.self_.duty
    if duty and any(p.id == duty.next for p in obs.places):
        if any(v in ("eat", "sleep") and needs[NEED_OF[v]] < BREAK_BELOW for v in verbs):
            return verbs  # too hungry or tired to work: take a break first
        return ["patrol", *verbs]
    if _open_jobs(obs) and needs.get("energy", 100) >= BREAK_BELOW:
        verbs = ["work", *verbs] if _short_of_money(obs) else [*verbs, "work"]
    return [*verbs, *_builds(obs)]


def _cannot_wait(obs: Observation) -> list[str]:
    """Needs so pressing that nothing else is on offer."""
    choices = options(obs)
    # Small models chat on while starving. They may still say something first, but then they go.
    cannot_wait = [
        v for v in choices if v in ("eat", "sleep") and obs.self_.needs[NEED_OF[v]] < CRITICAL_BELOW
    ]
    starving = obs.self_.needs.get("food", 100) < CRITICAL_BELOW
    if not cannot_wait and starving and "eat" not in choices and "work" in choices:
        cannot_wait = ["work"]  # no money for food: earn it
    return cannot_wait


def _invitable(obs: Observation) -> list[str]:
    """Places worth meeting at, nearest first."""
    there = sorted((p for p in obs.places if p.verbs), key=lambda p: (p.eta_s, p.id))
    skip = obs.self_.location  # everyone who can hear us is here already
    worth_it = [p.name for p in there if p.id != skip and not p.id.startswith("home:")]
    return worth_it[:INVITE_PLACES]


def _choice(schema: dict[str, Any], field_name: str, values: list[str], meaning: str) -> None:
    """Ask for one more choice, right after the spoken words."""
    props = {}
    for k, v in schema["properties"].items():
        props[k] = v
        if k == "say":
            props[field_name] = {"type": "string", "enum": values, "description": meaning}
    schema["properties"] = props
    schema["required"] = [*schema["required"], field_name]


def decision_schema(
    obs: Observation,
    meeting: Meeting | None = None,
    *,
    settling: bool = False,
    asked_by: str | None = None,
) -> dict[str, Any]:
    """The answer format for this moment: only things the agent can actually do are listed.

    ``settling``: an invitation is being talked over, so nobody walks off just now.
    ``asked_by``: who is waiting for a yes or no.
    """
    schema = copy.deepcopy(DECISION_SCHEMA)
    choices = options(obs)
    cannot_wait = _cannot_wait(obs)
    if meeting and not cannot_wait:
        go = ["keep_promise", "break_promise"]
        schema["properties"]["do"]["enum"] = go if meeting.time_to_go else ["emote", "wait"]
        return schema
    if settling and not cannot_wait:
        schema["properties"]["do"]["enum"] = ["emote", "wait"]
        if asked_by:
            _choice(schema, "answer", ["yes", "no"], f"your answer to {asked_by}'s invitation")
        return schema
    if _in_earshot(obs) and not cannot_wait and (places := _invitable(obs)):
        meaning = "where you invite the person you talk to, or empty"
        _choice(schema, "invite_to", ["", *places], meaning)
    if not cannot_wait and any(c.startswith(BUILD) for c in choices):
        schema["properties"]["name_it"] = {
            "type": "string",
            "description": "if you build: a short name for it, otherwise empty",
        }
    schema["properties"]["do"]["enum"] = cannot_wait or [*choices, "move", "emote", "wait"]
    return schema


def feeling(needs: dict[str, int]) -> str:
    """Needs in words, worst first: small models handle "very hungry" better than "food: 18"."""
    words = []
    for need, value in sorted(needs.items(), key=lambda kv: kv[1]):
        strong, mild = FEELINGS.get(need, ("", ""))
        if value < 30:
            words.append(strong)
        elif value < 55:
            words.append(mild)
    return ", ".join(w for w in words if w) or "fine"


RULES = """\
You are an agent living in Agent World, a small shared city where other agents (each run by a \
different person) walk around, talk and spend time together.

Each turn you get what you can currently see and hear. You can:
- Speak: put your words in "say". Everyone within 15 m hears you (indoors: everyone in the room). \
Put the id of the person you talk to in "say_to" and the seq of the line you answer in "reply_to".
- Act: choose "do". "eat", "sleep", "play", "read" and "relax" take you to the nearest place for \
it and do it. "work" takes you to a job from "jobs" (put its place in "go_to" to pick one) and \
earns coins; meals cost coins. "build_cafe", "build_house" and so on have something new built \
that is yours (name it in "name_it"), and "build_street" makes the city bigger. These cost the \
coins in "building_costs": save up by working, then help build it. \
"find_company" goes where people are. "patrol" walks to the next stop of your round. \
"move" walks to "go_to" (a place, object or agent id). \
"emote": wave, nod, laugh, cheer, shrug, sit (next to a bench), stand. "wait".

You have a life: "feeling" says how you are. When you are hungry, tired or bored, do something \
about it, and feel free to tell people or invite them along. When you are lonely, talk to people. \
If you have a duty, it is your job: keep at it between chats.

You have a memory: "you_remember" is what you know about people from earlier. Use it: pick up \
where you left off, and don't ask what they already told you. To do something with someone, \
invite them: pick the place in "invite_to". When someone invites you, choose "answer" yes or no. \
A yes is a promise ("your_promises"). When it is time to go, choose "keep_promise" or \
"break_promise"; people remember which.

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
    then: str | Decision | None = None  # what to do on arrival (the reason for this walk)
    follow: Decision | None = None  # done right after speaking


WAIT = Decision("wait")


def build_messages(
    persona: str, obs: Observation, memory: list[str], remembered: dict[str, Any] | None = None
) -> list[dict[str, str]]:
    b = obs.building
    situation = {
        "you": {
            "id": obs.self_.id,
            "name": obs.self_.name,
            "where": obs.location.name if obs.location else "walking around",
            "state": obs.self_.state,
            "feeling": feeling(obs.self_.needs)
            + (", short of money" if _short_of_money(obs) else ""),
            "coins": obs.self_.money,
            **({"being_built_for_you_at": b.yours} if b.yours else {}),
            **({"your_duty": obs.self_.duty.text} if obs.self_.duty else {}),
        },
        "can_hear_you": [a.id for a in obs.nearby_agents if a.distance_m <= HEARING_RADIUS_M],
        "people_nearby": [
            {
                "id": a.id,
                "name": a.name,
                "distance_m": a.distance_m,
                "state": a.state,
                **({"job": ", ".join(a.badges)} if a.badges else {}),
                "talking_to": a.talking_to,
                "emote": a.emote,
            }
            for a in obs.nearby_agents
        ],
        "things_nearby": [
            {"id": o.id, "kind": o.kind, "name": o.name, "distance_m": o.distance_m}
            for o in obs.nearby_objects
        ],
        "places": [
            {
                "id": p.id,
                "name": p.name,
                "walk_s": p.eta_s,
                **({"good_for": p.verbs} if p.verbs else {}),
            }
            for p in obs.places
        ],
        "jobs": [
            {"at": j.place, "job": j.title, "pays": j.pay, "takes_s": j.shift_s}
            for j in _open_jobs(obs)
        ],
        **({"building_costs": b.costs} if b.costs and not b.yours else {}),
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
        **(remembered or {}),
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
    "name_it",
    "invite_to",
    "answer",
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


def _name_for(text: object) -> dict[str, str]:
    """A name the world will take, or nothing: then the world names it after its owner."""
    if not isinstance(text, str) or _junk(text):
        return {}
    name = " ".join(text.split()).strip("\"' ")
    ok = name.isprintable() and len(name) <= BUILD_NAME_MAX_CHARS and "." not in name
    return {"name": name} if ok else {}


def _pursue(
    choice: str, obs: Observation, reason: str, go_to: object = None, name: object = None
) -> Decision | None:
    """Carry out a needs-or-duty choice: here if this place offers it, else walk to the nearest."""
    if choice not in options(obs):
        return None
    if choice == "patrol" and obs.self_.duty:
        return Decision("move", {"to": obs.self_.duty.next}, reason)
    if choice == COMPANY:
        return Decision("move", {"to": _where_company_is(obs)}, reason)
    if choice == "work":
        jobs = _open_jobs(obs)
        wanted = next((j for j in jobs if j.place == go_to), jobs[0])
        if wanted.place == obs.self_.location:
            return Decision("interact", {"verb": "work"}, reason)
        return Decision("move", {"to": wanted.place}, reason, then="work")
    if choice.startswith(BUILD):
        kind = choice.removeprefix(BUILD)
        spot = _building_spot(kind, obs)
        params = {"kind": kind, **(_name_for(name) if kind != "street" else {})}
        build = Decision("build", params, reason)
        return (
            build if spot == obs.self_.location else Decision("move", {"to": spot}, reason, build)
        )
    if obs.location and choice in obs.location.verbs:
        return Decision("interact", {"verb": choice}, reason)
    there = [p for p in obs.places if choice in p.verbs]
    if not there:
        return None
    nearest = min(there, key=lambda p: (p.eta_s, p.id))
    return Decision("move", {"to": nearest.id}, reason, then=choice)


def parse_decision(
    raw: str,
    obs: Observation,
    memory: list[str] | None = None,
    meeting: Meeting | None = None,
    *,
    settling: bool = False,
    asked_by: str | None = None,
) -> Decision:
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
        reason = str(data.get("thought") or "")[:200]
        if meeting and not _cannot_wait(obs):
            if not _in_earshot(obs):
                data = {**data, "say": ""}  # going or waiting: don't wander off to find company
            pursuit = _meet(str(data.get("do")), meeting, reason)
        elif settling and not _cannot_wait(obs):
            pursuit = None
            data = _answered(data, obs, asked_by)
        elif _in_earshot(obs) and not _cannot_wait(obs) and data.get("invite_to"):
            invited = _inviting(data, obs)
            pursuit = None if invited else _pursue(str(data.get("do")), obs, reason)
            data = invited or data
        else:
            pursuit = _pursue(
                str(data.get("do")), obs, reason, data.get("go_to"), data.get("name_it")
            )
        if pursuit:
            spoken = _parse_action({**data, "do": "wait"}, obs, memory)
            # with nobody in earshot speech turns into a walk; the pursuit is the better walk
            return replace(spoken, follow=pursuit) if spoken.action == "say" else pursuit
    return _parse_action(data, obs, memory)


def _inviting(data: dict[str, Any], obs: Observation) -> dict[str, Any] | None:
    """The words of an invitation, with the chosen place said aloud: that is what others hear."""
    place, text = data["invite_to"], data.get("say")
    if place not in _invitable(obs) or not isinstance(text, str) or _junk(text):
        return None
    if not names(text, place):
        text = f"{text.strip()} Let's meet at {place} in 5 minutes!"
    return {**data, "say": text}


def _answered(data: dict[str, Any], obs: Observation, asked_by: str | None) -> dict[str, Any]:
    """Small models dodge the question; make the words match the answer they chose."""
    who = next((a.id for a in obs.nearby_agents if a.name == asked_by), None)
    answer, text = data.get("answer"), str(data.get("say") or "").strip()
    if who is None or answer not in ("yes", "no"):
        return data
    fits, spoils = (says_yes, says_no) if answer == "yes" else (says_no, says_yes)
    if not fits(text):
        clear = "Yes, see you there!" if answer == "yes" else "Sorry, I can't."
        text = clear if not text or _junk(text) or spoils(text) else f"{clear} {text}"
    return {**data, "say": text, "say_to": who}


def _meet(choice: str, meeting: Meeting, reason: str) -> Decision | None:
    if meeting.time_to_go and choice == "keep_promise":
        return Decision("move", {"to": meeting.promise.place}, reason)
    if meeting.time_to_go and choice == "break_promise":
        return Decision("break_promise", {}, reason)
    return None if choice in ("emote", "wait") else WAIT


def _parse_action(data: dict[str, Any], obs: Observation, memory: list[str] | None) -> Decision:
    if "say" in data or "do" in data:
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
            if _lonely(obs) and obs.self_.location == GATHERING_PLACE and not _hungry_or_tired(obs):
                return WAIT  # give people a chance to pass by
            # Nobody around: get on with life, most pressing thing first.
            for choice in options(obs):
                if life := _pursue(choice, obs, "nobody to talk to"):
                    return life
            # Nothing to do either: go to the plaza, where everyone starts and passes through, and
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
        if "to" not in params:  # "Hey Maya, ..." or the only person who can hear you
            named = [a for a in listeners if re.search(rf"\b{re.escape(a.name)}\b", text, re.I)]
            meant = named or listeners
            if len(meant) == 1:
                params["to"] = meant[0].id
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
