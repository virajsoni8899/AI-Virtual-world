"""Agents build on empty plots and add new blocks to the city."""

import copy
import json
from pathlib import Path
from typing import Any

import pytest
from tiny_city import REPO_CITY

from agentworld_server.gateway.hub import Hub
from agentworld_server.persistence.memory import MemoryStore
from agentworld_server.world import growth
from agentworld_server.world.city import City, load_city, parse_city
from agentworld_server.world.graph import WalkGraph
from agentworld_server.world.growth import KINDS
from agentworld_server.world.sim import Intent, TickResult, World, WorldEvent

A = "agt_A"
B = "agt_B"
PLOT = "loc:plot_a"
HALL = "loc:townhall"


@pytest.fixture(scope="module")
def city_text() -> str:
    return REPO_CITY.read_text(encoding="utf-8")


@pytest.fixture
def city(city_text: str) -> City:
    return parse_city(json.loads(city_text))


class Sim:
    def __init__(self, city: City) -> None:
        self.w = World(city)
        self.n = 0

    def join(self, agent: str, name: str, at: str, money: int = 500) -> None:
        self.w.spawn(agent, name, at=at)
        self.w._agents[agent].money = money

    def act(self, agent: str, action: str, **params: Any) -> TickResult:
        self.n += 1
        self.w.submit(Intent(agent, f"i{self.n}", action, params))
        return self.w.step()

    def run_until(self, kind: str, limit_s: int = 400) -> list[WorldEvent]:
        seen: list[WorldEvent] = []
        for _ in range(limit_s * 10):
            seen += self.w.step().events
            if any(e.type == kind for e in seen):
                return seen
        raise AssertionError(f"no {kind!r} within {limit_s} s")

    def go(self, agent: str, to: str) -> None:
        assert self.act(agent, "move", to=to).acks[0].status == "accepted"
        while self.w.agent_state(agent).place != to:
            self.w.step()

    def labour(self, agent: str, place: str) -> list[WorldEvent]:
        """Go to the site and work shift after shift until the building stands."""
        if self.w.agent_state(agent).place != place:
            self.go(agent, place)
        seen: list[WorldEvent] = []
        for _ in range(9):
            self.w._agents[agent].needs["energy"] = 90.0
            assert self.act(agent, "interact", verb="work").acks[0].status == "accepted"
            for _ in range(700):
                events = self.w.step().events
                seen += events
                if any(e.type == "built" for e in seen):
                    return seen
                if any(e.type == "activity_ended" for e in events):
                    break
        raise AssertionError("never finished")

    def money(self, agent: str) -> int:
        money: int = self.w.observe(agent)["self"]["money"]
        return money


def test_a_cafe_goes_up_on_an_empty_plot(city: City) -> None:
    s = Sim(city)
    s.join(A, "Maya", PLOT)
    r = s.act(A, "build", kind="cafe", name="Maya's Corner")
    assert r.acks[0].status == "accepted"
    assert [e.type for e in r.events] == ["build_started", "money"]
    started = r.events[0].data
    assert (started["kind"], started["name"], started["place"]) == ("cafe", "Maya's Corner", PLOT)
    assert s.money(A) == 500 - KINDS["cafe"].cost

    s.join(B, "Theo", "loc:plaza")
    job = next(j for j in s.w.observe(B)["jobs"] if j["place"] == PLOT)
    assert (job["title"], job["open"]) == ("Builder", 2)
    events = s.labour(B, PLOT)
    assert s.money(B) == 500 + KINDS["cafe"].shifts * job["pay"]
    built = next(e for e in events if e.type == "built")
    assert (built.data["place"], built.data["name"]) == (PLOT, "Maya's Corner")

    # it is a real place now: people walk in, eat and work there, and Maya earns from it
    place = s.w.city.places[PLOT]
    assert place.name == "Maya's Corner" and place.indoor and place.verbs == ("eat",)
    s.go(B, PLOT)
    s.w._agents[B].needs["food"] = 20.0
    before = s.money(A)
    r = s.act(B, "interact", verb="eat")
    assert s.money(A) == before + place.price
    assert ("money", A, "sale") in [(e.type, e.actor_id, e.data.get("reason")) for e in r.events]
    assert any(j["place"] == PLOT and j["title"] == "Barista" for j in s.w.observe(B)["jobs"])
    assert PLOT not in s.w.observe(B)["building"]["plots"]


