import subprocess
import sys

from agentworld_server.world.city import City
from agentworld_server.world.sim import Intent, TickResult, World, WorldEvent

A = "agt_A"
B = "agt_B"


def events_of(results: list[TickResult], kind: str) -> list[WorldEvent]:
    return [e for r in results for e in r.events if e.type == kind]


def run(world: World, ticks: int) -> list[TickResult]:
    return [world.step() for _ in range(ticks)]


def test_move_a_to_c_timing(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "act1", "move", {"to": "loc:c"}))
    first = w.step()
    assert [(a.action_id, a.status) for a in first.acks] == [("act1", "accepted")]
    started = [e for e in first.events if e.type == "move_started"]
    assert len(started) == 1
    assert started[0].data["eta_s"] == 10
    assert started[0].data["to"] == "loc:c"
    middle = run(w, 98)  # ticks 2..99
    assert events_of([first, *middle], "arrived") == []
    last = w.step()  # tick 100
    arrived = [e for e in last.events if e.type == "arrived"]
    assert len(arrived) == 1 and arrived[0].data["place"] == "loc:c"
    assert last.tick == 100
    st = w.agent_state(A)
    assert st.activity == "idle" and (st.x, st.z) == (7.0, 7.0) and st.place == "loc:c"


def test_duplicate_action_id(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "dup", "move", {"to": "loc:c"}))
    w.submit(Intent(A, "dup", "move", {"to": "loc:c"}))
    r1 = w.step()
    w.submit(Intent(A, "dup", "move", {"to": "loc:c"}))
    r2 = w.step()
    assert [a.status for a in r1.acks + r2.acks] == ["accepted", "duplicate", "duplicate"]
    assert len(events_of([r1, r2], "move_started")) == 1
    assert len(r1.actions) == 1 and r2.actions == []


def test_duplicate_survives_restart(tiny_city: City) -> None:
    w = World(tiny_city)
    w.seen_action_ids = {(A, "old")}
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "old", "move", {"to": "loc:c"}))
    assert w.step().acks[0].status == "duplicate"


def test_unknown_target(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "x", "move", {"to": "loc:nowhere"}))
    r = w.step()
    assert (r.acks[0].status, r.acks[0].code) == ("rejected", "UNKNOWN_TARGET")
    assert r.events == []


def test_unreachable(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "x", "move", {"to": "node:e"}))
    r = w.step()
    assert (r.acks[0].status, r.acks[0].code) == ("rejected", "UNREACHABLE")


def test_missing_to_is_invalid(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "x", "move", {}))
    assert w.step().acks[0].code == "INVALID_PARAMS"


def test_unavailable_action_rejected(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "x", "inspect", {"target": "obj:board"}))
    assert w.step().acks[0].code == "INVALID_PARAMS"


def test_move_to_current_place(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "x", "move", {"to": "loc:a"}))
    r = w.step()
    assert r.acks[0].status == "accepted"
    assert [e.type for e in r.events] == ["arrived"]


def test_new_move_replaces_current(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "m1", "move", {"to": "loc:c"}))
    rs = run(w, 20)
    w.submit(Intent(A, "m2", "move", {"to": "loc:a"}))
    rs += run(w, 200)
    starts = events_of(rs, "move_started")
    arrivals = events_of(rs, "arrived")
    assert len(starts) == 2
    assert [e.data["place"] for e in arrivals] == ["loc:a"]
    first_point = starts[1].data["path"][0]
    st_before = starts[1]
    assert first_point != [0.0, 0.0]  # starts from where the agent was, not the old origin
    assert st_before.data["to"] == "loc:a"


def test_stop(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "m1", "move", {"to": "loc:c"}))
    run(w, 10)
    w.submit(Intent(A, "s", "stop", {}))
    r = w.step()
    assert [e.type for e in r.events] == ["stopped"]
    assert w.agent_state(A).activity == "idle"
    assert events_of(run(w, 200), "arrived") == []


def test_wait_accepted_without_event(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "w", "wait", {}))
    r = w.step()
    assert r.acks[0].status == "accepted" and r.events == []


def test_seq_monotonic(tiny_city: City) -> None:
    w = World(tiny_city, next_seq=500)
    joined = w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "m1", "move", {"to": "loc:c"}))
    rs = run(w, 110)
    seqs = [e.seq for e in joined] + [e.seq for r in rs for e in r.events]
    assert seqs[0] == 500
    assert all(b > a for a, b in zip(seqs, seqs[1:], strict=False))
    assert w.last_seq == seqs[-1]


def test_spawn_idempotent(tiny_city: City) -> None:
    w = World(tiny_city)
    assert len(w.spawn(A, "Wren")) == 1
    assert w.spawn(A, "Wren") == []


