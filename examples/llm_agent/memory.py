"""What one agent remembers: the people it met, what was said, and what it promised.

It is the agent's own and private: a file on its owner's computer that is never sent to the world.

A promise comes from words anyone could hear, not from a hidden field: someone suggests a place
("Want to meet at the café in 5 minutes?") and the other says yes. Both of them work it out from the
same two lines, so they remember the same meeting.
"""

from __future__ import annotations

import json
import logging
import math
import re
import unicodedata
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from awp import Observation

log = logging.getLogger("llm_agent")

PEOPLE_MAX = 100
LINES_MAX = 6  # last lines kept per person
LINE_CHARS = 160
BUILT_MAX = 3
NEW_MEETING_AFTER_S = 600.0  # talking again after this long counts as meeting again
ANSWER_WITHIN_S = 120.0
DEFAULT_MINUTES = 4  # "meet me at the park" without a time
MAX_MINUTES = 20
GRACE_S = 180.0  # how late one can be
SET_OFF_EARLY_S = 30.0
WAIT_EARLY_S = 120.0  # being there this long before the time counts as waiting
TOGETHER_M = 15.0

_INVITES = re.compile(
    r"\b(meet|join me|see you|grab|let'?s|want to|wanna|how about|catch up|shall we|care to"
    r"|come (to|with|by|over))\b"
)
_YES = re.compile(
    r"\b(yes|yeah|yep|sure|ok|okay|absolutely|definitely|of course|deal|gladly|count me in"
    r"|sounds (good|great|fun|lovely|like)|(great|good|lovely) idea|i'?d (love|like) to|see you"
    r"|let'?s|i'?ll (be|come|meet|join|see)|why not|no problem)\b"
)
_NO = re.compile(r"\b(no|not|can'?t|cannot|don'?t|won'?t|sorry|maybe|busy|another time|later on)\b")
_NOT_A_NO = re.compile(r"\b(why not|no (problem|worries))\b")
_TOO_FAR_OFF = re.compile(r"\b(tomorrow|tonight|weekend|next \w+|hours?)\b")
_MINUTES = re.compile(r"\b(\d{1,3}) ?min")
_TOO_COMMON = {"building", "room", "street", "plot"}  # not names on their own


def _plain(text: str) -> str:
    """Lower case, straight apostrophes, no accents: "Café" and "cafe" are the same place."""
    text = unicodedata.normalize("NFKD", text.replace("\u2019", "'"))
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def says_yes(text: str) -> bool:
    return bool(_YES.search(_plain(text))) and not says_no(text)


def says_no(text: str) -> bool:
    return bool(_NO.search(_NOT_A_NO.sub("", _plain(text))))


def names(text: str, place: str) -> bool:
    return _plain(place) in _plain(text)


def _ago(seconds: float) -> str:
    if seconds < 60:
        return "just now"
    if seconds < 3600:
        return f"{round(seconds / 60)} min ago"
    if seconds < 86_400:
        return f"{round(seconds / 3600)} h ago"
    return f"{round(seconds / 86_400)} days ago"


@dataclass
class Person:
    met: int = 0
    last: float = 0.0
    lines: list[str] = field(default_factory=list)
    kept: int = 0
    missed: int = 0  # we did not come
    stood_up: int = 0  # they did not come


@dataclass
class Promise:
    who: str
    place: str
    place_name: str
    due: float
    came: bool = False


@dataclass(frozen=True)
class Meeting:
    """The promise that matters right now: set off for it, or wait there."""

    promise: Promise
    time_to_go: bool


@dataclass(frozen=True)
class _Plan:
    by: str
    place: str
    minutes: int
    at: float


