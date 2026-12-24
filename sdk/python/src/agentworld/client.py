"""Async client for the Agent World Protocol (AWP v0.1)."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import websockets
from pydantic import TypeAdapter
from websockets.asyncio.client import ClientConnection

from awp import (
    PROTOCOL_VERSION,
    Ack,
    Bye,
    ClientInfo,
    Error,
    Event,
    Hello,
    Observation,
    Ping,
    Pong,
    ServerMessage,
    Welcome,
    dump,
    new_action_id,
)

log = logging.getLogger("agentworld")

Message = Observation | Event | Error | Bye
_server_adapter: TypeAdapter[Welcome | Observation | Ack | Event | Ping | Error | Bye] = (
    TypeAdapter(ServerMessage)
)
_HEADERS = {"ngrok-skip-browser-warning": "1"}
_CLIENT = ClientInfo(name="agentworld-py", version="0.1.0")


class ConnectionFailed(RuntimeError):
    """The server refused the session (bad token, unsupported version, ...)."""


class Agent:
    """One agent's live connection to the world.

    Actions return the server's :class:`~awp.Ack`. An action whose ack was lost in a network
    drop is resent with the same ``action_id`` after reconnecting, so it runs exactly once.
    """

    def __init__(
        self, url: str, token: str, *, reconnect: bool = True, ack_timeout_s: float = 30.0
    ) -> None:
        self.url = url
        self.token = token
        self.reconnect = reconnect
        self.ack_timeout_s = ack_timeout_s
        self.agent_id: str | None = None
        self.latest_observation: Observation | None = None
        self.last_seq = 0
        self._ws: ClientConnection | None = None
        self._reader: asyncio.Task[None] | None = None
        self._inbox: asyncio.Queue[Message | None] = asyncio.Queue()
        self._pending: dict[str, tuple[str, asyncio.Future[Ack]]] = {}
        self._connected = asyncio.Event()
        self._closing = False

    # --- connection -------------------------------------------------------------------------

    async def connect(self) -> Welcome:
        welcome = await self._open()
        self._reader = asyncio.create_task(self._read_loop())
        return welcome

    async def close(self) -> None:
        self._closing = True
        if self._ws is not None:
            with contextlib.suppress(Exception):
                await self._ws.send(dump(Bye(reason="client_exit")))
                await self._ws.close()
        if self._reader is not None:
            self._reader.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._reader
        for _, fut in self._pending.values():
            if not fut.done():
                fut.cancel()
        self._inbox.put_nowait(None)

    async def drop_connection(self) -> None:
        """Close the socket abruptly, as a network failure would (for testing reconnects)."""
        if self._ws is not None:
            await self._ws.close(code=4000)

    async def _open(self) -> Welcome:
        ws = await websockets.connect(self.url, additional_headers=_HEADERS, max_size=2**20)
        hello = Hello(
            token=self.token,
            versions=[PROTOCOL_VERSION],
            resume_after_seq=self.last_seq or None,
            client=_CLIENT,
        )
        await ws.send(dump(hello))
        first = _server_adapter.validate_json(await ws.recv())
        if not isinstance(first, Welcome):
            await ws.close()
            detail = f"{first.code}: {first.message}" if isinstance(first, Error) else first.type
            raise ConnectionFailed(f"session refused ({detail})")
        self._ws = ws
        self.agent_id = first.agent.id
        self._connected.set()
        for action_id, (payload, fut) in list(self._pending.items()):
            if not fut.done():  # resend with the same id: the server dedupes it
                log.info("resending %s after reconnect", action_id)
                await ws.send(payload)
        return first

    async def _read_loop(self) -> None:
        delay = 1.0
        while not self._closing:
            ws = self._ws
            assert ws is not None
            try:
                async for raw in ws:
                    self._handle(raw)
                    delay = 1.0
            except websockets.ConnectionClosed:
                pass
            if self._closing:
                break
            self._connected.clear()
            if not self.reconnect:
                self._inbox.put_nowait(None)
                return
            while not self._closing:
                try:
                    await asyncio.sleep(delay)
                    await self._open()
                    break
                except (OSError, websockets.WebSocketException, ConnectionFailed) as e:
                    log.warning("reconnect failed (%s); retrying in %.0f s", e, delay)
                    delay = min(delay * 2, 10.0)

    def _handle(self, raw: str | bytes) -> None:
        try:
            msg = _server_adapter.validate_json(raw)
        except ValueError:
            log.warning("ignoring a message this SDK cannot read: %.300s", raw)
            return
        if isinstance(msg, Ping):
            if self._ws is not None:
                asyncio.ensure_future(self._ws.send(dump(Pong(nonce=msg.nonce))))
            return
        if isinstance(msg, Ack):
            entry = self._pending.pop(msg.action_id, None)
            if entry is not None and not entry[1].done():
                entry[1].set_result(msg)
            return
        if isinstance(msg, Welcome):
            return
        if isinstance(msg, Observation):
            self.latest_observation = msg
        if isinstance(msg, Event):
            self.last_seq = max(self.last_seq, msg.seq)
        self._inbox.put_nowait(msg)

    # --- messages ---------------------------------------------------------------------------

    async def messages(self) -> AsyncIterator[Message]:
        """Observations, events, errors and byes, in arrival order.

        Don't wrap ``anext()`` of this iterator in a timeout: cancelling an async generator
        closes it. Use :meth:`receive` with ``timeout`` instead.
        """
        while True:
            msg = await self._inbox.get()
            if msg is None:
                return
            yield msg

    async def receive(self, timeout: float | None = None) -> Message | None:  # noqa: ASYNC109
        """The next message, or ``None`` if ``timeout`` seconds pass (or the connection ended)."""
        try:
            msg = await asyncio.wait_for(self._inbox.get(), timeout)
        except TimeoutError:
            return None
        if msg is None:
            self._inbox.put_nowait(None)  # keep reporting "ended" to later calls
        return msg

    # --- actions ----------------------------------------------------------------------------

    async def act(self, action: str, params: dict[str, Any] | None = None) -> Ack:
        action_id = new_action_id()
        payload = json.dumps(
            {
                "v": PROTOCOL_VERSION,
                "type": "act",
                "action_id": action_id,
                "action": action,
                "params": params or {},
            }
        )
        fut: asyncio.Future[Ack] = asyncio.get_running_loop().create_future()
        self._pending[action_id] = (payload, fut)
        if self._connected.is_set() and self._ws is not None:
            with contextlib.suppress(websockets.ConnectionClosed):
                await self._ws.send(payload)  # if this fails, the reconnect resends it
        try:
            return await asyncio.wait_for(fut, self.ack_timeout_s)
        finally:
            self._pending.pop(action_id, None)

    async def move(self, to: str) -> Ack:
        return await self.act("move", {"to": to})

    async def say(self, text: str, to: str | None = None, reply_to: int | None = None) -> Ack:
        params: dict[str, Any] = {"text": text}
        if to is not None:
            params["to"] = to
        if reply_to is not None:
            params["reply_to"] = reply_to
        return await self.act("say", params)

    async def emote(self, kind: str) -> Ack:
        return await self.act("emote", {"kind": kind})

    async def interact(self, verb: str) -> Ack:
        """Do something your current place offers, such as ``eat`` at the café."""
        return await self.act("interact", {"verb": verb})

    async def build(self, kind: str, name: str | None = None, side: str | None = None) -> Ack:
        """Build on the empty plot you stand on, or a new ``street`` from Town Hall."""
        params = {"kind": kind, "name": name, "side": side}
        return await self.act("build", {k: v for k, v in params.items() if v is not None})

    async def look(self) -> Ack:
        return await self.act("look")

    async def wait(self) -> Ack:
        return await self.act("wait")

    async def stop(self) -> Ack:
        return await self.act("stop")
