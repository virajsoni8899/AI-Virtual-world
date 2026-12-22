"""End-to-end talk check, raw WebSockets only: talk-a says hello to talk-b, who must hear it.

python examples/raw_ws/talk_check.py --url ws://localhost:8000/v1/awp
"""

import argparse
import asyncio
import json
import sys
from typing import Any

import websockets
from bot import ulid

HEADERS = {"ngrok-skip-browser-warning": "1"}


async def join(url: str, name: str) -> tuple[Any, str]:
    ws = await websockets.connect(url, additional_headers=HEADERS)
    await ws.send(
        json.dumps({"v": "0.1", "type": "hello", "token": f"dev:{name}", "versions": ["0.1"]})
    )
    welcome = json.loads(await ws.recv())
    if welcome.get("type") != "welcome":
        raise RuntimeError(f"{name} refused: {welcome}")
    return ws, welcome["agent"]["id"]


async def run(url: str, limit_s: float) -> int:
    a, _ = await join(url, "talk-a")
    b, b_id = await join(url, "talk-b")
    try:
        # both spawn at the plaza, well within hearing range
        await a.send(
            json.dumps(
                {
                    "v": "0.1",
                    "type": "act",
                    "action_id": ulid(),
                    "action": "say",
                    "params": {"text": "hello talk-b", "to": b_id},
                }
            )
        )
        async with asyncio.timeout(limit_s):
            while True:
                msg = json.loads(await b.recv())
                if msg.get("type") == "ping":
                    await b.send(json.dumps({"v": "0.1", "type": "pong", "nonce": msg["nonce"]}))
                if msg.get("type") == "event" and msg.get("event") == "said":
                    data = msg["data"]
                    if data.get("to") == b_id and data["text"]["text"] == "hello talk-b":
                        print(f"talk complete: talk-b heard talk-a at {data['distance_m']} m")
                        return 0
    except TimeoutError:
        print("timeout: talk-b never heard talk-a")
        return 1
    finally:
        await a.close()
        await b.close()


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--url", default="ws://localhost:8000/v1/awp")
    p.add_argument("--timeout", type=float, default=30)
    a = p.parse_args()
    try:
        return asyncio.run(run(a.url, a.timeout))
    except (OSError, websockets.WebSocketException, RuntimeError) as e:
        print(f"connection failed: {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
