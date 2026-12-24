import asyncio
import json

from tiny_city import REPO_CITY

from agentworld_server.gateway.hub import Hub
from agentworld_server.persistence.memory import MemoryStore
from agentworld_server.world.city import City, load_city
from agentworld_server.world.sim import Intent, TickResult, World
from awp import Observation

A = "agt_A"


class FakeConn:
    def __init__(self) -> None:
        self.sent: list[dict[str, object]] = []
        self.closed: int | None = None

    async def send_text(self, data: str) -> None:
        self.sent.append(json.loads(data))

    async def close(self, code: int = 1000, reason: str | None = None) -> None:
        self.closed = code


class StuckConn(FakeConn):
    """A client that never reads: every send blocks forever."""

    async def send_text(self, data: str) -> None:
        await asyncio.Event().wait()


class BrokenConn(FakeConn):
    async def send_text(self, data: str) -> None:
        raise ConnectionResetError("gone")


class FlakyStore(MemoryStore):
    def __init__(self, failures: int) -> None:
        super().__init__()
        self.failures = failures

    async def persist_tick(self, result: TickResult) -> None:
        if self.failures > 0:
            self.failures -= 1
            raise ConnectionError("database unavailable")
        await super().persist_tick(result)


async def settle() -> None:
    for _ in range(20):
        await asyncio.sleep(0)


