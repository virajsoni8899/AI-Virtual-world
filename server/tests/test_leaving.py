"""An agent its owner removes leaves the world, and can come back to what it had."""

from test_needs import raw_city

from agentworld_server.world.city import City, parse_city
from agentworld_server.world.sim import Intent, World


def test_leaving_tells_everyone_and_frees_the_spot(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn("agt_1", "Nova")
    w.spawn("agt_2", "Pixel")
    (*_, left) = w.leave("agt_1")
    assert (left.type, left.actor_id, left.data["name"]) == ("agent_left", "agt_1", "Nova")
    assert "agt_2" in left.audience
    assert left.public
    assert not w.has_agent("agt_1")
    assert [a["name"] for a in w.public_snapshot()["agents"]] == ["Pixel"]
    assert w.leave("agt_1") == []
    w.step()


def test_leaving_in_the_middle_of_something(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn("agt_1", "Nova")
    w.submit(Intent("agt_1", "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "move", {"to": "loc:a"}))
    w.step()
    w.submit(Intent("agt_1", "01JFB7Q2K8M3X9Z4C6V1N0P5RV", "wait", {}))
    w.leave("agt_1")
    assert w.step().acks[0].status == "rejected"


def test_coming_back_to_the_same_money_and_home() -> None:
    city = parse_city(raw_city())
    w = World(city)
    w.spawn("agt_1", "Nova")
    w._agents["agt_1"].money = 77
    home = w._agents["agt_1"].home
    w.leave("agt_1")
    for i in range(len(city.homes) - 1):  # newcomers do not get a home that is waiting
        w.spawn(f"agt_new{i}", f"New{i}")
        assert w._agents[f"agt_new{i}"].home != home
    w.spawn("agt_1", "Nova")
    assert w._agents["agt_1"].money == 77
    assert w._agents["agt_1"].home == home


def test_a_seat_is_free_again(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn("agt_1", "Nova")
    w._seats["obj:bench"] = "agt_1"
    w._agents["agt_1"].seat = "obj:bench"
    w.leave("agt_1")
    assert w._seats == {}