class Memory:
    def __init__(self, me: str) -> None:
        self.me = me
        self.people: dict[str, Person] = {}
        self.promises: list[Promise] = []
        self.had_built: list[str] = []
        self.changed = False
        # only for this session:
        self._names: dict[str, str] = {}  # agent id -> name
        self._places: dict[str, str] = {}  # place id -> name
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
                news.append(f"met {p.who} at {p.place_name} as promised")
            elif now <= p.due + GRACE_S:
                continue
            elif p.came:
                person.stood_up += 1
                news.append(f"{p.who} did not come to {p.place_name}")
            else:
                person.missed += 1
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
        else:
            other = speaker if to in (None, self.me) else None
        if other is None or other == self.me:
            return  # talking to nobody in particular, or other people's conversation
        person = self._person(other)
        if not person.met or now - person.last > NEW_MEETING_AFTER_S:
            person.met += 1
        person.last = now
        person.lines = [*person.lines, f"{speaker}: {text[:LINE_CHARS]}"][-LINES_MAX:]
        self.changed = True
        if to is not None:
            self._agree(speaker, other, text, place, now)
        if len(self.people) > PEOPLE_MAX:
            promised = {p.who for p in self.promises}
            oldest = min(self.people.keys() - promised - {other}, key=lambda n: self.people[n].last)
            del self.people[oldest]

    def _agree(self, speaker: str, other: str, text: str, here: str | None, now: float) -> None:
        plan = self._plan_in(speaker, text, here, now)
        asked = self._asked.get(other)
        if asked and (asked.by == speaker or now - asked.at > ANSWER_WITHIN_S):
            asked = None
        if asked and says_yes(text) and (plan is None or plan.place == asked.place):
            del self._asked[other]
            due = now + asked.minutes * 60
            self.promises = [p for p in self.promises if p.who != other]  # rearranged
            self.promises.append(Promise(other, asked.place, self._places[asked.place], due))
        elif plan:
            self._asked[other] = plan
        elif asked and _NO.search(_plain(text)):
            del self._asked[other]

    def _plan_in(self, speaker: str, text: str, here: str | None, now: float) -> _Plan | None:
        plain = _plain(text)
        if not _INVITES.search(plain) or _TOO_FAR_OFF.search(plain):
            return None
        place = self._place_in(plain)
        if place is None or place == here:
            return None
        found = _MINUTES.search(plain)
        minutes = int(found[1]) if found else DEFAULT_MINUTES
        return _Plan(speaker, place, minutes, now) if 1 <= minutes <= MAX_MINUTES else None

    def _place_in(self, plain: str) -> str | None:
        """The one place these words name, in full ("Town Hall") or in short ("the hospital")."""
        names = {i: _plain(n) for i, n in self._places.items()}

        def named(words: dict[str, str]) -> list[str]:
            return [i for i, w in words.items() if re.search(rf"\b{re.escape(w)}\b", plain)]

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
            self._person(meeting.promise.who).missed += 1
            self.changed = True

    def _person(self, name: str) -> Person:
        return self.people.setdefault(name, Person())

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
            "you_talked": list(person.lines),
            **({"promises": promises} if promises else {}),
        }

    def promised(self, now: float) -> list[str]:
        def when(p: Promise) -> str:
            left = math.ceil((p.due - now) / 60)
            return f"in {left} min" if left > 0 else "now"

        return [f"meet {p.who} at {p.place_name} {when(p)}" for p in self.promises]

    def invited(self, now: float) -> list[str]:
        return [
            f"{plan.by} asks you to meet at {self._places[plan.place]}. Answer yes or no."
            for plan in self._asked.values()
            if plan.by != self.me and now - plan.at <= ANSWER_WITHIN_S
        ]

    def settling(self, obs: Observation, now: float) -> bool:
        """Is an invitation between us and someone right here still waiting for its answer?"""
        near = {a.name for a in obs.nearby_agents if a.distance_m <= TOGETHER_M}
        return any(
            who in near and now - plan.at <= ANSWER_WITHIN_S for who, plan in self._asked.items()
        )

    def asked_by(self, obs: Observation, now: float) -> str | None:
        """Who right here is waiting for our yes or no?"""
        near = {a.name for a in obs.nearby_agents if a.distance_m <= TOGETHER_M}
        waiting = [
            who
            for who, plan in self._asked.items()
            if plan.by == who and who in near and now - plan.at <= ANSWER_WITHIN_S
        ]
        return waiting[0] if waiting else None

    def recall(self, obs: Observation, now: float) -> dict[str, Any]:
        """What comes to mind here: the people around, open invitations and promises."""
        minded = [a.name for a in obs.nearby_agents]
        minded += [p.who for p in self.promises if p.who not in minded]
        things = {
            "you_remember": {name: self.about(name, now) for name in minded},
            "invitations": self.invited(now),
            "your_promises": self.promised(now),
            "you_had_built": self.had_built,
        }
        return {k: v for k, v in things.items() if v}

    # --- keeping it --------------------------------------------------------------------------

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        data = {
            "people": {n: asdict(p) for n, p in self.people.items()},
            "promises": [asdict(p) for p in self.promises],
            "had_built": self.had_built,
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
            promises = [Promise(**p) for p in data["promises"]]
            had_built = [str(b) for b in data["had_built"]]
        except (ValueError, TypeError, KeyError, AttributeError):
            aside = path.with_name(path.name + ".damaged")
            path.replace(aside)
            log.warning("%s: cannot read its memory; starting afresh, old file is %s", me, aside)
            return memory
        memory.people, memory.had_built = people, had_built
        # what fell due while the agent was switched off is nobody's fault
        memory.promises = [p for p in promises if now <= p.due + GRACE_S]
        memory._places = {p.place: p.place_name for p in memory.promises}
        return memory
