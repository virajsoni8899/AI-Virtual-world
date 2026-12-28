"""Before an agent speaks: do these words fit what it knows?

Plain rules, no model: what it said about itself before, whose sister Nora is, who stands in front
of it, whether they ever met, and what was agreed with whom. If something does not fit, the model
hears why and may try once more; after that the wrong part is left out.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

from facts import SENTENCE, borrowed, contradicts, plain
from memory import Memory, display

from awp import Observation

_GREETS = re.compile(
    r"^\W*(?:hi|hey|hello|thanks|thank you|bye|goodbye|sorry|welcome)[, ]+([\w-]+)"
)
_I_AM = re.compile(r"\b(?:i'm|i am|my name is) ([\w-]+)")
_STRANGERS = re.compile(
    r"\b(?:(?:nice|good|great|lovely|pleased) to (?:finally )?meet you|(?:never|haven't) met"
    r"|we just met|who are you)\b"
)
_OLD_FRIENDS = re.compile(
    r"\bold friends?\b|\bknown each other for\b|\bsee(?:ing)? you again\b|\b(?:i've )?missed you\b"
    r"|\blike old times\b"
)
_TOGETHER = re.compile(
    r"\b(?:see you|meet you|meet up|meet there|meet at|meeting at|settled|waiting for you"
    r"|catch you|i'll be (?:at|there))\b"
)
_ANOTHER_IDEA = re.compile(
    r"\?|\b(?:instead|how about|what about|rather|first|before|after|afterwards|another|maybe"
    r"|could|can't|not|sorry)\b"
)


@dataclass(frozen=True)
class Clash:
    sentence: str
    why: str
    instead: str = ""  # what is certainly true


def clashes(
    text: str, obs: Observation, life: Memory, other: str | None, now: float
) -> list[Clash]:
    if other:
        booked = life.double_booked(other, text, obs.self_.location, now)
        if booked:
            who, left = display(booked.who), max(1, math.ceil((booked.due - now) / 60))
            why = f"you already promised {who}: {booked.place_name} in {left} min"
            return [Clash(text, why, f"Sorry, I can't then. I already promised {who}.")]
    person = life.people.get(other or "")
    question = life.last_words(other) if other else ""
    near = {a.name for a in obs.nearby_agents}
    names = near | life.people.keys()
    found = []
    for i, sentence in enumerate(SENTENCE.split(text)):
        said = sentence
        for name in names:  # "reading with Maya" is no book title
            said = re.sub(rf"\b{re.escape(display(name))}\b", name.lower(), said)
        fact = contradicts(said, question if i == 0 else "", life.facts, now)
        if fact:
            before = f'you said before: "{fact.words}"'
            found.append(Clash(sentence, before, fact.words))
        elif person and (theirs := borrowed(sentence, life.facts, person.told)):
            why = f'it was {display(other or "")} who said: "{theirs.words}"'
            found.append(Clash(sentence, why))
        elif why := _wrong_person(plain(sentence), life, other, near, names):
            found.append(Clash(sentence, why))
        elif other and (why := _wrong_plan(sentence, life, other, now)):
            found.append(Clash(sentence, why))
    return found


def _wrong_person(
    sentence: str, life: Memory, other: str | None, near: set[str], names: set[str]
) -> str:
    known = {plain(n) for n in names - {life.me}}
    if (me := _I_AM.search(sentence)) and me[1] in known:
        return f"you are {display(life.me)}"
    if not other:
        return ""
    called = _GREETS.search(sentence)
    if called and called[1] in known - {plain(n) for n in near | {other}}:
        return f"you are talking with {display(other)}"
    before = life.met_before(other)
    if before and _STRANGERS.search(sentence):
        return f"you and {display(other)} have met before"
    if not before and _OLD_FRIENDS.search(sentence):
        return f"you and {display(other)} have only just met"
    return ""


def _wrong_plan(sentence: str, life: Memory, other: str, now: float) -> str:
    promise = life.settled_with(other, now)
    text = plain(sentence)
    if not promise or _ANOTHER_IDEA.search(text) or not _TOGETHER.search(text):
        return ""
    left = max(1, math.ceil((promise.due - now) / 60))
    place, minutes = life.place_and_minutes(sentence, now)
    late = minutes and not promise.loose and abs(minutes - left) > max(3, left / 4)
    if (place and place != promise.place) or late:
        when = "" if promise.loose else f" in {left} min"
        return f"you both agreed on {promise.place_name}{when}"
    return ""


def correction(text: str, found: list[Clash]) -> str:
    """What the model hears before its second try."""
    why = "; ".join(dict.fromkeys(c.why for c in found))
    return (
        f'You were about to say "{text}" That cannot be right: {why}. Reply again in other words'
        " that fit this."
    )


def mend(text: str, found: list[Clash]) -> str:
    """The words without what does not fit; if that was everything, what is certainly true."""
    wrong = {c.sentence for c in found}
    kept = [] if text in wrong else [s for s in SENTENCE.split(text) if s not in wrong]
    return " ".join(kept) or next((c.instead for c in found if c.instead), "")
