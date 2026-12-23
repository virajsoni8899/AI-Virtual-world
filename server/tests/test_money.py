"""Money: meals cost, jobs and patrols pay."""

import copy
from typing import Any

import pytest
from tiny_city import REPO_CITY, TINY_CITY

from agentworld_server.world.city import City, CityError, load_city, parse_city
from agentworld_server.world.needs import STARTING_MONEY
from agentworld_server.world.sim import Intent, TickResult, World, WorldEvent

A = "agt_A"
B = "agt_B"


def raw_city() -> dict[str, Any]:
    raw: dict[str, Any] = copy.deepcopy(TINY_CITY)
    for p in raw["places"]:
        if p["id"] == "loc:c":
            p.update(verbs=["eat"], price=8)
    raw["jobs"] = [
        {
            "id": "job:b",
            "title": "Shop helper",
            "place": "loc:b",
            "pay": 12,
            "shift_s": 60,
            "slots": 1,
        }
    ]
    raw["roles"] = {
        "police": {"title": "Police officer", "duty": "Patrol.", "beat": ["loc:b"], "pay": 3}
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

    def money(self, agent: str) -> int:
        money: int = self.w.observe(agent)["self"]["money"]
        return money


def test_a_full_shift_pays(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:b")
    assert s.money(A) == STARTING_MONEY
    r = s.act(A, "interact", verb="work")
    start = next(e for e in r.events if e.type == "activity_started")
    assert (start.data["job"], start.data["eta_s"]) == ("job:b", 60)
    assert s.w.agent_state(A).activity == "working"
    events = s.run(61)
    assert [e.type for e in events] == ["activity_ended", "money"]
    assert events[1].data["amount"] == 12 and events[1].data["reason"] == "work"
    assert events[1].personal == {A: {"balance": STARTING_MONEY + 12}}  # nobody else's business
    assert "balance" not in events[1].data
    assert s.money(A) == STARTING_MONEY + 12


def test_leaving_early_pays_for_the_time_worked(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:b")
    s.act(A, "interact", verb="work")
    s.run(30)
    r = s.act(A, "move", to="loc:c")
    assert [e.type for e in r.events] == ["activity_ended", "money", "move_started"]
    assert s.money(A) == STARTING_MONEY + 6


def test_quitting_at_once_pays_nothing(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:b")
    s.act(A, "interact", verb="work")
    r = s.act(A, "stop")
    assert "money" not in [e.type for e in r.events]
    assert s.money(A) == STARTING_MONEY


def test_working_is_tiring(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:b")
    s.w.spawn(B, "Ilex", at="loc:c")
    tired = {x: s.w.observe(x)["self"]["needs"]["energy"] for x in (A, B)}
    s.act(A, "interact", verb="work")
    s.run(60)
    lost = {x: tired[x] - s.w.observe(x)["self"]["needs"]["energy"] for x in (A, B)}
    assert lost[A] > lost[B]


def test_a_job_has_only_so_many_openings(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:b")
    s.w.spawn(B, "Ilex", at="loc:b")
    assert s.w.observe(B)["jobs"] == [
        {
            "id": "job:b",
            "title": "Shop helper",
            "place": "loc:b",
            "pay": 12,
            "shift_s": 60,
            "open": 1,
        }
    ]
    s.act(A, "interact", verb="work")
    assert s.w.observe(B)["jobs"][0]["open"] == 0 == s.w.open_jobs()["job:b"]
    assert s.act(B, "interact", verb="work").acks[0].code == "BUSY"
    s.run(61)
    assert s.act(B, "interact", verb="work").acks[0].status == "accepted"


def test_work_only_where_there_is_a_job(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    assert s.act(A, "interact", verb="work").acks[0].code == "OUT_OF_RANGE"


def test_a_meal_costs_and_needs_money(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:c")
    assert s.w.observe(A)["location"]["price"] == 8
    left = STARTING_MONEY
    while left >= 8:
        r = s.act(A, "interact", verb="eat")
        assert [e.data["amount"] for e in r.events if e.type == "money"] == [-8]
        left -= 8
        s.run(60)
        assert s.money(A) == left
        s.run(600)  # hungry again
    r = s.act(A, "interact", verb="eat")
    assert r.acks[0].code == "NOT_ENOUGH_MONEY" and r.events == []
    assert s.money(A) == left >= 0
    assert s.w.agent_state(A).activity == "idle"


def test_the_officer_is_paid_for_the_round_not_for_odd_jobs(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Sam", at="loc:a", role="police")
    s.act(A, "move", to="loc:b")
    events = s.run(10)
    assert [e.type for e in events] == ["arrived", "patrolled", "money"]
    assert s.money(A) == STARTING_MONEY + 3
    assert s.act(A, "interact", verb="work").acks[0].code == "OUT_OF_RANGE"
    assert s.w.observe(A)["jobs"] == []


def test_viewer_sees_money_and_openings(city: City) -> None:
    s = Sim(city)
    s.w.spawn(A, "Wren", at="loc:a")
    snap = s.w.public_snapshot()
    assert snap["agents"][0]["money"] == STARTING_MONEY == s.w.public_money()[A]
    assert snap["jobs"] == {"job:b": 1}


def test_bad_jobs_and_prices_are_refused() -> None:
    for change in (
        lambda c: c["jobs"][0].update(place="loc:nowhere"),
        lambda c: c["jobs"][0].update(pay=0),
        lambda c: c["jobs"][0].update(shift_s=0),
        lambda c: c["jobs"][0].update(slots=0),
        lambda c: c["jobs"].append(dict(c["jobs"][0], id="job:other")),  # one job per place
        lambda c: c["places"][0].update(price=-1),
    ):
        raw = raw_city()
        change(raw)
        with pytest.raises(CityError):
            parse_city(raw)


def test_real_city_has_work_and_food_a_newcomer_can_afford() -> None:
    city = load_city(REPO_CITY)
    assert len(city.jobs) >= 8
    prices = [p.price for p in city.places.values() if "eat" in p.verbs]
    assert prices and 0 < min(prices) <= STARTING_MONEY
    assert max(prices) <= min(j.pay for j in city.jobs.values())  # one shift buys a meal
