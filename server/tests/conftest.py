import json
from pathlib import Path

import pytest

from agentworld_server.world.city import City, load_city

REPO = Path(__file__).resolve().parents[2]
REPO_CITY = REPO / "world" / "city.json"

# A(0,0) -7- B(7,0)
#   |          |
#   7          7
#   |          |
# D(0,7) -7- C(7,7)          E(30,30) isolated
TINY_CITY = {
    "version": 1,
    "size_m": 120,
    "nodes": [
        {"id": "node:a", "x": 0, "z": 0},
        {"id": "node:b", "x": 7, "z": 0},
        {"id": "node:c", "x": 7, "z": 7},
        {"id": "node:d", "x": 0, "z": 7},
        {"id": "node:e", "x": 30, "z": 30},
    ],
    "edges": [
        ["node:a", "node:b"],
        ["node:b", "node:c"],
        ["node:a", "node:d"],
        ["node:d", "node:c"],
    ],
    "places": [
        {
            "id": "loc:plaza",
            "name": "Plaza",
            "description": "Spawn.",
            "anchor": "node:a",
            "indoor": False,
        },
        {
            "id": "loc:a",
            "name": "Place A",
            "description": "A.",
            "anchor": "node:a",
            "indoor": False,
        },
        {
            "id": "loc:c",
            "name": "Place C",
            "description": "C.",
            "anchor": "node:c",
            "indoor": False,
        },
        {
            "id": "loc:b",
            "name": "Place B",
            "description": "B.",
            "anchor": "node:b",
            "indoor": False,
        },
        {
            "id": "loc:room",
            "name": "Room",
            "description": "An indoor room.",
            "anchor": "node:d",
            "indoor": True,
        },
        {
            "id": "loc:island",
            "name": "Island",
            "description": "Cut off.",
            "anchor": "node:e",
            "indoor": False,
        },
    ],
    "buildings": [],
    "objects": [
        {
            "id": "obj:board",
            "kind": "notice_board",
            "name": "Board",
            "node": "node:b",
            "verbs": ["read", "post"],
        },
        {
            "id": "obj:bench",
            "kind": "bench",
            "name": "Bench",
            "node": "node:c",
            "verbs": ["sit", "stand"],
        },
    ],
}


def write_city(tmp_path: Path, data: dict[str, object]) -> Path:
    p = tmp_path / "city.json"
    p.write_text(json.dumps(data), encoding="utf-8")
    return p


@pytest.fixture
def tiny_city_path(tmp_path: Path) -> Path:
    return write_city(tmp_path, TINY_CITY)


@pytest.fixture
def tiny_city(tiny_city_path: Path) -> City:
    return load_city(tiny_city_path)
