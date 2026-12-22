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
