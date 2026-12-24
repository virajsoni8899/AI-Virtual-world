"""Move a living city onto a new map: every place keeps its id, so homes, jobs, owners and the
agents' memories stay right, and what agents built stands on the same plots.

    uv run python scripts/move_city.py old.json new_map.json out.json

Stop the world server first; it keeps the city in memory and would write over the result.
"""

import copy
import json
import sys
from pathlib import Path
from typing import Any

from agentworld_server.world import growth
from agentworld_server.world.city import CityError, parse_city

Raw = dict[str, Any]


def _plot_of(raw: Raw, place: str) -> Raw | None:
    plots = (f for f in raw["features"] if f["kind"] == "plot")
    return next((f for f in plots if f.get("place") == place), None)


def _open_land(new: Raw, place: Raw, site: Raw | None) -> Raw:
    """Give a plot that an agent's street opened a piece of the new map's prepared land."""
    land = growth.start_street(new, None, "")
    if land is None:
        raise CityError(f"no land left on the new map for {place['id']}")
    marked = land["sites"][-1]
    fresh = marked["place"]
    if site is None:
        land = growth.finish(land, marked["id"])
    else:
        marked |= {k: site[k] for k in ("id", "owner", "work_s", "done_s")}
    text = json.dumps(land, ensure_ascii=False)
    # the piece of land takes over the id the place has always had
    old, now = fresh.removeprefix("loc:"), place["id"].removeprefix("loc:")
    moved: Raw = json.loads(text.replace(f'"loc:{old}"', f'"loc:{now}"'))
    names = {f"node:{old}": f"node:{now}"}
    for part in (moved, *moved["expansions"]):
        for n in part["nodes"]:
            n["id"] = names.get(n["id"], n["id"])
        part["edges"] = [[names.get(a, a), names.get(b, b)] for a, b in part["edges"]]
    for p in moved["places"]:
        p["anchor"] = names.get(p["anchor"], p["anchor"])
    return moved


def move(old: Raw, new: Raw) -> Raw:
    old, new = copy.deepcopy(old), copy.deepcopy(new)
    known = {p["id"] for p in new["places"]}
    sites = {s["place"]: s for s in old.get("sites", [])}
    # finished streets first: a street still being built must not take their land
    grown = sorted(
        (p for p in old["places"] if p["id"] not in known), key=lambda p: p["id"] in sites
    )
    for place in grown:
        site = sites.get(place["id"])
        new = _open_land(new, place, site if site and site["kind"] == "street" else None)
    for place in old["places"]:
        pid = place["id"]
        site = sites.get(pid)
        if _plot_of(new, pid) and _plot_of(old, pid) is None:
            new = growth.start_building(new, pid, _kind(old, place), place["name"], place["owner"])
            new = growth.finish(new, f"site:{pid.removeprefix('loc:')}")
        elif site and site["kind"] != "street":
            new = growth.start_building(new, pid, site["kind"], site["name"], site["owner"])
            new["sites"][-1] |= {k: site[k] for k in ("id", "work_s", "done_s")}
        kept = next(p for p in new["places"] if p["id"] == pid)
        for key in ("name", "description", "owner", "verbs", "price"):
            if key in place:
                kept[key] = place[key]
    new["jobs"] = old["jobs"]
    new["plot_count"] = old.get("plot_count", new["plot_count"])
    parse_city(new)
    return new


def _kind(old: Raw, place: Raw) -> str:
    """Which kind of building an agent put on a plot, told from what the city says about it."""
    text = place["description"]
    for kind, k in growth.KINDS.items():
        if text.startswith(k.description):
            return kind
    raise CityError(f"cannot tell what was built at {place['id']}: {text!r}")


if __name__ == "__main__":
    old_path, new_path, out_path = map(Path, sys.argv[1:4])
    result = move(
        json.loads(old_path.read_text(encoding="utf-8")),
        json.loads(new_path.read_text(encoding="utf-8")),
    )
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{out_path}: {len(result['places'])} places, {len(result['sites'])} being built")
