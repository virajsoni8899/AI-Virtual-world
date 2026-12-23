import asyncio

import pytest

from agentworld import Agent, SyncAgent
from awp import Event, Observation


async def _next_event(agent: Agent, kind: str, within_s: float = 10) -> Event:
    async def scan() -> Event:
        async for msg in agent.messages():
            if isinstance(msg, Event) and msg.event == kind:
                return msg
        raise AssertionError("stream ended")

    return await asyncio.wait_for(scan(), within_s)


async def test_connect_and_observe(server_url: str) -> None:
    agent = Agent(server_url, "dev:sdk-a")
    welcome = await agent.connect()
    try:
        assert welcome.agent.name == "sdk-a"
        assert agent.agent_id == welcome.agent.id
        async with asyncio.timeout(5):
            async for msg in agent.messages():
                if isinstance(msg, Observation):
                    break
        assert agent.latest_observation is not None
        assert agent.latest_observation.self_.name == "sdk-a"
    finally:
        await agent.close()


async def test_say_round_trip(server_url: str) -> None:
    a, b = Agent(server_url, "dev:sdk-talk-a"), Agent(server_url, "dev:sdk-talk-b")
    await a.connect()
    await b.connect()
    try:
        ack = await a.say("hello from the sdk", to=b.agent_id)
        assert ack.status == "accepted"
        heard = await _next_event(b, "said")
        assert heard.data["text"]["text"] == "hello from the sdk"
        assert heard.data["to"] == b.agent_id
    finally:
        await a.close()
        await b.close()


async def test_retry_after_reconnect_is_idempotent(server_url: str) -> None:
    a, b = Agent(server_url, "dev:sdk-retry-a"), Agent(server_url, "dev:sdk-retry-b")
    await a.connect()
    await b.connect()
    try:
        say = asyncio.create_task(a.say("only once"))
        await asyncio.sleep(0)  # the act is on the wire
        await a.drop_connection()  # simulate a network drop before the ack arrives
        ack = await asyncio.wait_for(say, 15)
        assert ack.status in ("accepted", "duplicate")
        first = await _next_event(b, "said")
        assert first.data["text"]["text"] == "only once"
        with pytest.raises(TimeoutError):
            await _next_event(b, "said", within_s=1.5)  # no second copy
    finally:
        await a.close()
        await b.close()


def test_sync_agent_basic(server_url: str) -> None:
    agent = SyncAgent(server_url, "dev:sdk-sync")
    try:
        welcome = agent.connect()
        assert welcome.agent.name == "sdk-sync"
        assert agent.move("loc:cafe").status == "accepted"
        assert agent.emote("wave").status == "accepted"
    finally:
        agent.close()


async def test_receive_timeout_keeps_stream_alive(server_url: str) -> None:
    a, b = Agent(server_url, "dev:sdk-recv-a"), Agent(server_url, "dev:sdk-recv-b")
    await a.connect()
    await b.connect()
    try:
        while await b.receive(timeout=0.3) is not None:  # drain the welcome burst
            pass
        assert await b.receive(timeout=0.05) is None  # quiet: times out, stream stays usable
        assert await b.receive(timeout=0.05) is None
        await a.say("still listening?")
        got = None
        while got is None or not (isinstance(got, Event) and got.event == "said"):
            got = await b.receive(timeout=5)
            assert got is not None
        assert got.data["text"]["text"] == "still listening?"
    finally:
        await a.close()
        await b.close()


async def test_every_action_the_world_offers_gets_an_answer(server_url: str) -> None:
    agent = Agent(server_url, "dev:sdk-actions", ack_timeout_s=5)
    await agent.connect()
    try:
        while agent.latest_observation is None:
            await agent.receive(timeout=5)
        actions = agent.latest_observation.capabilities.actions
        assert "build" in actions
        ack = await agent.build("garden", "Green Corner")
        assert (ack.status, ack.code) == ("rejected", "OUT_OF_RANGE")  # not on an empty plot
        for action in actions:
            assert (await agent.act(action, {})).status in ("accepted", "rejected")
    finally:
        await agent.close()
