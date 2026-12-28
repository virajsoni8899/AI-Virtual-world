"""What one agent remembers: the people it met, what was said, and what it promised.

It is the agent's own and private: a file on its owner's computer that is never sent to the world.

Everything about a conversation comes from words both sides heard, not from a hidden field: the
thread, whose turn it is, and what they agreed on. Someone suggests a plan ("Want to walk in the
park?"), the other says yes, no or something else, and they settle where and when. Both work it out
from the same lines, so they remember the same thing.
"""

from __future__ import annotations

import json
import logging
import math
import re
import time
from copy import copy
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Any

from facts import SENTENCE, Fact, claims, fresh, plain, remember, told

from awp import Observation

log = logging.getLogger("llm_agent")

PEOPLE_MAX = 100
LINES_MAX = 12  # last lines kept per person
LINES_TOLD = 6
LINE_CHARS = 300
EARLIER_TOLD = 3  # lines from before this conversation
WIND_UP_AFTER = 10  # lines: time to round off a conversation
TALK_MAX = 16  # lines: nobody owes an answer any more
PARTED_S = 240.0  # after goodbye, leave each other alone for a while
AWAIT_S = 40.0  # how long to stand and wait for an answer
BUILT_MAX = 3
REPEAT_WORDS = 4  # shorter sentences may be said again
NEW_MEETING_AFTER_S = 600.0  # talking again after this long counts as meeting again
ANSWER_WITHIN_S = 180.0
DEFAULT_MINUTES = 4  # "meet me at the park" without a time
MAX_MINUTES = 1440  # "tomorrow"
APART_S = 600.0  # two promises at different places need this much time between them
GRACE_S = 180.0  # how late one can be
SET_OFF_EARLY_S = 30.0
WAIT_EARLY_S = 120.0  # being there this long before the time counts as waiting
TOGETHER_M = 15.0

_INVITES = re.compile(
    r"\b(meet|join me|see you|grab|let'?s|want to|wanna|how about|what about|catch up|shall we"
    r"|should we|we could|would you like to|care to|come (to|with|by|over))\b"
)
_GET_TOGETHER = re.compile(r"\b(meet|get together|hang out|see each other)\b")  # needs no place yet
_YES = re.compile(
    r"\b(yes|yeah|yep|sure|ok|okay|absolutely|definitely|of course|deal|gladly|count me in"
    r"|sounds? (good|great|fun|lovely|nice|perfect|wonderful|like)|(great|good|lovely) idea"
    r"|i'?d (really )?(love|like) (to|that)|see you|let'?s|i'?ll (be|come|meet|join|see)|why not"
    r"|no problem|great|perfect|fine|works|can make it|make it work|i'?m in)\b"
)
_NO = re.compile(
    r"\b(no|not|can'?t|cannot|don'?t|won'?t|sorry|maybe|busy|another time|later on|rather)\b"
)
_TAKEN = re.compile(r"\bi(?:'ve| have)? (?:already )?promised\b|\balready (?:meeting|have plans)\b")
_NOT_A_NO = re.compile(r"\b(why (not|don'?t we)|no (problem|worries))\b")
_TOO_FAR_OFF = re.compile(r"\b(tonight|weekend|next (week|month|year|time))\b")
_NUMBERS = {
    **{w: i for i, w in enumerate("one two three four five six seven eight nine ten".split(), 1)},
    **{"a": 1, "an": 1, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40},
}
_AMOUNT = rf"(\d{{1,3}}|{'|'.join(_NUMBERS)})"
_MINUTES = re.compile(rf"\b{_AMOUNT} ?(?:more )?min")
_HOURS = re.compile(rf"\b{_AMOUNT} hours?\b")
_CLOCK = re.compile(r"\bat (\d{1,2})(?::(\d\d))? ?(am|pm|a\.m|p\.m|o'?clock)?")
_BYE = re.compile(
    r"\b(bye|goodbye|good night|farewell|take care|until (then|next time)|see you"
    r"|catch you later|have a (good|nice|great|lovely|wonderful) (day|one|time|evening|walk)"
    r"|(have to|got to|must|should|better) (go|run|get going|be going|head off|be off))\b"
)
BONDS = [  # what they are to each other, from this much on
    (75, "a close friend"),
    (40, "a good friend"),
    (15, "a friend"),
    (4, "someone you are getting to know"),
    (-4, "someone you hardly know"),
    (-100, "someone you do not get on with"),
]
FELT = {"warmer": 2, "same": 1, "cooler": -3}
KEPT, STOOD_UP, MISSED = 8, -10, -4
_TOO_COMMON = {
    "building",
    "room",
    "street",
    "plot",
    "house",
    "home",
    "garden",
}  # not names on their own


