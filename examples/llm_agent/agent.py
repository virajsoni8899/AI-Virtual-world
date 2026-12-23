"""Run one AI agent in Agent World.

    cd examples/llm_agent && uv run python agent.py --name wren --persona personas/wren.md

The loop: watch the world; when something changes (someone speaks, arrives, or 15 s pass), get a
fresh look, ask the model for one action, send it, remember how it went. One model call at a time.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import time
from collections import deque
from pathlib import Path

from brain import THINK_EVERY_S, WAIT, build_messages, parse_decision, should_think
from providers import Provider, from_env

from agentworld import Agent
from awp import Event, Observation

log = logging.getLogger("llm_agent")
INTERESTING = {"said", "agent_joined", "arrived", "emoted"}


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

    try:
        while duration_s is None or time.monotonic() - started < duration_s:
            msg = await next_message(0.2)
            if isinstance(msg, Event) and msg.event in INTERESTING:
                if msg.data.get("agent") != agent.agent_id or msg.event == "arrived":
                    poked = True
            elif isinstance(msg, Observation):  # pushed when we arrive or are spoken to
                if should_think(prev, msg, time.monotonic() - last_think):
                    poked = True
            now = time.monotonic()
            while calls and now - calls[0] > 3600:
                calls.popleft()
            if len(calls) >= max_calls_per_hour:
                continue
            due = now - last_think >= think_every_s
            if not (poked or due):
                continue
            obs = await fresh_observation()
            if obs is None:
                continue
            last_think = time.monotonic()
            poked = False
            prev = obs
            calls.append(time.monotonic())
            try:
                raw = await provider(build_messages(persona, obs, list(memory)), _schema())
            except Exception as e:  # model offline or slow: keep living, try again later
                log.warning("%s: model call failed (%s); waiting", name, e)
                continue
            decision = parse_decision(raw, obs, list(memory))
            if decision is WAIT:
                log.info("%s waits", name)
                continue
            ack = await agent.act(decision.action, decision.params)
            outcome = ack.status if ack.status != "rejected" else f"rejected: {ack.code}"
            note = f"{decision.action} {decision.params} -> {outcome}"
            memory.append(note)
            log.info("%s %s (%s)", name, note, decision.reason)
    finally:
        with contextlib.suppress(Exception):
            await agent.close()


def _schema() -> dict[str, object]:
    from brain import DECISION_SCHEMA

    return DECISION_SCHEMA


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
