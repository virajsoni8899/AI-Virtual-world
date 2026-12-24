"""How the city changes: new buildings on empty plots and new streets on prepared land.

Pure functions from one city document (the ``city.json`` format) to the next. The document stays
the whole truth, building sites included, so a grown city can be saved, loaded and validated
exactly like the one it started from.

``raw["expansions"]`` lists the pieces of land around the city that streets can still open, each
with the walkways that come with it; ``raw["opened"]`` lists those that belong to the city.
"""

import copy
import math
from dataclasses import dataclass
from typing import Any, Final

Raw = dict[str, Any]

SITE_PAY: Final = 12
SITE_SHIFT_S: Final = 60
SITE_SLOTS: Final = 2
SIDES: Final = ("n", "e", "s", "w")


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
        feature={"kind": "field", "w": 17, "d": 13},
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


def _by_id(items: list[Raw], ident: str) -> Raw:
    return next(i for i in items if i["id"] == ident)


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


# --- new streets ----------------------------------------------------------------------------------


def _free_land(raw: Raw, side: str | None) -> list[Raw]:
    """Land a street could open now, nearest the middle of the city first."""
    used = {*raw.get("opened", []), *(s.get("expansion") for s in raw.get("sites", []))}
    free = [
        e
        for e in raw.get("expansions", [])
        if e["id"] not in used and (side is None or e["side"] == side)
    ]
    return sorted(free, key=lambda e: (math.hypot(e["x"], e["z"]), e["id"]))


def can_grow(raw: Raw, side: str | None = None) -> bool:
    return bool(_free_land(raw, side))


def start_street(raw: Raw, side: str | None, owner: str) -> Raw | None:
    """Mark out new land, or None if there is no room on that side. Its builders gather on the
    street that is already there."""
    free = _free_land(raw, side)
    if not free:
        return None
    raw = copy.deepcopy(raw)
    land = free[0]
    place = f"loc:plot_{land['id'].removeprefix('exp:')}"
    raw["places"].append(
        {
            "id": place,
            "name": "Building site: new street",
            "description": f"{owner} is having a new street built here. Builders are wanted.",
            "anchor": land["gate"],
            "indoor": False,
        }
    )
    spot: Raw = {"expansion": land["id"], "x": land["x"], "z": land["z"]}
    _add_site(raw, "street", place, "New street", owner, **spot)
    return raw


def _finish_street(raw: Raw, site: Raw) -> None:
    land = _by_id(raw["expansions"], site["expansion"])
    raw["nodes"] += copy.deepcopy(land["nodes"])
    raw["edges"] += copy.deepcopy(land["edges"])
    raw.setdefault("opened", []).append(land["id"])
    raw["features"].append(
        {"kind": "plot", "x": land["x"], "z": land["z"], "w": 20, "d": 18, "place": site["place"]}
    )
    raw["plot_count"] = count = raw.get("plot_count", 0) + 1
    p = _by_id(raw["places"], site["place"])
    p["name"] = f"Empty Plot {chr(64 + count) if count <= 26 else count}"
    p["description"] = "An empty plot of land, ready for something new."
    p["anchor"] = f"node:{site['place'].removeprefix('loc:')}"


def finish(raw: Raw, site_id: str) -> Raw:
    raw = copy.deepcopy(raw)
    site = _by_id(raw["sites"], site_id)
    raw["sites"].remove(site)
    if site["kind"] == "street":
        _finish_street(raw, site)
    else:
        _finish_building(raw, site)
    return raw