def test_both_builders_working_halves_the_time(city: City) -> None:
    s = Sim(city)
    s.join(A, "Maya", PLOT)
    s.join(B, "Theo", PLOT)
    s.act(A, "build", kind="house")
    s.act(A, "interact", verb="work")
    s.act(B, "interact", verb="work")
    events = s.run_until("built", 62)
    assert sum(e.type == "activity_ended" for e in events) == 2
    assert s.money(A) == 500 - KINDS["house"].cost + 12 and s.money(B) == 512


def test_a_house_becomes_its_owners_home(city: City) -> None:
    s = Sim(city)
    s.join(A, "Maya", PLOT)
    s.act(A, "build", kind="house")
    s.labour(A, PLOT)
    assert s.w.observe(A)["self"]["home"] == PLOT
    assert s.w.city.places[PLOT].name == "Maya's House"
    s.go(A, PLOT)
    assert s.w.observe(A)["location"]["verbs"] == ["sleep"]
    s.join(B, "Theo", PLOT)
    assert s.w.observe(B)["location"]["verbs"] == []


def test_no_building_without_a_plot_money_or_a_proper_name(city: City) -> None:
    s = Sim(city)
    s.join(A, "Maya", "loc:plaza")
    s.join(B, "Theo", PLOT, money=5)

    def code(agent: str, **params: Any) -> str | None:
        r = s.act(agent, "build", **params)
        assert r.events == []
        return r.acks[0].code

    assert code(A, kind="cafe") == "OUT_OF_RANGE"
    assert code(A, kind="street") == "OUT_OF_RANGE"  # that is decided at Town Hall
    assert code(B, kind="cafe") == "NOT_ENOUGH_MONEY"
    s.w._agents[B].money = 500
    assert code(B, kind="castle") == "INVALID_PARAMS"
    assert code(B, kind="cafe", name="x" * 31) == "INVALID_PARAMS"
    assert code(B, kind="cafe", name="  ") == "INVALID_PARAMS"
    assert code(B, kind="cafe", name="a\nb") == "INVALID_PARAMS"
    assert code(B, kind="cafe", name="visit evil.com") == "MODERATION_BLOCKED"
    assert s.act(B, "build", kind="garden").acks[0].status == "accepted"
    s.go(B, "loc:plot_b")
    assert code(B, kind="garden") == "BUSY"  # one at a time
    s.go(A, PLOT)
    assert code(A, kind="garden") == "OUT_OF_RANGE"  # taken


@pytest.mark.parametrize("side", ["n", "e", "w"])
def test_the_city_grows_onto_new_land(city: City, side: str) -> None:
    s = Sim(city)
    before = copy.deepcopy(city.raw)
    s.join(A, "Maya", HALL)
    r = s.act(A, "build", kind="street", side=side)
    assert r.acks[0].status == "accepted", r.acks[0].message
    spot = r.events[0].data["place"]
    s.join(B, "Theo", "loc:plaza")
    s.labour(B, spot)
    after = s.w.city.raw
    assert len(after["opened"]) == 1
    x, z = next((n["x"], n["z"]) for n in after["nodes"] if n["id"] == f"node:{spot[4:]}")
    assert {"n": z < -80, "w": x < -80, "e": x > 80}[side]
    # everyone can walk to the new plot, and someone can build on it
    s.go(B, spot)
    assert spot in s.w.observe(B)["building"]["plots"]
    assert s.act(B, "build", kind="garden").acks[0].status == "accepted"
    # nothing that stood before has moved
    old = {n["id"]: n for n in before["nodes"]}
    assert all(old[n["id"]] == n for n in after["nodes"] if n["id"] in old)


