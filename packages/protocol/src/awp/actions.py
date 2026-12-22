"""Typed parameters for AWP actions. ``act.params`` stays a dict on the wire."""

from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

EMOTE_KINDS: Final = ("wave", "nod", "laugh", "cheer", "shrug", "sit", "stand")
SAY_MAX_CHARS: Final = 500

EmoteKind = Literal["wave", "nod", "laugh", "cheer", "shrug", "sit", "stand"]


class SayParams(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(min_length=1, max_length=SAY_MAX_CHARS)
    to: str | None = None
    reply_to: int | None = None


class EmoteParams(BaseModel):
    model_config = ConfigDict(extra="ignore")

    kind: EmoteKind
