"""A living city moves onto a new map without anybody losing anything."""

import copy
import json
import sys
from typing import Any

import pytest
from tiny_city import REPO, REPO_CITY

from agentworld_server.world import growth
from agentworld_server.world.city import CityError, parse_city
from agentworld_server.world.graph import WalkGraph

sys.path.insert(0, str(REPO / "scripts"))
from move_city import move  # noqa: E402

Raw = dict[str, Any]


@pytest.fixture
def new() -> Raw:
    raw: Raw = json.loads(REPO_CITY.read_text(encoding="utf-8"))
    return raw


def renamed(raw: Raw, old: str, now: str) -> Raw:
    text = json.dumps(raw).replace(f"loc:{old}", f"loc:{now}").replace(f"node:{old}", f"node:{now}")
    result: Raw = json.loads(text)
    return result


@pytest.fixture
def old(new: Raw) -> Raw:
    """A city with a café, a half-built house, an open street and one still being built, whose
    plots have ids the new map has never heard of."""
    raw = growth.start_building(new, "loc:plot_a", "cafe", "The Copper Kettle", "Rosa")
    raw = growth.finish(raw, "site:plot_a")
    raw = growth.start_building(raw, "loc:plot_b", "house", "Finn's House", "Finn")
    raw["sites"][-1]["done_s"] = 60
    for owner, name in (("Rosa", "plot_-1_3"), ("Finn", "plot_9_9")):
        street = growth.start_street(raw, None, owner)
        assert street is not None
        site = street["sites"][-1]
        mark = site["place"].removeprefix("loc:")
        if owner == "Rosa":
            street = growth.finish(street, site["id"])
        else:
            site["done_s"] = 30
        raw = renamed(street, mark, name)
    return raw


def test_moving_keeps_what_people_built(old: Raw, new: Raw) -> None:
    before = copy.deepcopy((old, new))
    moved = move(old, new)
    assert (old, new) == before
    a = {p["id"]: p for p in old["places"]}
    b = {p["id"]: p for p in moved["places"]}
    assert a.keys() == b.keys()
    for pid, place in a.items():
        for key in ("name", "owner", "verbs", "price", "description"):
            assert place.get(key) == b[pid].get(key), (pid, key)
    assert moved["jobs"] == old["jobs"]
    assert moved["homes"] == old["homes"]
    left = {(s["place"], s["kind"], s["owner"], s["done_s"]) for s in old["sites"]}
    assert {(s["place"], s["kind"], s["owner"], s["done_s"]) for s in moved["sites"]} == left
    assert growth.plots(moved) == growth.plots(old)


def test_the_moved_city_is_sound_and_can_go_on_growing(old: Raw, new: Raw) -> None:
    moved = move(old, new)
    for site in list(moved["sites"]):
        moved = growth.finish(moved, site["id"])
    moved = growth.start_building(moved, "loc:plot_9_9", "shop", "Odds and Ends", "Finn")
    moved = growth.finish(moved, moved["sites"][0]["id"])
    city = parse_city(moved)
    reach = WalkGraph(city).distances({city.places["loc:plaza"].anchor: 0.0})
    assert all(p.anchor in reach for p in city.places.values())


def test_moving_says_when_there_is_too_little_land(old: Raw, new: Raw) -> None:
    new["expansions"] = []
    with pytest.raises(CityError, match="plot_"):
        move(old, new)
