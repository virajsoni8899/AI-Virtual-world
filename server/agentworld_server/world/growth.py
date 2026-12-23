"""How the city changes: new buildings on empty plots and new blocks around the edge.

Pure functions from one city document (the ``city.json`` format) to the next. The document stays
the whole truth, building sites included, so a grown city can be saved, loaded and validated
exactly like the one it started from.

Blocks are cells of a square grid. Cell (i, j) lies between streets i and i + 1 (west to east)
and j and j + 1 (north to south); ``raw["blocks"]`` lists the cells that belong to the city.
"""

import copy
import math
from dataclasses import dataclass
from typing import Any, Final

Raw = dict[str, Any]
Cell = tuple[int, int]

PITCH: Final = 40.0  # metres from street to street
ORIGIN: Final = -140.0  # where street 0 runs
WALK: Final = 5.0  # pavement centre line, measured from the street centre line
MIN_CELL, MAX_CELL = -2, 8  # as far as the ground around the city is level
SITE_PAY: Final = 12
SITE_SHIFT_S: Final = 60
SITE_SLOTS: Final = 2
SIDES: Final = {"n": (0, -1), "e": (1, 0), "s": (0, 1), "w": (-1, 0)}


@dataclass(frozen=True, slots=True)
class Kind:
    """Something agents can build. The cost covers the materials and the builders' wages."""

    label: str
    description: str
    cost: int
    shifts: int  # full shifts of work until it is finished
    verbs: tuple[str, ...] = ()
    price: int = 0
    job: tuple[str, int, int, int] | None = None  # title, pay, shift_s, slots
    building: tuple[float, float, float, str] | None = None  # w, d, h, style
    feature: dict[str, Any] | None = None


KINDS: Final[dict[str, Kind]] = {
    "garden": Kind(
        "Garden",
        "A quiet garden with a pond.",
        cost=20,
        shifts=1,
        verbs=("relax",),
        feature={"kind": "pond", "scale": 1.8},
    ),
    "playground": Kind(
        "Playground",
        "A small pitch where anyone can play.",
        cost=36,
        shifts=2,
        verbs=("play",),
        feature={"kind": "field", "w": 20, "d": 14},
    ),
    "house": Kind(
        "House",
        "A private house.",
        cost=40,
        shifts=2,
        verbs=("sleep",),
        building=(14, 12, 6.5, "house"),
    ),
    "shop": Kind(
        "Shop",
        "A little shop with a striped awning.",
        cost=48,
        shifts=2,
        job=("Shopkeeper", 12, 60, 1),
        building=(16, 13, 7, "shop"),
    ),
    "reading_room": Kind(
        "Reading Room",
        "Shelves of books and good chairs.",
        cost=50,
        shifts=2,
        verbs=("read",),
        building=(18, 14, 8, "library"),
    ),
    "cafe": Kind(
        "Café",
        "A new café that smells of coffee.",
        cost=64,
        shifts=3,
        verbs=("eat",),
        price=7,
        job=("Barista", 11, 60, 1),
        building=(16, 13, 7, "cafe"),
    ),
    "street": Kind(
        "Street",
        "Road works: a new street and a new plot of land.",
        cost=44,
        shifts=2,
    ),
}


def _r2(v: float) -> float:
    return round(v, 2) + 0.0


def _line(k: int) -> float:
    return ORIGIN + PITCH * k


def _centre(cell: Cell) -> tuple[float, float]:
    return _line(cell[0]) + PITCH / 2, _line(cell[1]) + PITCH / 2


def _corner(i: int, j: int, sx: int, sz: int) -> str:
    return f"node:pv_{i}_{j}_{'n' if sz < 0 else 's'}{'w' if sx < 0 else 'e'}"


def _by_id(items: list[Raw], ident: str) -> Raw:
    return next(i for i in items if i["id"] == ident)


def _has(items: list[Raw], ident: str) -> bool:
    return any(i["id"] == ident for i in items)


def blocks(raw: Raw) -> set[Cell]:
    return {(b[0], b[1]) for b in raw.get("blocks", [])}


def plots(raw: Raw) -> list[str]:
    """Places where something can be built right now."""
    taken = {s["place"] for s in raw.get("sites", [])}
    return [
        f["place"]
        for f in raw.get("features", [])
        if f["kind"] == "plot" and "place" in f and f["place"] not in taken
    ]


# --- new buildings --------------------------------------------------------------------------------


