"""What residents need, and what they can do about it.

The world only keeps score: needs fall with time and rise with activities and conversation.
Nothing here makes an agent act; each agent's own mind decides what to do about its needs.
"""

import zlib
from dataclasses import dataclass
from typing import Final

NEEDS: Final = ("food", "energy", "fun", "social")
FULL: Final = 100.0
NEARLY_FULL: Final = 95.0  # above this there is nothing to gain from starting an activity
DECAY_PER_MIN: Final = {"food": 4.0, "energy": 3.0, "fun": 4.0, "social": 5.0}
STARTING_MONEY: Final = 20
WORK: Final = "work"  # the one activity that fills your purse instead of a need
WORK_TIRES_PER_MIN: Final = 6.0  # energy, on top of the normal decay
TALK_GAIN: Final = 6.0  # social, for the speaker and everyone who hears a line


@dataclass(frozen=True, slots=True)
class Verb:
    need: str
    per_s: float  # how fast the need fills
    state: str  # what others see you doing


VERBS: Final = {
    "eat": Verb("food", 2.5, "eating"),
    "sleep": Verb("energy", 1.0, "sleeping"),
    "play": Verb("fun", 1.5, "playing"),
    "read": Verb("fun", 1.0, "reading"),
    "relax": Verb("fun", 1.0, "relaxing"),
}
HOME_VERBS: Final = ("sleep",)


def starting_needs(agent_id: str) -> dict[str, float]:
    """50-85 each, different per agent so that the whole city is not hungry at once."""
    return {n: 50.0 + zlib.crc32(f"{agent_id}:{n}".encode()) % 36 for n in NEEDS}


def decay(needs: dict[str, float], seconds: float, spare: str | None = None) -> None:
    """Lower every need, except ``spare`` (the one being filled right now)."""
    for n in NEEDS:
        if n != spare:
            needs[n] = max(0.0, needs[n] - DECAY_PER_MIN[n] * seconds / 60)


def state_of(verb: str) -> str:
    return "working" if verb == WORK else VERBS[verb].state


def fill(needs: dict[str, float], need: str, amount: float) -> None:
    needs[need] = max(0.0, min(FULL, needs[need] + amount))
