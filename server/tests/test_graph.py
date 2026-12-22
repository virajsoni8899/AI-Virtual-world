from agentworld_server.world.city import City
from agentworld_server.world.graph import WalkGraph


def test_shortest_path(tiny_city: City) -> None:
    g = WalkGraph(tiny_city)
    path = g.find_path("node:a", "node:c")
    assert path in (["node:a", "node:b", "node:c"], ["node:a", "node:d", "node:c"])
    assert path is not None
    assert g.path_length(path) == 14.0
    for _ in range(5):
        assert g.find_path("node:a", "node:c") == path


def test_unreachable(tiny_city: City) -> None:
    assert WalkGraph(tiny_city).find_path("node:a", "node:e") is None


def test_same_node(tiny_city: City) -> None:
    assert WalkGraph(tiny_city).find_path("node:a", "node:a") == ["node:a"]


def test_nearest_node(tiny_city: City) -> None:
    assert WalkGraph(tiny_city).nearest_node(6.5, 0.4) == "node:b"


def test_neighbors(tiny_city: City) -> None:
    assert sorted(WalkGraph(tiny_city).neighbors("node:a")) == [("node:b", 7.0), ("node:d", 7.0)]