def _add_site(raw: Raw, kind: str, place: str, name: str, owner: str, **more: Any) -> None:
    raw.setdefault("sites", []).append(
        {
            "id": f"site:{place.removeprefix('loc:')}",
            "kind": kind,
            "place": place,
            "name": name,
            "owner": owner,
            "work_s": KINDS[kind].shifts * SITE_SHIFT_S,
            "done_s": 0,
            **more,
        }
    )


def start_building(raw: Raw, place: str, kind: str, name: str, owner: str) -> Raw:
    raw = copy.deepcopy(raw)
    plot = next(f for f in raw["features"] if f["kind"] == "plot" and f.get("place") == place)
    more: Raw = {"x": plot["x"], "z": plot["z"]}
    shape = KINDS[kind].building
    if shape:
        more |= {"w": shape[0], "d": shape[1], "h": shape[2], "style": shape[3]}
    _add_site(raw, kind, place, name, owner, **more)
    p = _by_id(raw["places"], place)
    p["name"] = f"Building site: {name}"
    p["description"] = f"{owner} is having {name} built here. Builders are wanted."
    return raw


def _finish_building(raw: Raw, site: Raw) -> None:
    kind = KINDS[site["kind"]]
    pid = site["place"].removeprefix("loc:")
    x, z = site["x"], site["z"]
    raw["features"] = [f for f in raw["features"] if f.get("place") != site["place"]]
    p = _by_id(raw["places"], site["place"])
    p["name"] = site["name"]
    p["description"] = f"{kind.description} {site['owner']} had it built."
    p["owner"] = site["owner"]
    if kind.verbs:
        p["verbs"] = list(kind.verbs)
    if kind.price:
        p["price"] = kind.price
    if kind.job:
        title, pay, shift, slots = kind.job
        raw["jobs"].append(
            {
                "id": f"job:{pid}",
                "title": title,
                "place": site["place"],
                "pay": pay,
                "shift_s": shift,
                "slots": slots,
            }
        )
    if kind.feature:
        raw["features"].append({**kind.feature, "x": x, "z": z})
    if kind.building:
        w, d, h, style = kind.building
        door, inside = f"node:{pid}_door", f"node:{pid}_in"
        raw["nodes"] += [
            {"id": door, "x": x, "z": _r2(z + d / 2 + 0.7)},
            {"id": inside, "x": x, "z": z},
        ]
        raw["edges"] += [[p["anchor"], door], [door, inside]]
        p["anchor"], p["indoor"] = inside, True
        raw["buildings"].append(
            {
                "id": f"bld:{pid}",
                "place": site["place"],
                "x": x,
                "z": z,
                "w": w,
                "d": d,
                "h": h,
                "style": style,
                "front": "s",
            }
        )


# --- new blocks -----------------------------------------------------------------------------------


def next_cell(raw: Raw, side: str | None) -> Cell | None:
    """The free cell next to the city that is nearest its centre, on ``side`` of it if given."""
    have = blocks(raw)
    busy = {tuple(s["cell"]) for s in raw.get("sites", []) if "cell" in s}
    found = []
    for i, j in have:
        for dx, dz in SIDES.values():
            cell = (i + dx, j + dz)
            if cell in have or cell in busy:
                continue
            if not all(MIN_CELL <= c <= MAX_CELL for c in cell):
                continue
            x, z = _centre(cell)
            if side is not None:
                sx, sz = SIDES[side]
                if x * sx + z * sz < max(abs(x), abs(z)):
                    continue  # it lies more towards another side
            found.append((math.hypot(x, z), cell))
    return min(found)[1] if found else None


def _side_ends(cell: Cell, side: str) -> tuple[str, str]:
    """The two corners at the ends of the pavement along one side of a block."""
    i, j = cell
    return {
        "n": (_corner(i, j, 1, 1), _corner(i + 1, j, -1, 1)),
        "s": (_corner(i, j + 1, 1, -1), _corner(i + 1, j + 1, -1, -1)),
        "w": (_corner(i, j, 1, 1), _corner(i, j + 1, 1, -1)),
        "e": (_corner(i + 1, j, -1, 1), _corner(i + 1, j + 1, -1, -1)),
    }[side]


