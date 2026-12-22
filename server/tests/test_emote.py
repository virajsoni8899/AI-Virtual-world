import pytest

from agentworld_server.world.city import City
from agentworld_server.world.sim import Intent, TickResult, World

A, B, FAR, S, T = "agt_A", "agt_B", "agt_FAR", "agt_S", "agt_T"


def act(w: World, who: str, aid: str, action: str, **params: object) -> TickResult:
    w.submit(Intent(who, aid, action, dict(params)))
    return w.step()


@pytest.fixture
def world(tiny_city: City) -> World:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")  # (0,0)
    w.spawn(B, "Ilex", at="loc:b")  # (7,0)
    w.spawn(FAR, "Far", at="loc:island")  # (30,30)
    w.spawn(S, "Sam", at="loc:c")  # (7,7) on the bench node
    w.spawn(T, "Tia", at="loc:c")
    return w


def test_wave_seen_nearby(world: World) -> None:
    r = act(world, A, "w", "emote", kind="wave")
    ev = [e for e in r.events if e.type == "emoted"][0]
    assert ev.data["kind"] == "wave"
    assert B in ev.audience and FAR not in ev.audience


def test_sit_on_free_bench(world: World) -> None:
    r = act(world, S, "s", "emote", kind="sit")
    assert r.acks[0].status == "accepted"
    ev = [e for e in r.events if e.type == "emoted"][0]
    assert (ev.data["kind"], ev.data["seat"]) == ("sit", "obj:bench")
    assert world.observe(S)["self"]["state"] == "sitting"
    snap = {a["id"]: a for a in world.public_snapshot()["agents"]}
    assert (snap[S]["activity"], snap[S]["seat"]) == ("sitting", "obj:bench")


def test_sit_without_bench_nearby(world: World) -> None:
    assert act(world, A, "s", "emote", kind="sit").acks[0].code == "OUT_OF_RANGE"


def test_sit_on_taken_bench(world: World) -> None:
    act(world, S, "s", "emote", kind="sit")
    assert act(world, T, "t", "emote", kind="sit").acks[0].code == "SEAT_TAKEN"


def test_stand_when_not_sitting(world: World) -> None:
    assert act(world, A, "x", "emote", kind="stand").acks[0].code == "INVALID_PARAMS"


def test_stand_after_sitting(world: World) -> None:
    act(world, S, "s", "emote", kind="sit")
    r = act(world, S, "u", "emote", kind="stand")
    assert r.acks[0].status == "accepted"
    assert world.observe(S)["self"]["state"] == "idle"
    assert act(world, T, "t", "emote", kind="sit").acks[0].status == "accepted"


def test_move_stands_up_and_frees_seat(world: World) -> None:
    act(world, S, "s", "emote", kind="sit")
    r = act(world, S, "m", "move", to="loc:a")
    kinds = [(e.type, e.data.get("kind")) for e in r.events]
    assert kinds[:2] == [("emoted", "stand"), ("move_started", None)]
    assert act(world, T, "t", "emote", kind="sit").acks[0].status == "accepted"


def test_seat_stays_taken_when_owner_disconnects(world: World) -> None:
    act(world, S, "s", "emote", kind="sit")
    for _ in range(1000):  # the body stays seated with no actions at all
        world.step()
    assert world.observe(S)["self"]["state"] == "sitting"
    assert act(world, T, "t", "emote", kind="sit").acks[0].code == "SEAT_TAKEN"


def test_emote_in_observation_for_10s(world: World) -> None:
    act(world, A, "w", "emote", kind="laugh")
    near = {n["id"]: n for n in world.observe(B)["nearby_agents"]}
    assert near[A]["emote"] == "laugh"
    for _ in range(101):
        world.step()
    near = {n["id"]: n for n in world.observe(B)["nearby_agents"]}
    assert near[A]["emote"] is None


def test_sitting_shows_in_nearby_state(world: World) -> None:
    act(world, S, "s", "emote", kind="sit")
    near = {n["id"]: n for n in world.observe(T)["nearby_agents"]}
    assert near[S]["state"] == "sitting"


def test_unknown_emote(world: World) -> None:
    assert act(world, A, "x", "emote", kind="dance").acks[0].code == "INVALID_PARAMS"
