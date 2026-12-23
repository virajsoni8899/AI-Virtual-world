"""Load and validate ``world/city.json`` (format version 1)."""

import json
from collections.abc import Container
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .growth import SITE_PAY, SITE_SHIFT_S, SITE_SLOTS
from .needs import HOME_VERBS, VERBS
from .types import Building, Job, Node, Place, Role, WorldObject

DEFAULT_SIZE_M = 120.0


class CityError(ValueError):
    pass


@dataclass
class City:
    nodes: dict[str, Node]
    edges: list[tuple[str, str]]
    places: dict[str, Place]
    buildings: list[Building]
    objects: dict[str, WorldObject]
    raw: dict[str, Any] = field(repr=False)
    homes: tuple[str, ...] = ()  # ids of the places that are somebody's home
    roles: dict[str, Role] = field(default_factory=dict)
    jobs: dict[str, Job] = field(default_factory=dict)
    sites: dict[str, dict[str, Any]] = field(default_factory=dict)  # by the id of their job


def _check_prefix(kind: str, ident: str, prefix: str) -> None:
    if not isinstance(ident, str) or not ident.startswith(prefix) or len(ident) <= len(prefix):
        raise CityError(f"{kind} id {ident!r} must have prefix {prefix!r}")


def _check_coord(ident: str, x: float, z: float, half: float) -> None:
    if abs(x) > half or abs(z) > half:
        raise CityError(f"{ident} at ({x}, {z}) is outside the ±{half:g} m city")


def _check_roads(roads: dict[str, Any], walk_nodes: dict[str, Node], half: float) -> None:
    """Streets for cars. The world core only walks people, so this is checked, not modelled."""
    if float(roads["width"]) <= 0:
        raise CityError("road width must be positive")
    seen: set[str] = set()
    for n in roads["nodes"]:
        _check_prefix("road node", n["id"], "road:")
        _unique("road node", seen, n["id"])
        _check_coord(n["id"], float(n["x"]), float(n["z"]), half)
    for a, b in roads["edges"]:
        for ref in (a, b):
            if ref not in seen:
                raise CityError(f"road edge references missing node {ref!r}")
    for a, b in roads["crossings"]:
        for ref in (a, b):
            if ref not in walk_nodes:
                raise CityError(f"crossing references missing node {ref!r}")


def _whole(owner: str, what: str, value: Any, least: int) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or value < least:
        raise CityError(f"{owner}: {what} must be a whole number of at least {least}")
    return value


def _new(kind: str, seen: Container[str], ident: str) -> None:
    if ident in seen:
        raise CityError(f"duplicate {kind} id {ident!r}")


def _unique(kind: str, seen: set[str], ident: str) -> None:
    _new(kind, seen, ident)
    seen.add(ident)