def _gate(raw: Raw, cell: Cell, side: str) -> str:
    """The middle of the pavement on one side of a new block, added if it is not there yet."""
    gate = f"node:gate_{cell[0]}_{cell[1]}_{side}0"
    if _has(raw["nodes"], gate):
        return gate
    a, b = _side_ends(cell, side)
    x, z = _centre(cell)
    dx, dz = SIDES[side]
    reach = PITCH / 2 - WALK
    raw["nodes"].append({"id": gate, "x": _r2(x + dx * reach), "z": _r2(z + dz * reach)})
    raw["edges"] = [e for e in raw["edges"] if set(e) != {a, b}] + [[a, gate], [gate, b]]
    return gate


def start_street(raw: Raw, cell: Cell, owner: str) -> Raw:
    """Mark out a new block. Its builders gather on the pavement that is already there."""
    raw = copy.deepcopy(raw)
    i, j = cell
    have = blocks(raw)
    side = next(s for s, (dx, dz) in SIDES.items() if (i + dx, j + dz) in have)
    place = f"loc:plot_{i}_{j}"
    raw["places"].append(
        {
            "id": place,
            "name": "Building site: new street",
            "description": f"{owner} is having a new street built here. Builders are wanted.",
            "anchor": _gate(raw, cell, side),
            "indoor": False,
        }
    )
    x, z = _centre(cell)
    _add_site(raw, "street", place, "New street", owner, cell=[i, j], x=x, z=z)
    return raw


def _junction(raw: Raw, i: int, j: int) -> None:
    ident = f"road:{i}_{j}"
    if _has(raw["roads"]["nodes"], ident):
        return
    x, z = _line(i), _line(j)
    raw["roads"]["nodes"].append({"id": ident, "x": x, "z": z})
    for sx in (-1, 1):
        for sz in (-1, 1):
            raw["nodes"].append(
                {"id": _corner(i, j, sx, sz), "x": _r2(x + sx * WALK), "z": _r2(z + sz * WALK)}
            )
    for s in (-1, 1):
        raw["edges"] += [
            [_corner(i, j, -1, s), _corner(i, j, 1, s)],
            [_corner(i, j, s, -1), _corner(i, j, s, 1)],
        ]


def _street(raw: Raw, a: Cell, b: Cell) -> None:
    """A street from junction ``a`` east or south to ``b``: road, pavements and two crossings."""
    ids = [f"road:{i}_{j}" for i, j in (a, b)]
    if any(set(e) == set(ids) for e in raw["roads"]["edges"]):
        return
    raw["roads"]["edges"].append(ids)
    east = a[1] == b[1]
    for s in (-1, 1):
        ends = (
            [_corner(*a, 1, s), _corner(*b, -1, s)]
            if east
            else [_corner(*a, s, 1), _corner(*b, s, -1)]
        )
        raw["edges"].append(ends)
    for junction, s in ((a, 1), (b, -1)):
        raw["roads"]["crossings"].append(
            [_corner(*junction, s, -1), _corner(*junction, s, 1)]
            if east
            else [_corner(*junction, -1, s), _corner(*junction, 1, s)]
        )


def _finish_street(raw: Raw, site: Raw) -> None:
    i, j = site["cell"]
    for di in (0, 1):
        for dj in (0, 1):
            _junction(raw, i + di, j + dj)
    _street(raw, (i, j), (i + 1, j))
    _street(raw, (i, j + 1), (i + 1, j + 1))
    _street(raw, (i, j), (i, j + 1))
    _street(raw, (i + 1, j), (i + 1, j + 1))
    raw["blocks"].append([i, j])

    x, z = site["x"], site["z"]
    node = f"node:{site['place'].removeprefix('loc:')}"
    raw["nodes"].append({"id": node, "x": x, "z": z + 11})
    gate = _gate(raw, (i, j), "s")
    raw["edges"].append([gate, node])
    raw["features"].append(
        {"kind": "plot", "x": x, "z": z, "w": 20, "d": 20, "place": site["place"]}
    )
    raw["plot_count"] = count = raw.get("plot_count", 0) + 1
    p = _by_id(raw["places"], site["place"])
    p["name"] = f"Empty Plot {chr(64 + count) if count <= 26 else count}"
    p["description"] = "An empty plot of land, ready for something new."
    p["anchor"] = node
    lines = [abs(v) for n in raw["roads"]["nodes"] for v in (n["x"], n["z"])]
    raw["size_m"] = max(raw["size_m"], 2 * (max(lines) + 10))


def finish(raw: Raw, site_id: str) -> Raw:
    raw = copy.deepcopy(raw)
    site = _by_id(raw["sites"], site_id)
    raw["sites"].remove(site)
    if site["kind"] == "street":
        _finish_street(raw, site)
    else:
        _finish_building(raw, site)
    return raw
