import asyncio
import json
from typing import Any

import brain
import httpx
import pytest
import websockets
from agent import run_agent

from agentworld import Agent
from awp import Event

PERSONA = "Sample persona — Theo is friendly and greets people."


async def test_provider_down_retries(server_url: str) -> None:
    calls = 0

    async def flaky(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        nonlocal calls
        calls += 1
        if calls <= 2:
            raise httpx.ConnectError("ollama is not running")
        return json.dumps({"action": "say", "text": "Hello everyone!", "reason": "greet"})

    listener = Agent(server_url, "dev:llm-listener")
    await listener.connect()
    try:
        runner = asyncio.create_task(
            run_agent(server_url, "llm-theo", PERSONA, flaky, think_every_s=0.3, duration_s=6)
        )

        async def hear() -> Event:
            async for msg in listener.messages():
                if isinstance(msg, Event) and msg.event == "said":
                    return msg
            raise AssertionError("stream ended")

        heard = await asyncio.wait_for(hear(), 10)
        assert heard.data["text"]["text"] == "Hello everyone!"
        assert calls >= 3
        await asyncio.wait_for(runner, 10)  # finishes cleanly after duration_s
    finally:
        await listener.close()


async def test_call_cap(server_url: str) -> None:
    calls = 0

    async def counting(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        nonlocal calls
        calls += 1
        return json.dumps({"action": "wait", "reason": "nothing to do"})

    await run_agent(
        server_url,
        "llm-capped",
        PERSONA,
        counting,
        think_every_s=0.1,
        duration_s=3,
        max_calls_per_hour=3,
    )
    assert calls == 3


async def test_walks_to_food_and_eats_without_being_asked_again(
    server_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """One decision, "eat", carries through: walk to the café, then eat there."""
    monkeypatch.setattr(brain, "WORTH_IT_BELOW", 90)  # starting needs vary: always offer food
    calls = 0

    async def hungry(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        nonlocal calls
        calls += 1
        options = schema["properties"]["do"]["enum"]
        return json.dumps({"thought": "", "say": "", "do": "eat" if "eat" in options else "wait"})

    runner = asyncio.create_task(
        run_agent(server_url, "llm-hungry", PERSONA, hungry, think_every_s=0.3, duration_s=25)
    )
    seen: list[str] = []
    url = server_url.replace("/v1/awp", "/v1/spectate")
    try:
        async with websockets.connect(url) as viewer:
            async with asyncio.timeout(24):
                while "activity_started" not in seen:
                    msg = json.loads(await viewer.recv())
                    if msg["type"] == "event" and msg["event"] != "agent_joined":
                        seen.append(msg["event"])
        assert seen == ["move_started", "arrived", "activity_started"]
        assert calls <= 3  # it does not keep asking the model while it is on its way
    finally:
        runner.cancel()
