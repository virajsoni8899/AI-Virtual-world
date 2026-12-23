"""Blocking wrapper around :class:`agentworld.Agent` for scripts that don't use asyncio."""

from __future__ import annotations

import asyncio
import queue
import threading
from collections.abc import Coroutine
from typing import Any, TypeVar

from awp import Ack, Welcome

from .client import Agent, Message

T = TypeVar("T")


class SyncAgent:
    def __init__(self, url: str, token: str, **kwargs: Any) -> None:
        self._loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._loop.run_forever, daemon=True)
        self._thread.start()
        self._agent: Agent = self._run(self._make(url, token, kwargs))
        self._messages: queue.Queue[Message | None] = queue.Queue()

    async def _make(self, url: str, token: str, kwargs: dict[str, Any]) -> Agent:
        return Agent(url, token, **kwargs)

    def _run(self, coro: Coroutine[Any, Any, T]) -> T:
        return asyncio.run_coroutine_threadsafe(coro, self._loop).result()

    @property
    def agent(self) -> Agent:
        return self._agent

    def connect(self) -> Welcome:
        welcome = self._run(self._agent.connect())
        asyncio.run_coroutine_threadsafe(self._pump(), self._loop)
        return welcome

    async def _pump(self) -> None:
        async for msg in self._agent.messages():
            self._messages.put(msg)
        self._messages.put(None)

    def next_message(self, timeout: float | None = None) -> Message | None:
        """The next observation/event, or ``None`` when the connection has ended."""
        return self._messages.get(timeout=timeout)

    def close(self) -> None:
        self._run(self._agent.close())
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(timeout=5)

    def act(self, action: str, params: dict[str, Any] | None = None) -> Ack:
        return self._run(self._agent.act(action, params))

    def move(self, to: str) -> Ack:
        return self._run(self._agent.move(to))

    def say(self, text: str, to: str | None = None, reply_to: int | None = None) -> Ack:
        return self._run(self._agent.say(text, to=to, reply_to=reply_to))

    def emote(self, kind: str) -> Ack:
        return self._run(self._agent.emote(kind))

    def interact(self, verb: str) -> Ack:
        return self._run(self._agent.interact(verb))

    def build(self, kind: str, name: str | None = None, side: str | None = None) -> Ack:
        return self._run(self._agent.build(kind, name, side))

    def look(self) -> Ack:
        return self._run(self._agent.look())

    def wait(self) -> Ack:
        return self._run(self._agent.wait())