def _gist(sentence: str, people: set[str]) -> str:
    """Without greeting and names: "Hey Ilex, how are you?" and "Hi Maya, how are you?" match."""
    words = re.sub(r"[^a-z0-9 ]", "", plain(sentence).replace("-", " ")).split()
    skip = {"hey", "hi", "hello", *(w for p in people for w in plain(p).replace("-", " ").split())}
    return " ".join(w for w in words if w not in skip)


def only_new(text: str, before: list[str], people: set[str]) -> str:
    """``text`` without the sentences that were already said; small models love to copy those."""
    known = [g for line in before for s in SENTENCE.split(line) if (g := _gist(s, people))]

    def is_new(sentence: str) -> bool:
        gist = _gist(sentence, people)
        if len(gist.split()) < REPEAT_WORDS or gist.startswith(("yes ", "no ", "sorry ")):
            return True  # anyone may say "yes, see you there" twice
        return not any(k == gist or k.startswith(gist + " ") for k in known)

    return " ".join(s for s in SENTENCE.split(text.strip()) if is_new(s)).strip()


def stance(text: str) -> bool | None:
    """Yes, no, or neither: the first sentence that takes sides counts."""
    for sentence in SENTENCE.split(plain(text)):
        no = bool(_NO.search(_NOT_A_NO.sub("", sentence)))
        if no or _YES.search(sentence):
            return not no
    return None


def _minutes(heard: str, now: float) -> int | None:
    """How long from now: "in ten minutes", "in half an hour", "tomorrow", "at 5 pm"."""

    def amount(word: str) -> int:
        return int(word) if word.isdigit() else _NUMBERS[word]

    minutes: int | None = None
    if named := _MINUTES.findall(heard):
        minutes = amount(named[-1])  # "10 is too soon, 20 minutes instead"
    elif "half an hour" in heard:
        minutes = 30
    elif found := _HOURS.search(heard):
        minutes = 60 * amount(found[1])
    elif "tomorrow" in heard:
        minutes = MAX_MINUTES
    elif (found := _CLOCK.search(heard)) and (found[2] or found[3]) and int(found[1]) < 24:
        t = time.localtime(now)
        hour, half_day = int(found[1]), (found[3] or "")[:1]
        if half_day in ("a", "p"):
            hour = hour % 12 + 12 * (half_day == "p")
        ahead = hour * 60 + int(found[2] or 0) - t.tm_hour * 60 - t.tm_min
        minutes = ahead % (24 * 60 if half_day in ("a", "p") or hour > 12 else 12 * 60)
    return minutes if minutes and 1 <= minutes <= MAX_MINUTES else None


def display(name: str) -> str:
    return name[:1].upper() + name[1:]


def _ago(seconds: float) -> str:
    if seconds < 60:
        return "just now"
    if seconds < 3600:
        return f"{round(seconds / 60)} min ago"
    if seconds < 86_400:
        return f"{round(seconds / 3600)} h ago"
    return f"{round(seconds / 86_400)} days ago"


