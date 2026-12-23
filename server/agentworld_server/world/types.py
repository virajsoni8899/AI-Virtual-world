from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Node:
    id: str
    x: float
    z: float


@dataclass(frozen=True, slots=True)
class Place:
    id: str
    name: str
    description: str
    anchor: str
    indoor: bool
    verbs: tuple[str, ...] = ()  # what you can do there
    price: int = 0  # what a meal costs there
    owner: str | None = None  # name of the agent who had it built


@dataclass(frozen=True, slots=True)
class Job:
    id: str
    title: str
    place: str
    pay: int  # for a full shift
    shift_s: int
    slots: int  # how many people can work at once


@dataclass(frozen=True, slots=True)
class Role:
    """A job some residents hold: its title, what it asks of them, and the round they walk."""

    title: str
    duty: str
    beat: tuple[str, ...]
    pay: int = 0  # for each stop on the round


@dataclass(frozen=True, slots=True)
class Building:
    id: str
    place: str | None
    x: float
    z: float
    w: float
    d: float
    h: float


@dataclass(frozen=True, slots=True)
class WorldObject:
    id: str
    kind: str
    name: str
    node: str
    verbs: tuple[str, ...]
