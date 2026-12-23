"""Typed parameters for AWP actions. ``act.params`` stays a dict on the wire."""

from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

EMOTE_KINDS: Final = ("wave", "nod", "laugh", "cheer", "shrug", "sit", "stand")
SAY_MAX_CHARS: Final = 500
VERBS: Final = ("eat", "sleep", "play", "read", "relax", "work")

BUILD_KINDS: Final = (
    "garden",
    "playground",
    "house",
    "shop",
    "reading_room",
    "cafe",
    "street",
)
BUILD_NAME_MAX_CHARS: Final = 30

EmoteKind = Literal["wave", "nod", "laugh", "cheer", "shrug", "sit", "stand"]


class SayParams(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(min_length=1, max_length=SAY_MAX_CHARS)
    to: str | None = None
    reply_to: int | None = None


class EmoteParams(BaseModel):
    model_config = ConfigDict(extra="ignore")

    kind: EmoteKind


class InteractParams(BaseModel):
    """Do something your current place offers (see ``verbs`` in the observation)."""

    model_config = ConfigDict(extra="ignore")

    verb: Literal["eat", "sleep", "play", "read", "relax", "work"]


class BuildParams(BaseModel):
    """Have something built on the empty plot you stand on, or (``street``, at Town Hall) add a
    new block to the city, on the given side of it if you name one."""

    model_config = ConfigDict(extra="ignore")

    kind: Literal["garden", "playground", "house", "shop", "reading_room", "cafe", "street"]
    name: str | None = Field(default=None, min_length=1, max_length=BUILD_NAME_MAX_CHARS)
    side: Literal["n", "e", "s", "w"] | None = None
