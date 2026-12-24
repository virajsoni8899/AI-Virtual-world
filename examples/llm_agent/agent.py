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
import os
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
from memory import Meeting, Memory
from providers import Provider, from_env

from agentworld import Agent
from awp import Event, Observation

log = logging.getLogger("llm_agent")
INTERESTING = {"said", "agent_joined", "arrived", "emoted", "activity_ended", "built"}
MEMORIES = Path(__file__).resolve().parents[2] / "var" / "memory"  # not in the repository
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
    memory_path: Path | None = None,
    key: str | None = None,
) -> None:
    """``key``: the agent's private key; without one it can only join a server on this computer.

    ``memory_path``: where the agent keeps its memory; ``None``: it forgets when it stops."""
    life = Memory.load(name, memory_path, time.time()) if memory_path else Memory(name)
    agent = Agent(url, key or f"dev:{name}")
    welcome = await agent.connect()
    if welcome.agent.name != name:
        await agent.close()
        raise SystemExit(f"This key belongs to {welcome.agent.name}, not {name}.")
    memory: deque[str] = deque(maxlen=12)
    calls: deque[float] = deque()
    prev: Observation | None = None
    last_think = float("-inf")
    poked = True  # think once on arrival
    state = "idle"
    plan: tuple[str, str | Decision] | None = (
        None  # (place, what to do there), chosen before walking
    )
    meeting: Meeting | None = None  # the promise that matters right now
    started = time.monotonic()

    async def next_message(within_s: float) -> object | None:
        msg = await agent.receive(timeout=max(0.0, within_s))
        if isinstance(msg, Event) and msg.event == "said":
            life.hear(msg.data, time.time())
        elif isinstance(msg, Observation):
            for news in life.see(msg, time.time()):
                log.info("%s %s", name, news)
        return msg

    def keep_memory() -> None:
        if memory_path and life.changed:
            try:
                life.save(memory_path)
            except OSError as e:
                log.warning("%s: could not save its memory (%s)", name, e)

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
        if decision.action == "break_promise":
            if meeting:
                life.break_off(meeting, time.time())
                log.info("%s breaks a promise to %s", name, meeting.promise.who)
            return
        ack = await agent.act(decision.action, decision.params)
        if ack.code == "INVALID_PARAMS" and "reply_to" in decision.params:
            # thinking took so long that the line it answers has gone quiet: say it all the same
            params = {k: v for k, v in decision.params.items() if k != "reply_to"}
            ack = await agent.act(decision.action, params)
        if decision.action == "build" and ack.status == "accepted":
            what = decision.params.get("name") or f"a {decision.params['kind']}"
            life.built(str(what), time.time())
        outcome = ack.status if ack.status != "rejected" else f"rejected: {ack.code}"
        note = f"{decision.action} {decision.params} -> {outcome}"
        memory.append(note)
        log.info("%s %s (%s)", name, note, decision.reason)
        if decision.action in ("move", "interact") and ack.status == "accepted":
            state = "busy"  # until the next observation says otherwise
            plan = (str(decision.params.get("to")), decision.then) if decision.then else None

    try:
        while duration_s is None or time.monotonic() - started < duration_s:
            keep_memory()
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
            meeting = life.meeting(obs, time.time())
            settling = life.settling(obs, time.time())
            asked_by = life.asked_by(obs, time.time())
            try:
                raw = await provider(
                    build_messages(persona, obs, list(memory), life.recall(obs, time.time())),
                    decision_schema(obs, meeting, settling=settling, asked_by=asked_by),
                )
            except Exception as e:  # model offline or slow: keep living, try again later
                log.warning("%s: model call failed (%s); waiting", name, e)
                continue
            decision = parse_decision(
                raw, obs, list(memory), meeting, settling=settling, asked_by=asked_by
            )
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
        keep_memory()


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--url", default="ws://localhost:8000/v1/awp")
    p.add_argument("--name", required=True)
    p.add_argument("--persona", required=True, type=Path)
    p.add_argument("--memory", type=Path, default=MEMORIES, help="folder it keeps its memory in")
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    persona = a.persona.read_text(encoding="utf-8")
    asyncio.run(
        run_agent(
            a.url,
            a.name,
            persona,
            from_env(),
            memory_path=a.memory / f"{a.name}.json",
            key=os.environ.get("AW_AGENT_KEY"),
        )
    )


if __name__ == "__main__":
    main()