def test_observe_nearby(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")  # (0,0)
    w.spawn(B, "Ilex", at="loc:c")  # (7,7) -> 9.9 m
    w.spawn("agt_far", "Far", at="loc:island")  # (30,30) -> 42 m
    obs = w.observe(A)
    assert obs["self"]["name"] == "Wren"
    assert obs["self"]["location"] == "loc:a"
    assert [a["id"] for a in obs["nearby_agents"]] == [B]
    assert obs["nearby_agents"][0]["distance_m"] == 9.9
    assert [o["id"] for o in obs["nearby_objects"]] == ["obj:bench", "obj:board"]
    etas = {p["id"]: p["eta_s"] for p in obs["places"]}
    assert etas["loc:c"] == 10 and "loc:island" not in etas  # unreachable places omitted


def test_audience_is_actor_plus_nearby(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.spawn(B, "Ilex", at="loc:c")
    w.spawn("agt_far", "Far", at="loc:island")
    w.submit(Intent(A, "m", "move", {"to": "loc:c"}))
    ev = [e for e in w.step().events if e.type == "move_started"][0]
    assert set(ev.audience) == {A, B}
    assert ev.public is True


def test_public_snapshot(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    snap = w.public_snapshot()
    assert snap["seq"] == w.last_seq
    assert snap["agents"][0]["id"] == A and snap["agents"][0]["activity"] == "idle"


def test_world_core_is_pure() -> None:
    code = (
        "import sys, agentworld_server.world.sim, agentworld_server.world.city;"
        "import agentworld_server.world.graph;"
        "bad=[m for m in ('fastapi','sqlalchemy','asyncio','starlette') if m in sys.modules];"
        "print(','.join(bad))"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == ""


def test_events_name_their_agent(tiny_city: City) -> None:
    w = World(tiny_city)
    joined = w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "m", "move", {"to": "loc:c"}))
    rs = run(w, 101)
    evs = joined + [e for r in rs for e in r.events]
    assert {e.type for e in evs} == {"agent_joined", "move_started", "arrived"}
    assert all(e.data["agent"] == A for e in evs)


def test_unexpected_error_rejects_only_that_intent(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    original = w._start_move

    def boom(agent, params):  # type: ignore[no-untyped-def]
        if params.get("to") == "loc:boom":
            raise RuntimeError("bug")
        return original(agent, params)

    w._start_move = boom  # type: ignore[method-assign]
    w.submit(Intent(A, "bad", "move", {"to": "loc:boom"}))
    w.submit(Intent(A, "good", "move", {"to": "loc:c"}))
    r = w.step()
    assert [(a.action_id, a.status, a.code) for a in r.acks] == [
        ("bad", "rejected", "INVALID_PARAMS"),
        ("good", "accepted", None),
    ]
    assert [e.type for e in r.events] == ["move_started"]


def test_arrived_carries_position(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    w.submit(Intent(A, "m", "move", {"to": "loc:c"}))
    arrived = events_of(run(w, 101), "arrived")[0]
    assert (arrived.data["x"], arrived.data["z"]) == (7.0, 7.0)


def test_remembered_action_ids_are_capped_per_agent(tiny_city: City) -> None:
    w = World(tiny_city, max_seen_per_agent=3)
    w.spawn(A, "Wren", at="loc:a")
    for i in range(5):
        w.submit(Intent(A, f"w{i}", "wait", {}))
    w.step()
    assert w.seen_count(A) == 3
    w.submit(Intent(A, "w4", "wait", {}))  # recent: still a duplicate
    assert w.step().acks[0].status == "duplicate"


def test_redirected_agent_stays_on_the_path_it_is_walking() -> None:
    """Changing your mind mid-street must not send you across the road to a nearer node."""
    from agentworld_server.world.city import parse_city

    city = parse_city(
        {
            "version": 1,
            "size_m": 120,
            # long pavement w--e; "door" is on the other side of the road, 10 m from its middle
            "nodes": [
                {"id": "node:w", "x": -20, "z": 0},
                {"id": "node:e", "x": 20, "z": 0},
                {"id": "node:door", "x": 0, "z": 10},
                {"id": "node:far", "x": 20, "z": 10},
            ],
            "edges": [
                ["node:w", "node:e"],
                ["node:e", "node:far"],
                ["node:far", "node:door"],
            ],
            "places": [
                {"id": "loc:w", "name": "W", "description": "", "anchor": "node:w"},
                {"id": "loc:e", "name": "E", "description": "", "anchor": "node:e"},
                {"id": "loc:door", "name": "D", "description": "", "anchor": "node:door"},
            ],
        }
    )
    w = World(city)
    w.spawn(A, "Wren", at="loc:w")
    w.submit(Intent(A, "1", "move", {"to": "loc:e"}))
    run(w, 140)  # about the middle of the pavement
    w.submit(Intent(A, "2", "move", {"to": "loc:door"}))
    started = events_of([w.step()], "move_started")[0]
    assert started.data["node_path"] == ["node:e", "node:far", "node:door"]
    # turning back the way you came is allowed, without first walking to the far end
    w.submit(Intent(A, "3", "move", {"to": "loc:w"}))
    back = events_of([w.step()], "move_started")[0]
    assert back.data["node_path"] == ["node:w"]


def test_place_etas_match_the_walk(tiny_city: City) -> None:
    w = World(tiny_city)
    w.spawn(A, "Wren", at="loc:a")
    etas = {p["id"]: p["eta_s"] for p in w.observe(A)["places"]}
    assert etas["loc:c"] == 10 and etas["loc:b"] == 5
    assert "loc:island" not in etas


def test_people_at_the_same_place_do_not_stand_inside_each_other(tiny_city: City) -> None:
    import math

    w = World(tiny_city)
    ids = [f"agt_{i}" for i in range(12)]
    for i in ids[:6]:
        w.spawn(i, i, at="loc:c")
    for i in ids[6:]:
        w.spawn(i, i, at="loc:a")
        w.submit(Intent(i, f"m{i}", "move", {"to": "loc:c"}))
    run(w, 130)
    spots = [w.agent_state(i) for i in ids]
    assert all(s.place == "loc:c" for s in spots)
    for n, p in enumerate(spots):
        assert math.hypot(p.x - 7, p.z - 7) < 3
        for q in spots[n + 1 :]:
            assert math.hypot(p.x - q.x, p.z - q.z) > 0.9
    # asking to go where you already are does not shuffle you about
    w.submit(Intent(ids[3], "again", "move", {"to": "loc:c"}))
    ev = events_of([w.step()], "arrived")[0]
    assert (ev.data["x"], ev.data["z"]) == (round(spots[3].x, 3), round(spots[3].z, 3))
