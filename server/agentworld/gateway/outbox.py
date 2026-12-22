"""A bounded, per-connection send queue with its own writer task.

The tick loop only ever calls :meth:`Outbox.send`, which never waits. A client that reads too
slowly fills its queue and is disconnected; it can never stall the world for anyone else.
"""

import asyncio
import contextlib
from collections.abc import Callable
from typing import Protocol


class Connection(Protocol):
    async def send_text(self, data: str) -> None: ...

    async def close(self, code: int = 1000, reason: str | None = None) -> None: ...


CLOSE_TOO_SLOW = 1008
CLOSE_SEND_FAILED = 1011


class Outbox:
    def __init__(
        self,
        conn: Connection,
        *,
        maxsize: int = 256,
        send_timeout_s: float = 5.0,
        on_dead: Callable[["Outbox"], None] | None = None,
    ) -> None:
        self.conn = conn
        self.send_timeout_s = send_timeout_s
        self.on_dead = on_dead
        self.alive = True
        self._queue: asyncio.Queue[str | int] = asyncio.Queue(maxsize=maxsize)
        self._task = asyncio.get_running_loop().create_task(self._writer())

    def send(self, text: str) -> None:
        """Queue a message. Never blocks; a full queue disconnects the client."""
        if not self.alive:
            return
        try:
            self._queue.put_nowait(text)
        except asyncio.QueueFull:
            self.kill(CLOSE_TOO_SLOW)

    def close(self, code: int = 1000) -> None:
        """Close after everything already queued has been sent."""
        if not self.alive:
            return
        self.alive = False
        try:
            self._queue.put_nowait(code)
        except asyncio.QueueFull:
            self._abort(code)
        self._notify()

    def kill(self, code: int = CLOSE_SEND_FAILED) -> None:
        """Close now, dropping anything still queued."""
        if not self.alive and self._task.done():
            return
        self.alive = False
        self._abort(code)
        self._notify()

    async def drain(self) -> None:
        await self._queue.join()

    def _abort(self, code: int) -> None:
        self._task.cancel()
        asyncio.get_running_loop().create_task(self._close_conn(code))

    def _notify(self) -> None:
        if self.on_dead is not None:
            cb, self.on_dead = self.on_dead, None
            cb(self)

    async def _close_conn(self, code: int) -> None:
        with contextlib.suppress(Exception):
            await asyncio.wait_for(self.conn.close(code), self.send_timeout_s)

    async def _writer(self) -> None:
        while True:
            item = await self._queue.get()
            try:
                if isinstance(item, int):
                    await self._close_conn(item)
                    return
                try:
                    await asyncio.wait_for(self.conn.send_text(item), self.send_timeout_s)
                except Exception:
                    self.alive = False
                    self._notify()
                    await self._close_conn(CLOSE_SEND_FAILED)
                    return
            finally:
                self._queue.task_done()