def parse_city(raw: dict[str, Any]) -> City:
    if raw.get("version") != 1:
        raise CityError(f"unsupported city.json version {raw.get('version')!r}")
    try:
        half = float(raw.get("size_m", DEFAULT_SIZE_M)) / 2
        nodes: dict[str, Node] = {}
        for n in raw["nodes"]:
            _check_prefix("node", n["id"], "node:")
            _new("node", nodes, n["id"])
            _check_coord(n["id"], float(n["x"]), float(n["z"]), half)
            nodes[n["id"]] = Node(n["id"], float(n["x"]), float(n["z"]))

        def need_node(ref: str, owner: str) -> str:
            if ref not in nodes:
                raise CityError(f"{owner} references missing node {ref!r}")
            return ref

        edges: list[tuple[str, str]] = []
        for a, b in raw["edges"]:
            need_node(a, "edge")
            need_node(b, "edge")
            if a == b:
                raise CityError(f"edge loops on {a!r}")
            edges.append((a, b))

        places: dict[str, Place] = {}
        for p in raw["places"]:
            _check_prefix("place", p["id"], "loc:")
            _new("place", places, p["id"])
            verbs = tuple(p.get("verbs", ()))
            for v in verbs:
                if v not in VERBS:
                    raise CityError(f"{p['id']} offers unknown activity {v!r}")
            places[p["id"]] = Place(
                p["id"],
                p["name"],
                p["description"],
                need_node(p["anchor"], p["id"]),
                bool(p.get("indoor", False)),
                verbs,
                _whole(p["id"], "price", p.get("price", 0), least=0),
                p.get("owner"),
            )

        homes: list[str] = []
        for h in raw.get("homes", []):
            _check_prefix("home", h["id"], "home:")
            _new("home", places, h["id"])
            anchor = need_node(h["anchor"], h["id"])
            places[h["id"]] = Place(
                h["id"], h["name"], "A home in the city.", anchor, True, HOME_VERBS
            )
            homes.append(h["id"])

        roles: dict[str, Role] = {}
        for role_id, r in raw.get("roles", {}).items():
            beat = tuple(r["beat"])
            if not beat or any(stop not in places for stop in beat):
                raise CityError(f"role {role_id!r} needs a beat of existing places")
            pay = _whole(f"role {role_id}", "pay", r.get("pay", 0), least=0)
            roles[role_id] = Role(r["title"], r["duty"], beat, pay)

        jobs: dict[str, Job] = {}
        for j in raw.get("jobs", []):
            _check_prefix("job", j["id"], "job:")
            _new("job", jobs, j["id"])
            if j["place"] not in places:
                raise CityError(f"{j['id']} references missing place {j['place']!r}")
            if any(o.place == j["place"] for o in jobs.values()):
                raise CityError(f"{j['place']} already has a job")
            numbers = [_whole(j["id"], k, j[k], least=1) for k in ("pay", "shift_s", "slots")]
            jobs[j["id"]] = Job(j["id"], j["title"], j["place"], *numbers)

        sites: dict[str, dict[str, Any]] = {}
        for s in raw.get("sites", []):
            _check_prefix("site", s["id"], "site:")
            job_id = f"job:{s['id']}"
            _new("site", sites, job_id)
            if s["place"] not in places or any(o.place == s["place"] for o in jobs.values()):
                raise CityError(f"{s['id']} needs a place of its own, not {s['place']!r}")
            _whole(s["id"], "work_s", s["work_s"], least=1)
            _whole(s["id"], "done_s", s["done_s"], least=0)
            jobs[job_id] = Job(job_id, "Builder", s["place"], SITE_PAY, SITE_SHIFT_S, SITE_SLOTS)
            sites[job_id] = s

        buildings: list[Building] = []
        seen_b: set[str] = set()
        for b in raw.get("buildings", []):
            _check_prefix("building", b["id"], "bld:")
            _unique("building", seen_b, b["id"])
            if b.get("place") is not None and b["place"] not in places:
                raise CityError(f"{b['id']} references missing place {b['place']!r}")
            _check_coord(b["id"], float(b["x"]), float(b["z"]), half)
            buildings.append(
                Building(
                    b["id"],
                    b.get("place"),
                    float(b["x"]),
                    float(b["z"]),
                    float(b["w"]),
                    float(b["d"]),
                    float(b["h"]),
                )
            )

        objects: dict[str, WorldObject] = {}
        for o in raw.get("objects", []):
            _check_prefix("object", o["id"], "obj:")
            _new("object", objects, o["id"])
            objects[o["id"]] = WorldObject(
                o["id"], o["kind"], o["name"], need_node(o["node"], o["id"]), tuple(o["verbs"])
            )
        if raw.get("roads") is not None:
            _check_roads(raw["roads"], nodes, half)
    except (KeyError, TypeError, ValueError) as e:
        if isinstance(e, CityError):
            raise
        raise CityError(f"malformed city.json: {e!r}") from e

    return City(nodes, edges, places, buildings, objects, raw, tuple(homes), roles, jobs, sites)


def load_city(path: Path) -> City:
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise CityError(f"cannot read {path}: {e}") from e
    if not isinstance(raw, dict):
        raise CityError("city.json must be a JSON object")
    return parse_city(raw)
