"""Answering someone who just spoke to us.

A small model that gets a conversation as one more field in a report about its life writes another
report ("I'm getting a bit peckish"). Given the same words as a real back-and-forth, it answers
them. So a reply is a question of its own: the thread, who the other is to us and what is still to
be settled between us; no places, prices or jobs. What to do next is decided after the talk.
"""

from __future__ import annotations

import json
import re
from typing import Any

from brain import Decision, feeling, is_junk
from facts import Fact, fresh, told
from memory import FELT, Memory, bond_word, display, only_new
from truth import clashes, correction, mend

from awp import SAY_MAX_CHARS, Observation

STRONG_NEED = 30  # below this it is worth mentioning unasked

HOW_TO_REPLY = """\
Reply to what {who} just said, and to that first: answer the question, return the greeting, react \
to the news or the idea. Then, if it fits, ask something back or add one thing of your own. \
Talk like a person: one or two short sentences. Stay true to what you both said before, and \
don't repeat it. Never say you are an AI. "it_felt" is "warmer" if {who} was kind or \
interested in you, "cooler" only if {who} was rude or let you down, otherwise "same". Answer \
with a single JSON object."""


# The form, not speech: "Warmer, glad to help". "Same, I'm tired" is real speech.
_FORM_WORD = re.compile(r"^\W*((warm(?:er|est)|cool(?:er|est))\s*[!.:,]|same\s*[!.:])\s*", re.I)


def reply_schema() -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "say": {"type": "string", "description": "the exact words you say out loud"},
            "it_felt": {"type": "string", "enum": list(FELT)},
        },
        "required": ["say", "it_felt"],
        "additionalProperties": False,
    }


def _character(persona: str) -> str:
    """The persona without a note to its owner, such as "Sample persona - replace"."""
    parts = [p for p in re.split(r"\n\s*\n", persona.strip()) if not p.startswith("Sample persona")]
    return "\n\n".join(parts) or persona.strip()


def _about_us(obs: Observation, life: Memory, other: str, now: float) -> str:
    who = display(other)
    them = life.about(other, now)
    met = f", met {them['times_met']} times" if them["times_met"] > 1 else ""
    where = f" You are both at {obs.location.name} right now." if obs.location else ""
    job = next((", ".join(a.badges) for a in obs.nearby_agents if a.name == other), "")
    said = f"You are {display(obs.self_.name)}, talking with {who}.{where} "
    said += f"{who} is {bond_word(life.people[other].bond)}{met}{f' ({job})' if job else ''}."
    if "promises" in them:
        said += f" Promises between you: {them['promises']}."
    return said


def _listed(title: str, facts: list[Fact], now: float) -> str:
    lines = told(fresh(facts, now))
    return "\n- ".join([title, *lines]) if lines else ""


def reply_messages(
    persona: str, obs: Observation, life: Memory, other: str, now: float, *, must_go: bool = False
) -> list[dict[str, str]]:
    who = display(other)
    earlier = life.earlier(other)
    needs = {k: v for k, v in obs.self_.needs.items() if k != "social"}
    how = feeling({k: v for k, v in needs.items() if v < STRONG_NEED})
    parts = [
        _character(persona),
        _about_us(obs, life, other, now),
        _listed(
            "Facts about you, as you told them before. They stay true: never go against them, but "
            "don't repeat them word for word:",
            life.facts,
            now,
        ),
        _listed(f"What {who} told you about themselves:", life.people[other].told, now),
        "Some time ago you said to each other:\n" + "\n".join(earlier) if earlier else "",
        f"If asked how you are: {how}." if how != "fine" else "You are feeling fine.",
        life.plan_note(other, now),
        HOW_TO_REPLY.format(who=who),
        f"You have to go now: after your reply, tell {who} so and say goodbye."
        if must_go
        else f"You have talked for a while: round it off kindly and say goodbye to {who}."
        if life.rounding_off(other)
        else "",
    ]
    turns: list[dict[str, str]] = []
    for speaker, words in life.thread(other):
        role = "assistant" if speaker == life.me else "user"
        if turns and turns[-1]["role"] == role:
            turns[-1]["content"] += f" {words}"
        else:
            turns.append({"role": role, "content": words})
    for t in turns:
        if t["role"] == "assistant":  # in the format we ask for
            t["content"] = json.dumps({"say": t["content"]}, ensure_ascii=False)
    if turns and turns[0]["role"] == "assistant":
        turns.insert(0, {"role": "user", "content": f"({who} looks at you.)"})
    return [{"role": "system", "content": "\n\n".join(p for p in parts if p)}, *turns]


def answer_from(
    raw: str, obs: Observation, life: Memory, other: str, now: float, *, final: bool = False
) -> Decision | str | None:
    """The reply as something to say. Otherwise ask again: nothing if it is of no use, or what is
    wrong with it if it contradicts what we know. The ``final`` try is mended instead."""
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return None
    text = data.get("say") if isinstance(data, dict) else None
    to = next((a.id for a in obs.nearby_agents if a.name == other), None)
    if not isinstance(text, str) or not text.strip() or is_junk(text) or to is None:
        return None
    text = _FORM_WORD.sub("", text)
    mine = [words for speaker, words in life.thread(other) if speaker == life.me]
    text = only_new(text, mine, {life.me, other})
    if text and (found := clashes(text, obs, life, other, now)):
        if not final:
            return correction(text, found)
        text = mend(text, found)
    if not text:
        return None
    life.felt(other, str(data.get("it_felt")))
    return Decision("say", {"text": text[:SAY_MAX_CHARS], "to": to}, f"answers {other}")
