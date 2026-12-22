"""Raw-WebSocket test bot: joins with a dev token and walks a route of places.

It uses only `websockets` and `json` (no SDK), so it doubles as a protocol smoke test.
It is a test tool, not a world inhabitant.

    python examples/raw_ws/bot.py --url ws://localhost:8000/v1/awp --name raw-bot \
        --route loc:cafe,loc:library,loc:plaza --timeout 300
"""

import argparse
import asyncio
import json
import secrets
import sys
import time

import websockets

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid() -> str:
    """A ULID string (48-bit ms timestamp + 80 random bits), without extra dependencies."""
    value = (int(time.time() * 1000) << 80) | secrets.randbits(80)
    return "".join(CROCKFORD[(value >> (5 * i)) & 31] for i in reversed(range(26)))


async def run(url: str, name: str, route: list[str], limit_s: float) -> int:
    headers = {"ngrok-skip-browser-warning": "1"}
    async with websockets.connect(url, additional_headers=headers) as ws:
        await ws.send(
            json.dumps(
                {
                    "v": "0.1",
                    "type": "hello",
                    "token": f"dev:{name}",
                    "versions": ["0.1"],
                    "client": {"name": "raw_ws-bot", "version": "0.1.0"},
                }
            )
        )
        arrived = 0
        pending: str | None = None  # action_id of the move in flight
        stop_index = 0

        async def send_next() -> None:
            nonlocal pending
            pending = ulid()
            await ws.send(
                json.dumps(
                    {
                        "v": "0.1",
                        "type": "act",
                        "action_id": pending,
                        "action": "move",
                        "params": {"to": route[stop_index]},
                    }
                )
            )

        deadline = asyncio.get_running_loop().time() + limit_s
        while True:
            left = deadline - asyncio.get_running_loop().time()
            if left <= 0:
                print(f"timeout: {arrived}/{len(route)} arrived")
                return 1
            try:
                msg = json.loads(await asyncio.wait_for(ws.recv(), left))
            except TimeoutError:
                print(f"timeout: {arrived}/{len(route)} arrived")
                return 1
            kind = msg.get("type")
            print("<-", json.dumps(msg)[:200])
            if kind == "ping":
                await ws.send(json.dumps({"v": "0.1", "type": "pong", "nonce": msg["nonce"]}))
            elif kind == "error":
                print(f"server error: {msg['code']}: {msg['message']}")
                return 1
            elif kind == "observation" and pending is None and stop_index == 0 and arrived == 0:
                await send_next()
            elif kind == "ack" and msg["action_id"] == pending and msg["status"] != "accepted":
                print(f"move rejected: {msg.get('code')}")
                return 1
            elif kind == "event" and msg["event"] == "arrived" and pending is not None:
                if msg["data"].get("place") == route[stop_index]:
                    arrived += 1
                    stop_index += 1
                    pending = None
                    if stop_index == len(route):
                        print(f"route complete: {arrived}/{len(route)} arrived")
                        await ws.send(
                            json.dumps({"v": "0.1", "type": "bye", "reason": "client_exit"})
                        )
                        return 0
                    await send_next()


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--url", default="ws://localhost:8000/v1/awp")
    p.add_argument("--name", default="raw-bot")
    p.add_argument("--route", default="loc:cafe,loc:library,loc:plaza")
    p.add_argument("--timeout", type=float, default=300)
    a = p.parse_args()
    try:
        return asyncio.run(run(a.url, a.name, a.route.split(","), a.timeout))
    except (OSError, websockets.WebSocketException) as e:
        print(f"connection failed: {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