def _sound(city: City) -> None:
    """Every place can be reached, and no walkway is there twice."""
    reach = WalkGraph(city).distances({city.places["loc:plaza"].anchor: 0.0})
    assert all(p.anchor in reach for p in city.places.values())
    walks = [frozenset(e) for e in city.raw["edges"]]
    assert len(walks) == len(set(walks))


def test_it_can_grow_until_the_prepared_land_is_used_up(city: City) -> None:
    raw = city.raw
    total = len(raw["expansions"])
    assert total >= 12
    for n in range(total):
        grown = growth.start_street(raw, None, "Maya")
        assert grown is not None
        site = grown["sites"][0]
        assert site["place"] not in growth.plots(grown)
        raw = growth.finish(grown, site["id"])
        assert site["place"] in growth.plots(raw)
        assert len(raw["opened"]) == n + 1
        _sound(parse_city(raw))
    assert not growth.can_grow(raw)
    assert growth.start_street(raw, None, "Maya") is None


def test_two_builders_never_get_the_same_land(city: City) -> None:
    one = growth.start_street(city.raw, "w", "Maya")
    assert one is not None
    two = growth.start_street(one, "w", "Theo")
    assert two is not None
    a, b = two["sites"]
    assert a["expansion"] != b["expansion"] and a["x"] < 0 and b["x"] < 0


def test_a_street_without_room_is_refused_and_costs_nothing(city: City) -> None:
    s = Sim(city)
    s.join(A, "Maya", HALL)
    r = s.act(A, "build", kind="street", side="s")  # that way lies the sea
    assert (r.acks[0].status, r.acks[0].code) == ("rejected", "INVALID_PARAMS")
    raw = {**city.raw, "opened": [e["id"] for e in city.raw["expansions"]]}
    s = Sim(parse_city(raw))
    s.join(A, "Maya", HALL)
    assert "street" not in s.w.observe(A)["building"]["costs"]
    r = s.act(A, "build", kind="street")
    assert (r.acks[0].status, r.acks[0].code) == ("rejected", "INVALID_PARAMS")
    assert s.money(A) == 500


def test_every_kind_builds_a_sound_city(city: City) -> None:
    for kind in KINDS:
        if kind == "street":
            continue
        raw = growth.start_building(city.raw, PLOT, kind, "Thing", "Maya")
        raw = growth.finish(raw, raw["sites"][0]["id"])
        _sound(parse_city(raw))
        assert raw["sites"] == []


def test_growth_survives_being_saved_and_loaded(city: City) -> None:
    s = Sim(city)
    s.join(A, "Maya", PLOT)
    s.act(A, "build", kind="house")
    s.labour(A, PLOT)
    s.go(A, "loc:plot_b")
    s.act(A, "build", kind="garden")
    s.act(A, "interact", verb="work")
    for _ in range(300):
        s.w.step()
    again = World(parse_city(json.loads(json.dumps(s.w.city.raw))))
    again.spawn("agt_new_id", "Maya")
    view = again.observe("agt_new_id")
    assert view["self"]["home"] == PLOT  # same name, same house
    assert view["building"]["yours"] == "loc:plot_b"
    assert next(iter(again.sites().values())) == pytest.approx(0.5, abs=0.05)


async def test_the_hub_saves_the_city_when_it_changes(city: City, tmp_path: Path) -> None:
    saved = tmp_path / "state" / "city.json"
    hub = Hub(World(city), MemoryStore(), tick_s=0.1, save_path=saved)
    hub.world.spawn(A, "Maya", at=PLOT)
    await hub.tick_once()
    assert not saved.exists()
    hub.world.submit(Intent(A, "i1", "build", {"kind": "garden"}))
    await hub.tick_once()
    assert load_city(saved).raw["sites"][0]["kind"] == "garden"
