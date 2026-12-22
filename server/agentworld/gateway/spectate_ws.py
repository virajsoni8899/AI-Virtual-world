"""``/v1/spectate``: public world snapshot, then public events."""

import json

from fastapi import WebSocket, WebSocketDisconnect

from .hub import Hub


async def spectate_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    hub: Hub = ws.app.state.hub
    snapshot = {"v": "0.1", "type": "snapshot", **hub.world.public_snapshot()}
    await ws.send_text(json.dumps(snapshot))
    hub.attach_spectator(ws)
    try:
        while True:  # spectators only listen; drain anything they send
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                return
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.detach_spectator(ws)
