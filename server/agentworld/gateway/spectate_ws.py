"""``/v1/spectate``: public world snapshot, then public events."""

import json

from fastapi import WebSocket, WebSocketDisconnect

from .hub import Hub


async def spectate_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    hub: Hub = ws.app.state.hub
    # Snapshot and attach happen together with no await in between, so no tick can slip
    # between them: the spectator sees every event after the snapshot's seq.
    snapshot = json.dumps({"v": "0.1", "type": "snapshot", **hub.world.public_snapshot()})
    box = hub.attach_spectator(ws, first=snapshot)
    try:
        while box.alive:  # spectators only listen; drain anything they send
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                return
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.detach_spectator(box)