async def test_delivers_while_database_is_down_and_saves_later(tiny_city: City) -> None:
    store = FlakyStore(failures=3)
    hub = Hub(World(tiny_city), store, tick_s=0.1)
    conn = FakeConn()
    hub.attach_agent(A, conn)
    hub.spawn(A, "Wren")
    hub.world.submit(Intent(A, "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "move", {"to": "loc:c"}))
    await hub.tick_once()  # persist fails
    await settle()
    acks = [m for m in conn.sent if m["type"] == "ack"]
    assert [a["status"] for a in acks] == ["accepted"]  # delivered despite the outage
    assert store.events == []
    for _ in range(4):  # two more failures, then recovery
        await hub.tick_once()
    seqs = [e.seq for e in store.events]
    assert seqs == sorted(seqs) and seqs == list(range(1, len(seqs) + 1))  # no gaps
    assert (A, "01JFB7Q2K8M3X9Z4C6V1N0P5RT") in store.actions
    assert hub.unsaved_ticks == 0


async def test_unsaved_backlog_is_bounded(tiny_city: City) -> None:
    store = FlakyStore(failures=10_000)
    hub = Hub(World(tiny_city), store, tick_s=0.1, max_unsaved=5)
    hub.spawn(A, "Wren")
    for i in range(20):  # every tick has an action to save
        hub.world.submit(Intent(A, f"w{i}", "wait", {}))
        await hub.tick_once()
    assert hub.unsaved_ticks == 5


async def test_stuck_spectator_does_not_block_the_world(tiny_city: City) -> None:
    hub = Hub(World(tiny_city), MemoryStore(), tick_s=0.1, outbox_size=8)
    stuck = StuckConn()
    hub.attach_spectator(stuck)
    hub.spawn(A, "Wren")
    hub.world.submit(Intent(A, "m", "move", {"to": "loc:c"}))
    async with asyncio.timeout(2):
        for i in range(40):
            hub.world.submit(Intent(A, f"m{i}", "move", {"to": "loc:c" if i % 2 else "loc:a"}))
            await hub.tick_once()
            await settle()
    assert hub.spectator_count == 0  # overflowed and dropped
    assert stuck.closed is not None


async def test_broken_agent_socket_is_detached(tiny_city: City) -> None:
    hub = Hub(World(tiny_city), MemoryStore(), tick_s=0.1)
    hub.attach_agent(A, BrokenConn())
    hub.spawn(A, "Wren")
    await hub.tick_once()
    await settle()
    assert not hub.is_connected(A)


async def test_replacing_a_session_says_bye_to_the_old_socket(tiny_city: City) -> None:
    hub = Hub(World(tiny_city), MemoryStore(), tick_s=0.1)
    old, new = FakeConn(), FakeConn()
    hub.attach_agent(A, old)
    hub.attach_agent(A, new)
    await settle()
    assert old.sent[-1] == {"v": "0.1", "type": "bye", "reason": "replaced"}
    assert old.closed == 1000
    assert new.closed is None


async def test_delivered_and_persisted_timestamps_match(tiny_city: City) -> None:
    store = MemoryStore()
    hub = Hub(World(tiny_city), store, tick_s=0.1)
    spec = FakeConn()
    hub.attach_spectator(spec)
    hub.spawn(A, "Wren")
    result = await hub.tick_once()
    await settle()
    joined = [m for m in spec.sent if m.get("event") == "agent_joined"][0]
    assert result.at is not None
    assert joined["at"].replace("Z", "+00:00") == result.at.isoformat()


B = "agt_B"


async def _two_agents(tiny_city: City) -> tuple[Hub, FakeConn, FakeConn, FakeConn]:
    hub = Hub(World(tiny_city), MemoryStore(), tick_s=0.1)
    a, b, spec = FakeConn(), FakeConn(), FakeConn()
    hub.attach_agent(A, a)
    hub.attach_agent(B, b)
    hub.attach_spectator(spec)
    hub.world.spawn(A, "Wren", at="loc:a")
    hub.world.spawn(B, "Ilex", at="loc:b")
    return hub, a, b, spec


async def test_said_carries_distance_for_listener_only(tiny_city: City) -> None:
    hub, a, b, spec = await _two_agents(tiny_city)
    hub.world.submit(Intent(A, "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "say", {"text": "hello"}))
    await hub.tick_once()
    await settle()
    heard = [m for m in b.sent if m.get("event") == "said"][0]
    assert heard["data"]["distance_m"] == 7.0
    seen = [m for m in spec.sent if m.get("event") == "said"][0]
    assert "distance_m" not in seen["data"]


async def test_look_sends_observation(tiny_city: City) -> None:
    hub, a, _, _ = await _two_agents(tiny_city)
    hub.world.submit(Intent(A, "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "look", {}))
    await hub.tick_once()
    await settle()
    assert [m["type"] for m in a.sent if m["type"] in ("ack", "observation")] == [
        "ack",
        "observation",
    ]


async def test_addressee_gets_fresh_observation(tiny_city: City) -> None:
    hub, _, b, _ = await _two_agents(tiny_city)
    hub.world.submit(Intent(A, "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "say", {"text": "hi", "to": B}))
    await hub.tick_once()
    await settle()
    obs = [m for m in b.sent if m["type"] == "observation"]
    assert len(obs) == 1
    assert obs[0]["recent_speech"][-1]["text"]["text"] == "hi"


async def test_role_comes_from_the_operator_and_needs_reach_viewers() -> None:
    hub = Hub(World(load_city(REPO_CITY)), MemoryStore(), tick_s=0.1, roles={"sam": "police"})
    viewer = FakeConn()
    hub.attach_spectator(viewer)
    hub.spawn(A, "sam")
    hub.spawn("agt_B", "wren")
    for _ in range(50):
        await hub.tick_once()
    await settle()
    assert hub.world.observe(A)["self"]["role"] == "police"
    assert "role" not in hub.world.observe("agt_B")["self"]
    needs = [m for m in viewer.sent if m["type"] == "needs"]
    assert len(needs) == 1 and set(needs[0]["agents"]) == {A, "agt_B"}  # type: ignore[call-overload]


async def test_needs_pause_after_disconnect_and_resume_on_return(tiny_city: City) -> None:
    hub = Hub(World(tiny_city), MemoryStore(), tick_s=0.1)
    box = hub.attach_agent(A, FakeConn())
    hub.spawn(A, "Wren")
    hub.detach_agent(A, box)
    before = hub.world.public_needs()
    for _ in range(600):
        hub.world.step()
    assert hub.world.public_needs() == before
    hub.attach_agent(A, FakeConn())
    hub.spawn(A, "Wren")
    for _ in range(600):
        hub.world.step()
    assert hub.world.public_needs() != before


async def test_agent_gets_a_fresh_view_when_its_activity_ends() -> None:
    hub = Hub(World(load_city(REPO_CITY)), MemoryStore(), tick_s=0.1)
    conn = FakeConn()
    hub.attach_agent(A, conn)
    hub.world.spawn(A, "Wren", at="loc:cafe")
    hub.world.submit(Intent(A, "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "interact", {"verb": "eat"}))
    for _ in range(300):
        await hub.tick_once()
        await asyncio.sleep(0)
    await settle()
    ended = next(k for k, m in enumerate(conn.sent) if m.get("event") == "activity_ended")
    assert conn.sent[ended + 1]["type"] == "observation"


async def test_an_agent_between_places_can_read_what_it_sees(tiny_city: City) -> None:
    hub = Hub(World(tiny_city), MemoryStore(), tick_s=0.1)
    hub.world.spawn("agt_walker", "Walker")
    hub.world.submit(Intent("agt_walker", "i1", "move", {"to": "loc:c"}))
    await hub.tick_once()
    await hub.tick_once()
    seen = Observation.model_validate_json(hub.observation("agt_walker"))
    assert seen.self_.state == "walking"
    assert seen.self_.location is None
