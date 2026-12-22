import asyncio
import json
from typing import Any

import httpx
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
