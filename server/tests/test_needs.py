"""Needs, homes, things to do at places, and duties that come with a role."""

import copy
from typing import Any

import pytest
from tiny_city import REPO_CITY, TINY_CITY

import awp
from agentworld_server.world.city import City, CityError, load_city, parse_city
from agentworld_server.world.growth import KINDS
from agentworld_server.world.needs import VERBS
from agentworld_server.world.sim import NAME_MAX_CHARS, Intent, TickResult, World, WorldEvent

A = "agt_A"
B = "agt_B"


def raw_city() -> dict[str, Any]:
    raw: dict[str, Any] = copy.deepcopy(TINY_CITY)
    for p in raw["places"]:
        if p["id"] == "loc:c":
            p["verbs"] = ["eat"]
    raw["homes"] = [
        {"id": "home:1", "name": "House 1", "anchor": "node:d"},
        {"id": "home:2", "name": "House 2", "anchor": "node:b"},
    ]
    raw["roles"] = {
        "police": {"title": "Police officer", "duty": "Patrol.", "beat": ["loc:b", "loc:c"]}
    }
    return raw


@pytest.fixture
def city() -> City:
    return parse_city(raw_city())


class Sim:
    def __init__(self, city: City) -> None:
        self.w = World(city)
        self.n = 0

    def act(self, agent: str, action: str, **params: Any) -> TickResult:
        self.n += 1
        self.w.submit(Intent(agent, f"i{self.n}", action, params))
        return self.w.step()

    def run(self, seconds: float) -> list[WorldEvent]:
        return [e for _ in range(round(seconds * 10)) for e in self.w.step().events]

    def needs(self, agent: str) -> dict[str, int]:
        needs: dict[str, int] = self.w.observe(agent)["self"]["needs"]
        return needs


def code(r: TickResult) -> str | None:
    return r.acks[0].code