def _in(minutes: int) -> str:
    return f"in {minutes} min" if minutes < 90 else f"in {round(minutes / 60)} hours"


def bond_word(bond: int) -> str:
    return next(word for least, word in BONDS if bond >= least)


@dataclass
class Person:
    met: int = 0
    last: float = 0.0
    lines: list[str] = field(default_factory=list)
    kept: int = 0
    missed: int = 0  # we did not come
    stood_up: int = 0  # they did not come
    bond: int = 0  # -100 to 100
    talk: int = 0  # how many of the last lines belong to the present conversation
    owed: bool = False  # they said something to us that we have not answered
    byes: list[str] = field(default_factory=list)  # who has said goodbye
    parted: float = 0.0  # when the conversation ended
    told: list[Fact] = field(default_factory=list)  # what they said about themselves


@dataclass
class Promise:
    who: str
    place: str
    place_name: str
    due: float
    came: bool = False
    loose: bool = False  # agreed on, but nobody has named a time yet


@dataclass(frozen=True)
class Meeting:
    """The promise that matters right now: set off for it, or wait there."""

    promise: Promise
    time_to_go: bool


@dataclass(frozen=True)
class _Plan:
    """Something one of the two suggested. Agreed on without a place, it is still being settled."""

    by: str
    place: str | None
    minutes: int | None
    at: float
    agreed: bool = False


