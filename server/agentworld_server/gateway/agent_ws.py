"""``/v1/awp``: one WebSocket per agent."""

import asyncio
import contextlib
import secrets
from datetime import UTC, datetime

from fastapi import WebSocket, WebSocketDisconnect
from starlette.websockets import WebSocketState

from agentworld_server.settings import Settings
from agentworld_server.world.sim import Intent
from awp import (
    PROTOCOL_VERSION,
    Ack,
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

from .auth import is_local, resolve_token
from .hub import Hub
from .ratelimit import TokenBucket

CLOSE_AUTH = 4401
CLOSE_VERSION = 4406
CLOSE_HEARTBEAT = 4408
LIMITS = Limits()
ACTION_BURST = 5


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


async def _handshake(ws: WebSocket, hub: Hub, settings: Settings) -> tuple[str, str] | None:
    try:
        raw = await asyncio.wait_for(_receive_text(ws), settings.hello_timeout_s)
        first = parse_client_message(raw)
    except TimeoutError:
        await _fail(ws, ErrorCode.AUTH_INVALID, "no hello received", CLOSE_AUTH)
        return None
    except ProtocolError as e:
        msg = f"first message must be hello: {e.message}"
        await _fail(ws, ErrorCode.AUTH_INVALID, msg, CLOSE_AUTH)
        return None
    except WebSocketDisconnect:
        return None
    if not isinstance(first, Hello):
        await _fail(ws, ErrorCode.AUTH_INVALID, "first message must be hello", CLOSE_AUTH)
        return None
    if PROTOCOL_VERSION not in first.versions:
        msg = f"server speaks {PROTOCOL_VERSION}"
        await _fail(ws, ErrorCode.VERSION_UNSUPPORTED, msg, CLOSE_VERSION)
        return None
    local = is_local(
        ws.client.host if ws.client else None, ws.headers, trust_network=settings.dev_from_network
    )
    identity = await resolve_token(first.token, settings, hub.store, local=local)
    if identity is None:
        await _fail(ws, ErrorCode.AUTH_INVALID, "invalid token", CLOSE_AUTH)
        return None
    return identity


async def agent_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    hub: Hub = ws.app.state.hub
    settings: Settings = ws.app.state.settings
    identity = await _handshake(ws, hub, settings)
    if identity is None:
        return
    agent_id, name = identity

    # From here on every send goes through the outbox, so it never blocks or raises here.
    box = hub.attach_agent(agent_id, ws)
    hub.spawn(agent_id, name)
    box.send(
        dump(
            Welcome(
                session_id=new_session_id(),
                agent=AgentRef(id=agent_id, name=name),
                resumed=False,
                server_time=datetime.now(UTC),
                limits=LIMITS,
            )
        )
    )
    box.send(hub.observation(agent_id))
    bucket = TokenBucket(LIMITS.actions_per_min, ACTION_BURST)
    unanswered = [0]  # pings sent since the last pong

    async def heartbeat() -> None:
        while box.alive:
            await asyncio.sleep(settings.ping_interval_s)
            if unanswered[0] >= 2:  # two missed pings close the session
                box.close(CLOSE_HEARTBEAT)
                return
            unanswered[0] += 1
            box.send(dump(Ping(nonce=secrets.token_hex(4))))

    beat = asyncio.create_task(heartbeat())
    try:
        while box.alive:
            raw = await _receive_text(ws)
            try:
                msg = parse_client_message(raw)
            except ProtocolError as e:
                box.send(dump(Error(code=e.code, message=e.message)))
                continue
            if isinstance(msg, Act):
                if not bucket.allow():
                    box.send(
                        dump(
                            Ack(
                                action_id=msg.action_id,
                                status="rejected",
                                code=ErrorCode.RATE_LIMITED,
                                message=f"limit is {LIMITS.actions_per_min} actions per minute",
                            )
                        )
                    )
                    continue
                hub.world.submit(Intent(agent_id, msg.action_id, msg.action, msg.params))
            elif isinstance(msg, Pong):
                unanswered[0] = 0
            elif isinstance(msg, Bye):
                break
            else:  # a second hello
                box.send(
                    dump(Error(code=ErrorCode.INVALID_PARAMS, message="already authenticated"))
                )
    except WebSocketDisconnect:
        pass
    except RuntimeError:
        # Starlette raises RuntimeError when receiving on a socket we already closed
        # (session replaced, heartbeat timeout). Anything else is a real bug.
        if ws.application_state == WebSocketState.CONNECTED and box.alive:
            raise
    finally:
        beat.cancel()
        hub.detach_agent(agent_id, box)
