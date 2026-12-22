"""``/v1/awp``: one WebSocket per agent."""

import asyncio
import contextlib
import secrets
from datetime import UTC, datetime

from fastapi import WebSocket, WebSocketDisconnect

from agentworld.settings import Settings
from agentworld.world.sim import Intent
from awp import (
    PROTOCOL_VERSION,
    Act,
    AgentRef,
    Bye,
    Error,
    ErrorCode,
    Hello,
    Limits,
    Ping,
    Pong,
    ProtocolError,
    Welcome,
    dump,
    new_session_id,
    parse_client_message,
)

from .auth import resolve_dev_token
from .hub import Hub

CLOSE_AUTH = 4401
CLOSE_VERSION = 4406
CLOSE_HEARTBEAT = 4408


async def _fail(ws: WebSocket, code: ErrorCode, message: str, close_code: int) -> None:
    with contextlib.suppress(Exception):
        await ws.send_text(dump(Error(code=code, message=message)))
        await ws.close(close_code)


async def _receive_text(ws: WebSocket) -> str:
    msg = await ws.receive()
    if msg["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(msg.get("code", 1000))
    if msg.get("text") is not None:
        return str(msg["text"])
    data = msg.get("bytes") or b""
    return data.decode("utf-8", errors="replace")


async def agent_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    hub: Hub = ws.app.state.hub
    settings: Settings = ws.app.state.settings

    try:
        raw = await asyncio.wait_for(_receive_text(ws), settings.hello_timeout_s)
        first = parse_client_message(raw)
    except TimeoutError:
        await _fail(ws, ErrorCode.AUTH_INVALID, "no hello received", CLOSE_AUTH)
        return
    except ProtocolError as e:
        await _fail(
            ws, ErrorCode.AUTH_INVALID, f"first message must be hello: {e.message}", CLOSE_AUTH
        )
        return
    except WebSocketDisconnect:
        return
    if not isinstance(first, Hello):
        await _fail(ws, ErrorCode.AUTH_INVALID, "first message must be hello", CLOSE_AUTH)
        return
    if PROTOCOL_VERSION not in first.versions:
        await _fail(
            ws, ErrorCode.VERSION_UNSUPPORTED, f"server speaks {PROTOCOL_VERSION}", CLOSE_VERSION
        )
        return
    identity = await resolve_dev_token(first.token, settings, hub.store)
    if identity is None:
        await _fail(ws, ErrorCode.AUTH_INVALID, "invalid token", CLOSE_AUTH)
        return
    agent_id, name = identity

    old = hub.attach_agent(agent_id, ws)
    if old is not None:
        with contextlib.suppress(Exception):
            await old.send_text(dump(Bye(reason="replaced")))
            await old.close(1000)
    hub.spawn(agent_id, name)
    await ws.send_text(
        dump(
            Welcome(
                session_id=new_session_id(),
                agent=AgentRef(id=agent_id, name=name),
                resumed=False,
                server_time=datetime.now(UTC),
                limits=Limits(),
            )
        )
    )
    await ws.send_text(hub.observation(agent_id))

    unanswered = [0]  # pings sent since the last pong

    async def heartbeat() -> None:
        while True:
            await asyncio.sleep(settings.ping_interval_s)
            if unanswered[0] >= 2:  # two missed pings close the session
                await ws.close(CLOSE_HEARTBEAT)
                return
            unanswered[0] += 1
            await ws.send_text(dump(Ping(nonce=secrets.token_hex(4))))

    beat = asyncio.create_task(heartbeat())
    try:
        while True:
            raw = await _receive_text(ws)
            try:
                msg = parse_client_message(raw)
            except ProtocolError as e:
                await ws.send_text(dump(Error(code=e.code, message=e.message)))
                continue
            if isinstance(msg, Act):
                hub.world.submit(Intent(agent_id, msg.action_id, msg.action, msg.params))
            elif isinstance(msg, Pong):
                unanswered[0] = 0
            elif isinstance(msg, Bye):
                await ws.close(1000)
                return
            else:  # a second hello
                await ws.send_text(
                    dump(Error(code=ErrorCode.INVALID_PARAMS, message="already authenticated"))
                )
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        beat.cancel()
        hub.detach_agent(agent_id, ws)
