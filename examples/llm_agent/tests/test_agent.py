import asyncio
import json
import time
from pathlib import Path
from typing import Any

import agent as agent_module
import brain
import httpx
import pytest
import websockets
from agent import run_agent
from memory import Memory
from providers import Provider
from turns import Turns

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


async def test_two_agents_talk_and_remember_each_other_next_time(
    server_url: str, tmp_path: Path
) -> None:
    def speaker(line: str) -> Provider:
        async def call(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
            if "it_felt" in schema["properties"]:
                return json.dumps({"say": line, "it_felt": "same"})
            prompts.append(json.loads(messages[-1]["content"]))
            quiet = line.startswith("Yes")  # only answers
            return json.dumps({"thought": "", "say": "" if quiet else line, "do": "wait"})

        return call

    prompts: list[dict[str, Any]] = []
    paths = {n: tmp_path / f"{n}.json" for n in ("mem-ann", "mem-bob")}

    async def both() -> None:
        lines = {"mem-ann": "Mem-bob, want to meet at the Library?", "mem-bob": "Yes mem-ann!"}
        await asyncio.gather(
            *(
                run_agent(
                    server_url,
                    n,
                    PERSONA,
                    speaker(line),
                    think_every_s=0.4,
                    duration_s=4,
                    memory_path=paths[n],
                )
                for n, line in lines.items()
            )
        )

    await both()
    ann, bob = (Memory.load(n, p, time.time()) for n, p in paths.items())
    assert [p.who for p in ann.promises] == ["mem-bob"]
    assert [p.who for p in bob.promises] == ["mem-ann"]
    prompts.clear()
    await both()
    known = [p["you_remember"] for p in prompts if p.get("you_remember")]
    assert any(v["times_met"] >= 1 for k in known[:2] for v in k.values())


async def test_says_it_anyway_when_the_line_it_answers_is_too_old(
    server_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    def stale(raw: str, *_: Any, **__: Any) -> brain.Decision:
        return brain.Decision("say", {"text": "I was thinking about that.", "reply_to": 999_999})

    async def any_answer(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        return "{}"

    monkeypatch.setattr(agent_module, "parse_decision", stale)
    listener = Agent(server_url, "dev:slow-listener")
    await listener.connect()
    runner = asyncio.create_task(
        run_agent(server_url, "llm-slow", PERSONA, any_answer, duration_s=5)
    )
    try:
        async with asyncio.timeout(5):
            async for msg in listener.messages():
                if isinstance(msg, Event) and msg.event == "said":
                    assert msg.data["text"]["text"] == "I was thinking about that."
                    break
    finally:
        runner.cancel()
        await listener.close()


async def test_connects_with_a_key_and_only_under_its_own_name(server_url: str) -> None:
    import httpx

    base = server_url.replace("ws://", "http://").removesuffix("/v1/awp")
    me = {"username": "Ann", "email": "ann@example.com", "password": "correct horse"}
    async with httpx.AsyncClient() as http:
        assert (await http.post(f"{base}/v1/account", json=me)).status_code == 201
        mine = (await http.post(f"{base}/v1/agents", json={"name": "Keyed"})).json()

    async def quiet(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
        return "{}"

    await run_agent(server_url, "Keyed", PERSONA, quiet, duration_s=0.5, key=mine["key"])
    with pytest.raises(SystemExit, match="belongs to Keyed"):
        await run_agent(server_url, "Other", PERSONA, quiet, duration_s=0.5, key=mine["key"])


async def test_looks_at_the_world_only_when_it_is_its_turn_to_think(server_url: str) -> None:
    """Residents share one model: nobody decides on a view that went stale while waiting."""
    thinking = 0
    most = 0
    who: list[str] = []

    def model(name: str) -> Provider:
        async def call(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
            nonlocal thinking, most
            thinking += 1
            most = max(most, thinking)
            who.append(name)
            await asyncio.sleep(0.2)
            thinking -= 1
            return "{}"

        return call

    turns = Turns()
    names = ["turn-a", "turn-b", "turn-c"]
    await asyncio.gather(
        *(
            run_agent(
                server_url, n, PERSONA, model(n), think_every_s=0.3, duration_s=5, turns=turns
            )
            for n in names
        )
    )
    assert most == 1
    assert set(who) == set(names)


async def test_two_agents_hold_a_conversation(server_url: str) -> None:
    """Whoever is spoken to replies to exactly that, and both take turns."""
    asked: list[str] = []

    def model(name: str) -> Provider:
        async def call(messages: list[dict[str, str]], schema: dict[str, Any]) -> str:
            if "do" in schema["properties"]:  # what to do next: ann opens, bob waits
                opens = name == "talk-ann" and "say" in schema["properties"] and not asked
                say = {"say": "Hello talk-bob, how are you?", "say_to": "talk-bob"} if opens else {}
                return json.dumps({"say": "", **say, "do": "wait"})
            asked.append(messages[-1]["content"])
            return json.dumps({"say": f"Reply number {len(asked)} from me.", "it_felt": "same"})

        return call

    await asyncio.gather(
        *(
            run_agent(server_url, n, PERSONA, model(n), think_every_s=0.4, duration_s=9)
            for n in ("talk-ann", "talk-bob")
        )
    )
    assert asked[0] == "Hello talk-bob, how are you?"
    assert asked[1:4] == [f"Reply number {i} from me." for i in (1, 2, 3)]
