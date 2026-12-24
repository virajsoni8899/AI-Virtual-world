import copy
import math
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


# --- the shipped city: people walk only where people can walk ---------------------------------


def _segment_hits_rect(p, q, x0, x1, z0, z1) -> bool:  # type: ignore[no-untyped-def]
    """Liang-Barsky: does the open segment p-q pass through the rectangle's inside?"""
    t0, t1 = 0.0, 1.0
    for a, b, lo, hi in ((p[0], q[0], x0, x1), (p[1], q[1], z0, z1)):
        d = b - a
        if abs(d) < 1e-12:
            if a <= lo or a >= hi:
                return False
            continue
        ta, tb = sorted(((lo - a) / d, (hi - a) / d))
        t0, t1 = max(t0, ta), min(t1, tb)
    return t1 - t0 > 1e-9


def _pos(city, node):  # type: ignore[no-untyped-def]
    n = city.nodes[node]
    return n.x, n.z


def test_repo_city_is_a_big_city() -> None:
    city = load_city(REPO_CITY)
    assert city.raw["size_m"] >= 240
    assert len(city.buildings) >= 60
    assert len(city.places) >= 15


def _canal_x(z: float) -> float:
    return -4 * math.sin(z * 0.05)


def test_people_cross_the_canal_only_on_bridges() -> None:
    city = load_city(REPO_CITY)
    bridges = city.raw["land"]["bridges"]
    crossed = set()
    for a, b in city.edges:
        (x1, z1), (x2, z2) = _pos(city, a), _pos(city, b)
        for i in range(41):
            x, z = x1 + (x2 - x1) * i / 40, z1 + (z2 - z1) * i / 40
            if abs(x - _canal_x(z)) < 7:
                near = [k["z"] for k in bridges if abs(k["z"] - z) < 1.5]
                assert near, (a, b)
                crossed.add(near[0])
    assert len(crossed) == len(bridges) >= 4


def test_public_places_are_a_fair_walk_apart() -> None:
    city = load_city(REPO_CITY)
    g = WalkGraph(city)
    public = [p.anchor for p in city.places.values() if p.id.startswith("loc:")]
    walks = [d for a in public for n, d in g.distances({a: 0.0}).items() if n in public and n != a]
    assert sum(walks) / len(walks) <= 208


def test_people_go_through_walls_only_at_their_door() -> None:
    city = load_city(REPO_CITY)
    for a, b in city.edges:
        for bld in city.buildings:
            rect = (
                bld.x - bld.w / 2,
                bld.x + bld.w / 2,
                bld.z - bld.d / 2,
                bld.z + bld.d / 2,
            )
            if _segment_hits_rect(_pos(city, a), _pos(city, b), *rect):
                assert bld.place is not None, (a, b, bld.id)
                assert city.places[bld.place].anchor in (a, b), (a, b, bld.id)


def test_buildings_do_not_overlap_or_stand_in_water() -> None:
    city = load_city(REPO_CITY)
    bs = city.buildings
    for i, p in enumerate(bs):
        for q in bs[i + 1 :]:
            apart = abs(p.x - q.x) >= (p.w + q.w) / 2 or abs(p.z - q.z) >= (p.d + q.d) / 2
            assert apart, (p.id, q.id)
    for p in bs:
        assert abs(p.x - _canal_x(p.z)) - p.w / 2 > 7, p.id
        assert p.z + p.d / 2 < 28 + 9 * math.sin(p.x * 0.045), p.id


def test_whole_walk_network_is_connected() -> None:
    city = load_city(REPO_CITY)
    g = WalkGraph(city)
    start = city.places["loc:plaza"].anchor
    assert set(g.distances({start: 0.0})) == set(city.nodes)