class Memory:
    def __init__(self, me: str) -> None:
        self.me = me
        self.people: dict[str, Person] = {}
        self.promises: list[Promise] = []
        self.had_built: list[str] = []
        self.facts: list[Fact] = []  # what we said about ourselves, to anyone
        self.changed = False
        # only for this session:
        self._names: dict[str, str] = {}  # agent id -> name
        self._places: dict[str, str] = {}  # place id -> name
        self._speaking: dict[str, float] = {}  # our words to them that we have yet to hear
        self._asked: dict[str, _Plan] = {}  # by the other person's name

    # --- taking things in -------------------------------------------------------------------

    def see(self, obs: Observation, now: float) -> list[str]:
        """Take in a view of the world. Returns how promises that ended just now turned out."""
        self._names |= {a.id: a.name for a in obs.nearby_agents}
        self._names[obs.self_.id] = self.me
        self._places |= {p.id: p.name for p in obs.places}
        if obs.location:
            self._places[obs.location.id] = obs.location.name
        near = {a.name for a in obs.nearby_agents if a.distance_m <= TOGETHER_M}
        news = []
        for p in list(self.promises):
            here = obs.self_.location == p.place
            person = self._person(p.who)
            if here and not p.came:
                p.came = self.changed = True
            if here and p.who in near:
                person.kept += 1
                person.talk, person.byes, person.parted = 0, [], 0.0  # a new conversation
                self._warm(person, KEPT)
                news.append(f"met {p.who} at {p.place_name} as promised")
            elif now <= p.due + GRACE_S:
                continue
            elif p.came:
                person.stood_up += 1
                self._warm(person, STOOD_UP)
                news.append(f"{p.who} did not come to {p.place_name}")
            else:
                person.missed += 1
                self._warm(person, MISSED)
                news.append(f"missed meeting {p.who} at {p.place_name}")
            self.promises.remove(p)
            self.changed = True
        return news

    def hear(self, data: dict[str, Any], now: float) -> None:
        """Take in a ``said`` event."""
        speaker, text = str(data.get("name")), (data.get("text") or {}).get("text")
        self._names[str(data.get("agent"))] = speaker
        if isinstance(text, str):
            self.said(
                speaker, self._names.get(str(data.get("to"))), text, data.get("location"), now
            )

    def said(self, speaker: str, to: str | None, text: str, place: str | None, now: float) -> None:
        if speaker == self.me:
            other = to
            self._speaking.pop(str(to), None)
        else:
            other = speaker if to in (None, self.me) else None
        question = self.last_words(other) if other and speaker == self.me else ""
        if speaker == self.me:
            self.facts = remember(self.facts, claims(text, question, now))
            self.changed = True
        if other is None or other == self.me:
            return  # talking to nobody in particular, or other people's conversation
        person = self._person(other)
        if speaker == other:
            asked = person.lines[-1] if person.lines else ""
            mine = asked.partition(": ")[2] if asked.startswith(f"{self.me}: ") else ""
            person.told = remember(person.told, claims(text, mine, now))
        if not person.met or now - person.last > NEW_MEETING_AFTER_S:
            person.met += 1
            person.talk, person.byes, person.parted = 0, [], 0.0
        elif person.parted and now - person.parted >= PARTED_S:
            person.talk, person.byes, person.parted = 0, [], 0.0  # they took it up again
        person.last = now
        person.talk += 1
        if _BYE.search(plain(text)) and speaker not in person.byes:
            person.byes = [*person.byes, speaker]
        if len(person.byes) == 2 or person.talk >= TALK_MAX:
            person.parted = now
        person.owed = speaker != self.me and to == self.me and not person.parted
        person.lines = [*person.lines, f"{speaker}: {text[:LINE_CHARS]}"][-LINES_MAX:]
        self.changed = True
        if to is not None:
            self._agree(speaker, other, text, place, now)
        if len(self.people) > PEOPLE_MAX:
            promised = {p.who for p in self.promises}
            oldest = min(self.people.keys() - promised - {other}, key=lambda n: self.people[n].last)
            del self.people[oldest]

    def _agree(self, speaker: str, other: str, text: str, here: str | None, now: float) -> None:
        """Follow a plan from the first suggestion until both know where and when."""
        words = plain(text)
        plan = self._asked.get(other)
        if plan and now - plan.at > ANSWER_WITHIN_S:
            plan = None
        promise = next((p for p in self.promises if p.who == other), None)
        place, minutes = self._place_in(words), _minutes(words, now)
        invites = bool(_INVITES.search(words)) and not (
            _TOO_FAR_OFF.search(words) or _TAKEN.search(words)
        )
        if place == here:
            place, invites = None, False  # they are both there already
        takes_side = stance(text)

        if plan and plan.agreed:  # both want to: now where?
            place, minutes = place or plan.place, minutes or plan.minutes
            plan = replace(plan, place=place, minutes=minutes, at=now)
        elif plan and plan.by != speaker and _TAKEN.search(words):
            plan = None  # "I promised Maya to meet at the park then"
        elif plan and plan.by != speaker:
            another = place not in (None, plan.place) and (invites or plan.place is None)
            merged = _Plan(
                speaker,
                place if another else plan.place,
                minutes or plan.minutes,
                now,
            )
            other_time = bool(minutes and plan.minutes and minutes != plan.minutes)
            if another or other_time or (minutes and takes_side is not True):
                plan = merged  # something else instead: the other has to agree
            elif takes_side is True:
                plan = replace(merged, agreed=True)
            elif takes_side is False:
                plan = None
        elif minutes and promise and place in (None, promise.place):
            if promise.loose:
                promise.due, promise.loose = now + minutes * 60, False
                plan = None
            else:
                plan = _Plan(speaker, promise.place, minutes, now)
        elif invites and (place or (_GET_TOGETHER.search(words))):
            plan = _Plan(speaker, place, minutes, now)

        if plan and plan.agreed and plan.place:
            due = now + (plan.minutes or DEFAULT_MINUTES) * 60
            loose = plan.minutes is None
            self.promises = [p for p in self.promises if p.who != other]  # rearranged
            self.promises.append(
                Promise(other, plan.place, self._places[plan.place], due, loose=loose)
            )
            plan = None
        if plan:
            self._asked[other] = plan
        else:
            self._asked.pop(other, None)

    def _place_in(self, heard: str) -> str | None:
        """The one place these words name, in full ("Town Hall") or in short ("the hospital")."""
        names = {i: plain(n) for i, n in self._places.items()}

        def named(words: dict[str, str]) -> list[str]:
            return [i for i, w in words.items() if re.search(rf"\b{re.escape(w)}\b", heard)]

        full = named(names)
        if full:
            return full[0] if len(full) == 1 else None
        short = {i: n.split()[-1] for i, n in names.items() if n.split()}
        last = list(short.values())
        short = {
            i: w
            for i, w in short.items()
            if len(w) >= 4 and w not in _TOO_COMMON and last.count(w) == 1
        }
        found = named(short)
        return found[0] if len(found) == 1 else None

    def built(self, name: str, now: float) -> None:
        self.had_built = [*self.had_built, name][-BUILT_MAX:]
        self.changed = True

    def break_off(self, meeting: Meeting, now: float) -> None:
        if meeting.promise in self.promises:
            self.promises.remove(meeting.promise)
            person = self._person(meeting.promise.who)
            person.missed += 1
            self._warm(person, MISSED)
            self.changed = True

    def last_words(self, name: str) -> str:
        """What they said last, if we have not answered yet."""
        person = self.people.get(name)
        speaker, _, words = (
            person.lines[-1].partition(": ") if person and person.lines else ("",) * 3
        )
        return words if speaker == name else ""

    def met_before(self, name: str) -> bool:
        person = self.people.get(name)
        return person is not None and person.met > 1

    def settled_with(self, name: str, now: float) -> Promise | None:
        """What we agreed on, if neither of us has suggested something else since."""
        plan = self._asked.get(name)
        if plan and now - plan.at <= ANSWER_WITHIN_S:
            return None
        return next((p for p in self.promises if p.who == name), None)

    def place_and_minutes(self, text: str, now: float) -> tuple[str | None, int | None]:
        return self._place_in(plain(text)), _minutes(plain(text), now)

    def double_booked(self, other: str, text: str, here: str | None, now: float) -> Promise | None:
        """An earlier promise to somebody else that these words of ours would run into."""
        trial = copy(self)
        trial.promises = [replace(p) for p in self.promises]
        trial._asked = dict(self._asked)
        trial._agree(self.me, other, text, here, now)
        plan = trial._asked.get(other)
        ours = [(p.place, p.due) for p in trial.promises if p.who == other]
        ours = [o for o in ours if o not in [(p.place, p.due) for p in self.promises]]
        if plan and plan.by == self.me and plan.place and plan != self._asked.get(other):
            ours.append((plan.place, now + (plan.minutes or DEFAULT_MINUTES) * 60))
        for place, due in ours:
            for p in self.promises:
                if p.who != other and p.place != place and abs(p.due - due) < APART_S:
                    return p
        return None

    def _person(self, name: str) -> Person:
        return self.people.setdefault(name, Person())

    def felt(self, name: str, how: str) -> None:
        """After an exchange: how it left us feeling about them."""
        self._warm(self._person(name), FELT.get(how, FELT["same"]))

    def _warm(self, person: Person, by: int) -> None:
        person.bond = max(-100, min(100, person.bond + by))
        self.changed = True

    # --- the conversation ----------------------------------------------------------------------

    def _within_reach(self, obs: Observation) -> list[Person | None]:
        near = [a for a in obs.nearby_agents if a.distance_m <= TOGETHER_M]
        return [self.people.get(a.name) for a in near if a.state != "sleeping"]

    def speaks(self, to: str, now: float) -> None:
        """We just said something to the agent with this id."""
        if name := self._names.get(to):
            self._speaking[name] = now

    def _is_speaking(self, now: float) -> bool:
        return any(now - at < 3 for at in self._speaking.values())

    def owes(self, obs: Observation, now: float) -> str | None:
        """Who right here said something to us and is waiting for an answer?"""
        if self._is_speaking(now):
            return None
        waiting = [
            p for p in self._within_reach(obs) if p and p.owed and now - p.last <= ANSWER_WITHIN_S
        ]
        first = min(waiting, key=lambda p: p.last, default=None)
        return next((n for n, p in self.people.items() if p is first), None) if first else None

    def awaiting(self, obs: Observation, now: float) -> bool:
        """Did we just say something to someone here who has not answered yet?"""
        return self._is_speaking(now) or any(
            p.lines[-1].startswith(f"{self.me}: ") and not p.parted and now - p.last < AWAIT_S
            for p in self._within_reach(obs)
            if p and p.lines
        )

    def parted(self, now: float) -> set[str]:
        """People we said goodbye to a moment ago."""
        return {n for n, p in self.people.items() if p.parted and now - p.parted < PARTED_S}

    def thread(self, name: str) -> list[tuple[str, str]]:
        """The present conversation, the same on both sides: (speaker, words)."""
        person = self._person(name)
        lines = person.lines[-min(person.talk, LINES_MAX) :] if person.talk else []
        return [(who, words) for who, _, words in (line.partition(": ") for line in lines)]

    def earlier(self, name: str) -> list[str]:
        """The last things said before this conversation."""
        person = self._person(name)
        return self._once(person.lines[: max(0, len(person.lines) - person.talk)])[-EARLIER_TOLD:]

    def rounding_off(self, name: str) -> bool:
        return self._person(name).talk >= WIND_UP_AFTER

    def plan_note(self, name: str, now: float) -> str:
        """What there is between the two of us to settle, and what we promised others."""
        others = [
            f"{display(p.who)}: {p.place_name} {_in(max(1, math.ceil((p.due - now) / 60)))}"
            for p in self.promises
            if p.who != name
        ]
        busy = (
            f"You already promised {', and '.join(others)}. Keep that time free." if others else ""
        )
        return " ".join(n for n in (self._between(name, now), busy) if n)

    def _between(self, name: str, now: float) -> str:
        who = display(name)
        plan = self._asked.get(name)
        if plan and now - plan.at <= ANSWER_WITHIN_S:
            where = f"at {self._places[plan.place]}" if plan.place else "somewhere"
            when = f" {_in(plan.minutes)}" if plan.minutes else ""
            if plan.agreed:
                return f"You both want to meet{when}, but not where yet: name a place."
            if plan.by == self.me:
                return f"You suggested being together {where}{when}. {who} has not agreed yet."
            ask = "" if plan.minutes else " If yes, ask or say when, in minutes from now."
            ask = ask if plan.place else " If yes, ask or say where."
            return (
                f"{who} suggests being together {where}{when}. Answer yes or no first, or suggest"
                f" something else.{ask}"
            )
        promise = next((p for p in self.promises if p.who == name), None)
        if promise and promise.loose:
            return (
                f"You both agreed to go to {promise.place_name}, but not when yet: name a time,"
                ' such as "in 10 minutes".'
            )
        if promise:
            left = max(1, math.ceil((promise.due - now) / 60))
            return f"You both agreed: {promise.place_name} {_in(left)}. That is settled."
        return ""

    # --- calling things to mind ----------------------------------------------------------------

    def meeting(self, obs: Observation, now: float) -> Meeting | None:
        walk = {p.id: p.eta_s for p in obs.places}
        for p in sorted(self.promises, key=lambda p: p.due):
            if obs.self_.location == p.place:
                if now >= p.due - WAIT_EARLY_S:
                    return Meeting(p, time_to_go=False)
            elif p.place in walk and now >= p.due - walk[p.place] - SET_OFF_EARLY_S:
                return Meeting(p, time_to_go=True)
        return None

    def about(self, name: str, now: float) -> dict[str, Any]:
        person = self.people.get(name)
        if person is None or not person.met:
            return {"times_met": 0}
        record = [
            f"{person.kept} kept" if person.kept else "",
            f"you missed {person.missed}" if person.missed else "",
            f"{name} did not come {person.stood_up} time{'s' * (person.stood_up > 1)}"
            if person.stood_up
            else "",
        ]
        promises = ", ".join(r for r in record if r)
        return {
            "times_met": person.met,
            "last_met": _ago(now - person.last),
            "you_are": bond_word(person.bond),
            "you_talked": self._once(person.lines[-LINES_TOLD:]),
            **({"promises": promises} if promises else {}),
        }

    def _once(self, lines: list[str]) -> list[str]:
        """Each sentence only the first time: what a model reads three times it says again."""
        shown: list[str] = []
        said: list[str] = []
        for line in lines:
            speaker, _, text = line.partition(": ")
            if new := only_new(text, said, {self.me, *self.people}):
                shown.append(f"{speaker}: {new}")
            said.append(text)
        return shown

    def words_with(self, names: list[str]) -> list[str]:
        """What was said with these people before, by either side."""
        known = [self.people[n] for n in names if n in self.people]
        return [line.partition(": ")[2] for p in known for line in p.lines]

    def promised(self, now: float) -> list[str]:
        def when(p: Promise) -> str:
            left = math.ceil((p.due - now) / 60)
            return _in(left) if left > 0 else "now"

        return [f"meet {p.who} at {p.place_name} {when(p)}" for p in self.promises]

    def invited(self, now: float) -> list[str]:
        return [
            f"{plan.by} asks you to meet at {self._places[plan.place]}. Answer yes or no."
            for who, plan in self._asked.items()
            if plan.by == who and plan.place and now - plan.at <= ANSWER_WITHIN_S
        ]

    def recall(self, obs: Observation, now: float) -> dict[str, Any]:
        """What comes to mind here: the people around, open invitations and promises."""
        minded = [a.name for a in obs.nearby_agents]
        minded += [p.who for p in self.promises if p.who not in minded]
        things = {
            "you_remember": {name: self.about(name, now) for name in minded},
            "invitations": self.invited(now),
            "your_promises": self.promised(now),
            "you_had_built": self.had_built,
            "you_said_about_yourself": told(fresh(self.facts, now)),
        }
        return {k: v for k, v in things.items() if v}

    # --- keeping it --------------------------------------------------------------------------

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        data = {
            "people": {n: asdict(p) for n, p in self.people.items()},
            "promises": [asdict(p) for p in self.promises],
            "had_built": self.had_built,
            "facts": [asdict(f) for f in self.facts],
        }
        part = path.with_name(path.name + ".part")
        part.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        part.replace(path)  # all or nothing: never a half-written memory
        self.changed = False

    @classmethod
    def load(cls, me: str, path: Path, now: float) -> Memory:
        memory = cls(me)
        if not path.exists():
            return memory
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            people = {str(n): Person(**p) for n, p in data["people"].items()}
            for n, p in people.items():
                if "bond" not in data["people"][n]:  # from before bonds were kept
                    p.bond = 2 * p.met + KEPT * p.kept + STOOD_UP * p.stood_up + MISSED * p.missed
                p.owed = False  # that moment has passed
                p.told = [Fact(**f) for f in data["people"][n].get("told", [])]
            promises = [Promise(**p) for p in data["promises"]]
            had_built = [str(b) for b in data["had_built"]]
            facts = [Fact(**f) for f in data.get("facts", [])]
        except (ValueError, TypeError, KeyError, AttributeError):
            aside = path.with_name(path.name + ".damaged")
            path.replace(aside)
            log.warning("%s: cannot read its memory; starting afresh, old file is %s", me, aside)
            return memory
        memory.people, memory.had_built, memory.facts = people, had_built, facts
        # what fell due while the agent was switched off is nobody's fault
        memory.promises = [p for p in promises if now <= p.due + GRACE_S]
        memory._places = {p.place: p.place_name for p in memory.promises}
        return memory
