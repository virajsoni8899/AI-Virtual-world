"""Run one AI agent in Agent World.

    cd examples/llm_agent && uv run python agent.py --name wren --persona personas/wren.md

The loop: watch the world; when something changes (someone speaks, arrives, or 15 s pass), get a
fresh look, ask the model what to do, do it, remember how it went. One model call at a time. While
walking or busy (eating, sleeping, ...) the agent only stops to answer someone who speaks to it.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import time
from collections import deque
from pathlib import Path

from brain import (
    THINK_EVERY_S,
    WAIT,
    Decision,
    build_messages,
    decision_schema,
    parse_decision,
    should_think,
)
from providers import Provider, from_env

from agentworld import Agent
from awp import Event, Observation

log = logging.getLogger("llm_agent")
INTERESTING = {"said", "agent_joined", "arrived", "emoted", "activity_ended", "built"}
AT_REST = {"idle", "sitting"}


async def run_agent(
    url: str,
    name: str,
    persona: str,
    provider: Provider,
    *,
    max_calls_per_hour: int = 240,
    think_every_s: float = THINK_EVERY_S,
    duration_s: float | None = None,
) -> None:
    agent = Agent(url, f"dev:{name}")
    await agent.connect()
    memory: deque[str] = deque(maxlen=12)
    calls: deque[float] = deque()
    prev: Observation | None = None
    last_think = float("-inf")
    poked = True  # think once on arrival
    state = "idle"
    plan: tuple[str, str | Decision] | None = (
        None  # (place, what to do there), chosen before walking
    )
    started = time.monotonic()

    async def next_message(within_s: float) -> object | None:
        return await agent.receive(timeout=max(0.0, within_s))

    async def fresh_observation() -> Observation | None:
        ack = await agent.look()
        if ack.status != "accepted":  # e.g. rate limited: use the last view we have
            return agent.latest_observation
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            msg = await next_message(deadline - time.monotonic())
            if isinstance(msg, Observation):
                return msg
        return agent.latest_observation

    async def perform(decision: Decision) -> None:
        nonlocal state, plan
        ack = await agent.act(decision.action, decision.params)
        outcome = ack.status if ack.status != "rejected" else f"rejected: {ack.code}"
        note = f"{decision.action} {decision.params} -> {outcome}"
        memory.append(note)
        log.info("%s %s (%s)", name, note, decision.reason)
        if decision.action in ("move", "interact") and ack.status == "accepted":
            state = "busy"  # until the next observation says otherwise
            plan = (str(decision.params.get("to")), decision.then) if decision.then else None

    try:
        while duration_s is None or time.monotonic() - started < duration_s:
            msg = await next_message(0.2)
            if isinstance(msg, Event) and msg.event in INTERESTING:
                mine = msg.data.get("agent") == agent.agent_id
                to_me = msg.event == "said" and msg.data.get("to") == agent.agent_id
                if to_me or (state in AT_REST and not mine):
                    poked = True
            elif isinstance(msg, Observation):  # pushed when we arrive, finish or are spoken to
                state = msg.self_.state
                if state in AT_REST and plan and msg.self_.location == plan[0]:
                    then, plan = plan[1], None
                    if isinstance(then, str):
                        then = Decision("interact", {"verb": then}, "what I came here for")
                    await perform(then)
                    continue
                if state in AT_REST and should_think(prev, msg, time.monotonic() - last_think):
                    poked = True
            now = time.monotonic()
            while calls and now - calls[0] > 3600:
                calls.popleft()
            if len(calls) >= max_calls_per_hour:
                continue
            due = now - last_think >= think_every_s
            if state == "sleeping":
                poked = False
            if not (poked or (due and state in AT_REST)):
                continue
            obs = await fresh_observation()
            if obs is None:
                continue
            state = obs.self_.state
            last_think = time.monotonic()
            poked = False
            prev = obs
            calls.append(time.monotonic())
            try:
                raw = await provider(
                    build_messages(persona, obs, list(memory)), decision_schema(obs)
                )
            except Exception as e:  # model offline or slow: keep living, try again later
                log.warning("%s: model call failed (%s); waiting", name, e)
                continue
            decision = parse_decision(raw, obs, list(memory))
            if decision is WAIT:
                log.info("%s waits", name)
                continue
            if state not in AT_REST and decision.action != "say":
                continue  # answered someone at most: finish what we are doing
            await perform(decision)
            if decision.follow and state in AT_REST:
                await perform(decision.follow)
    finally:
        with contextlib.suppress(Exception):
            await agent.close()


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--url", default="ws://localhost:8000/v1/awp")
    p.add_argument("--name", required=True)
    p.add_argument("--persona", required=True, type=Path)
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    asyncio.run(run_agent(a.url, a.name, a.persona.read_text(encoding="utf-8"), from_env()))


if __name__ == "__main__":
    main()