def test_needs_fall_over_time_and_never_below_zero(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    before = s.needs(A)
    assert set(before) == {"food", "energy", "fun", "social"}
    assert all(40 <= v <= 90 for v in before.values())
    s.run(120)
    after = s.needs(A)
    assert all(after[k] < before[k] for k in before)
    s.run(3600)
    assert set(s.needs(A).values()) == {0}


def test_needs_wait_while_the_owner_is_away(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    before = s.needs(A)
    s.w.set_present(A, False)
    s.run(600)
    assert s.needs(A) == before


def test_eating_fills_food_then_ends(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:c")
    r = s.act(A, "interact", verb="eat")
    started = [e for e in r.events if e.type == "activity_started"]
    assert started[0].data["verb"] == "eat" and started[0].data["place"] == "loc:c"
    assert s.w.agent_state(A).activity == "eating"
    ended = [e for e in s.run(started[0].data["eta_s"] + 1) if e.type == "activity_ended"]
    assert [e.data["reason"] for e in ended] == ["done"]
    assert s.w.agent_state(A).activity == "idle"
    assert s.needs(A)["food"] >= 98
    assert code(s.act(A, "interact", verb="eat")) == "INVALID_PARAMS"  # already full


def test_only_what_the_place_offers(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    assert code(s.act(A, "interact", verb="eat")) == "OUT_OF_RANGE"
    assert code(s.act(A, "interact", verb="fly")) == "INVALID_PARAMS"
    assert code(s.act(A, "interact")) == "INVALID_PARAMS"
    s.act(A, "move", to="loc:c")
    assert code(s.act(A, "interact", verb="eat")) == "OUT_OF_RANGE"  # still walking


def test_walking_away_ends_the_activity(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:c")
    s.act(A, "interact", verb="eat")
    assert code(s.act(A, "interact", verb="eat")) == "BUSY"
    r = s.act(A, "move", to="loc:a")
    assert [e.type for e in r.events] == ["activity_ended", "move_started"]
    assert r.events[0].data["reason"] == "left"
    assert s.w.agent_state(A).activity == "walking"


def test_each_agent_has_its_own_home_to_sleep_in(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    s.w.spawn(B, "Ilex", at="loc:a")
    home_a, home_b = (s.w.observe(x)["self"]["home"] for x in (A, B))
    assert {home_a, home_b} == {"home:1", "home:2"}
    listed = {p["id"]: p for p in s.w.observe(A)["places"]}
    assert home_a in listed and home_b not in listed  # you only know your own address
    assert listed[home_a]["verbs"] == ["sleep"] and listed["loc:c"]["verbs"] == ["eat"]
    s.act(A, "move", to=home_a)
    s.run(20)
    assert s.w.observe(A)["location"]["verbs"] == ["sleep"]
    s.act(A, "interact", verb="sleep")
    assert s.w.agent_state(A).activity == "sleeping"
    assert code(s.act(A, "say", text="zzz")) == "BUSY"
    s.run(120)
    assert s.needs(A)["energy"] >= 90


def test_nobody_sleeps_in_someone_elses_home(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    s.w.spawn(B, "Ilex", at="loc:a")
    s.act(A, "move", to=s.w.observe(B)["self"]["home"])
    s.run(20)
    assert code(s.act(A, "interact", verb="sleep")) == "OUT_OF_RANGE"


def test_homes_are_shared_when_all_are_taken(city: City) -> None:
    s = Sim(city)
    for k in range(5):
        s.w.spawn(f"agt_{k}", f"N{k}", at="loc:a")
    assert all(s.w.observe(f"agt_{k}")["self"]["home"] for k in range(5))


def test_talking_with_someone_fills_social(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    alone = s.needs(A)["social"]
    s.act(A, "say", text="Hello?")
    assert s.needs(A)["social"] <= alone
    s.w.spawn(B, "Ilex", at="loc:a")
    a, b = s.needs(A)["social"], s.needs(B)["social"]
    s.act(A, "say", text="Hello!")
    assert s.needs(A)["social"] > a and s.needs(B)["social"] > b


def test_police_officer_walks_the_beat(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Sam", at="loc:a", role="police")
    s.w.spawn(B, "Ilex", at="loc:a")
    me = s.w.observe(A)["self"]
    assert me["role"] == "police"
    assert me["duty"] == {"text": "Patrol.", "next": "loc:b"}
    assert "role" not in s.w.observe(B)["self"] and "duty" not in s.w.observe(B)["self"]
    assert s.w.observe(B)["nearby_agents"][0]["badges"] == ["Police officer"]
    s.act(A, "move", to="loc:b")
    done = [e for e in s.run(10) if e.type == "patrolled"]
    assert done[0].data["place"] == "loc:b" and done[0].data["next"] == "loc:c"
    s.act(A, "move", to="loc:c")
    s.run(10)
    assert s.w.observe(A)["self"]["duty"]["next"] == "loc:b"  # round again


def test_viewer_snapshot_has_needs_role_and_activity(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Sam", at="loc:c", role="police")
    s.act(A, "interact", verb="eat")
    a = s.w.public_snapshot()["agents"][0]
    assert a["role"] == "police" and a["activity"] == "eating"
    assert s.w.public_needs()[A] == a["needs"]


def test_protocol_and_world_agree_on_verbs() -> None:
    assert set(awp.VERBS) == {*VERBS, "work"}
    assert awp.BUILD_KINDS == tuple(KINDS)
    assert awp.BUILD_NAME_MAX_CHARS == NAME_MAX_CHARS


def test_bad_verbs_homes_and_roles_are_refused() -> None:
    for change in (
        lambda c: c["places"][0].update(verbs=["fly"]),
        lambda c: c["homes"][0].update(anchor="node:nowhere"),
        lambda c: c["roles"]["police"].update(beat=["loc:nowhere"]),
        lambda c: c["roles"]["police"].update(beat=[]),
    ):
        raw = raw_city()
        change(raw)
        with pytest.raises(CityError):
            parse_city(raw)


def test_real_city_offers_every_need_and_enough_homes() -> None:
    city = load_city(REPO_CITY)
    verbs = {v for p in city.places.values() for v in p.verbs}
    assert {"eat", "sleep", "play", "read", "relax"} <= verbs
    assert len(city.homes) == 36
    assert len(city.roles["police"].beat) >= 5
