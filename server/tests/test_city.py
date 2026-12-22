import copy
from pathlib import Path

import pytest
from tiny_city import REPO_CITY, TINY_CITY, write_city

from agentworld_server.world.city import CityError, load_city
from agentworld_server.world.graph import WalkGraph


def test_repo_city_loads() -> None:
    city = load_city(REPO_CITY)
    assert len(city.nodes) >= 30
    for place in ("loc:plaza", "loc:cafe", "loc:library", "loc:park"):
        assert place in city.places
    g = WalkGraph(city)
    start = city.places["loc:plaza"].anchor
    for place in city.places.values():
        assert g.find_path(start, place.anchor) is not None, place.id
    for obj in city.objects.values():
        assert g.find_path(start, obj.node) is not None, obj.id


def test_rejects_dangling_edge(tmp_path: Path) -> None:
    data = copy.deepcopy(TINY_CITY)
    data["edges"].append(["node:a", "node:zzz"])  # type: ignore[attr-defined]
    with pytest.raises(CityError, match="node:zzz"):
        load_city(write_city(tmp_path, data))


def test_rejects_out_of_bounds(tmp_path: Path) -> None:
    data = copy.deepcopy(TINY_CITY)
    data["nodes"][0]["x"] = 61  # type: ignore[index]
    with pytest.raises(CityError, match="outside"):
        load_city(write_city(tmp_path, data))


def test_rejects_bad_prefix(tmp_path: Path) -> None:
    data = copy.deepcopy(TINY_CITY)
    data["places"][0]["id"] = "plaza"  # type: ignore[index]
    with pytest.raises(CityError, match="prefix"):
        load_city(write_city(tmp_path, data))


def test_rejects_duplicate_ids(tmp_path: Path) -> None:
    data = copy.deepcopy(TINY_CITY)
    data["nodes"].append({"id": "node:a", "x": 1, "z": 1})  # type: ignore[attr-defined]
    with pytest.raises(CityError, match="duplicate"):
        load_city(write_city(tmp_path, data))
