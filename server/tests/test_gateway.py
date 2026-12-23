import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketTestSession
from starlette.websockets import WebSocketDisconnect

from agentworld_server.app import create_app
from agentworld_server.settings import Settings
from awp import new_action_id

Msg = dict[str, Any]
_IDS: dict[str, str] = {}


def aid(label: str) -> str:
    """A stable ULID per readable test label."""
    return _IDS.setdefault(label, new_action_id())


@pytest.fixture
def client(tiny_city_path: Path) -> Iterator[TestClient]:
    s = Settings(env="dev", database_url=None, city_path=tiny_city_path, tick_hz=100)
    with TestClient(create_app(s)) as c:
        yield c


def hello(ws: WebSocketTestSession, name: str = "wren", versions: list[str] | None = None) -> None:
    ws.send_json(
        {"v": "0.1", "type": "hello", "token": f"dev:{name}", "versions": versions or ["0.1"]}
    )


def act(ws: WebSocketTestSession, label: str, to: str) -> None:
    ws.send_json(
        {"v": "0.1", "type": "act", "action_id": aid(label), "action": "move", "params": {"to": to}}
    )


def read_until(ws: WebSocketTestSession, pred: Callable[[Msg], bool], limit: int = 500) -> Msg:
    for _ in range(limit):
        msg: Msg = ws.receive_json()
        if msg.get("type") == "ping":
            ws.send_json({"v": "0.1", "type": "pong", "nonce": msg["nonce"]})
            continue
        if pred(msg):
            return msg
    raise AssertionError("expected message never arrived")


def is_event(kind: str) -> Callable[[Msg], bool]:
    return lambda m: m.get("type") == "event" and m.get("event") == kind


def join(ws: WebSocketTestSession, name: str = "wren") -> Msg:
    hello(ws, name)
    welcome = read_until(ws, lambda m: m["type"] == "welcome")
    read_until(ws, lambda m: m["type"] == "observation")
    return welcome


def test_hello_welcome_observation(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        hello(ws)
        welcome = ws.receive_json()
        assert welcome["type"] == "welcome"
        assert welcome["agent"]["name"] == "wren"
        assert welcome["agent"]["id"].startswith("agt_")
        assert welcome["resumed"] is False
        obs = ws.receive_json()
        assert obs["type"] == "observation"
        assert obs["self"]["name"] == "wren"


def test_act_move_ack_and_arrive(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        act(ws, "m1", "loc:c")
        ack = read_until(ws, lambda m: m["type"] == "ack")
        assert (ack["action_id"], ack["status"]) == (aid("m1"), "accepted")
        started = read_until(ws, is_event("move_started"))
        assert started["data"]["to"] == "loc:c" and isinstance(started["seq"], int)
        arrived = read_until(ws, is_event("arrived"))
        assert arrived["data"]["place"] == "loc:c"
        obs = read_until(ws, lambda m: m["type"] == "observation")
        assert obs["self"]["location"] == "loc:c"


def test_rejected_ack_has_code(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        act(ws, "bad", "loc:nowhere")
        ack = read_until(ws, lambda m: m["type"] == "ack")
        assert (ack["status"], ack["code"]) == ("rejected", "UNKNOWN_TARGET")


def test_duplicate_over_ws(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        act(ws, "same", "loc:c")
        act(ws, "same", "loc:c")
        first = read_until(ws, lambda m: m["type"] == "ack")
        second = read_until(ws, lambda m: m["type"] == "ack")
        assert [first["status"], second["status"]] == ["accepted", "duplicate"]


def test_bad_version(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        hello(ws, versions=["9.9"])
        err = ws.receive_json()
        assert (err["type"], err["code"]) == ("error", "VERSION_UNSUPPORTED")
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_bad_token(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        ws.send_json({"v": "0.1", "type": "hello", "token": "nope", "versions": ["0.1"]})
        err = ws.receive_json()
        assert (err["type"], err["code"]) == ("error", "AUTH_INVALID")
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_first_message_must_be_hello(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        act(ws, "m1", "loc:c")
        err = ws.receive_json()
        assert (err["type"], err["code"]) == ("error", "AUTH_INVALID")


def test_dev_tokens_refused_in_prod(tiny_city_path: Path) -> None:
    s = Settings(env="prod", database_url=None, city_path=tiny_city_path, tick_hz=100)
    with TestClient(create_app(s)) as c, c.websocket_connect("/v1/awp") as ws:
        hello(ws)
        assert ws.receive_json()["code"] == "AUTH_INVALID"


def test_invalid_after_hello(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        ws.send_text("{nope")
        err = read_until(ws, lambda m: m["type"] == "error")
        assert err["code"] == "INVALID_PARAMS"
        ws.send_text(
            json.dumps({"v": "0.1", "type": "act", "action_id": new_action_id(), "action": "wait"})
        )
        ack = read_until(ws, lambda m: m["type"] == "ack")
        assert ack["status"] == "accepted"


def test_oversize_after_hello(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        ws.send_text(
            json.dumps(
                {
                    "v": "0.1",
                    "type": "act",
                    "action_id": new_action_id(),
                    "action": "wait",
                    "params": {"pad": "x" * 9000},
                }
            )
        )
        assert read_until(ws, lambda m: m["type"] == "error")["code"] == "INVALID_PARAMS"


def test_second_hello_replaces(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as first:
        w1 = join(first)
        with client.websocket_connect("/v1/awp") as second:
            w2 = join(second)
            assert w1["agent"]["id"] == w2["agent"]["id"]
            bye = read_until(first, lambda m: m["type"] == "bye")
            assert bye["reason"] == "replaced"
            act(second, "after", "loc:c")
            assert read_until(second, lambda m: m["type"] == "ack")["status"] == "accepted"


def test_heartbeat_closes_silent_agent(tiny_city_path: Path) -> None:
    s = Settings(
        env="dev", database_url=None, city_path=tiny_city_path, tick_hz=100, ping_interval_s=0.05
    )
    with TestClient(create_app(s)) as c, c.websocket_connect("/v1/awp") as ws:
        hello(ws)
        pings = 0
        with pytest.raises(WebSocketDisconnect) as exc:
            for _ in range(10_000):
                if ws.receive_json().get("type") == "ping":
                    pings += 1  # never answered
        assert pings == 2
        assert exc.value.code == 4408


def test_heartbeat_keeps_answering_agent(tiny_city_path: Path) -> None:
    s = Settings(
        env="dev", database_url=None, city_path=tiny_city_path, tick_hz=100, ping_interval_s=0.05
    )
    with TestClient(create_app(s)) as c, c.websocket_connect("/v1/awp") as ws:
        join(ws)
        seen = 0
        while seen < 5:  # answer five pings, then the session must still work
            msg = ws.receive_json()
            if msg.get("type") == "ping":
                ws.send_json({"v": "0.1", "type": "pong", "nonce": msg["nonce"]})
                seen += 1
        act(ws, "still-here", "loc:c")
        assert read_until(ws, lambda m: m["type"] == "ack")["status"] == "accepted"


def test_spectator_sees_walk(client: TestClient) -> None:
    with client.websocket_connect("/v1/spectate") as spec:
        snap = spec.receive_json()
        assert snap["type"] == "snapshot" and isinstance(snap["seq"], int)
        with client.websocket_connect("/v1/awp") as ws:
            join(ws)
            act(ws, "m1", "loc:c")
            read_until(spec, is_event("move_started"))
            assert read_until(spec, is_event("arrived"))["data"]["place"] == "loc:c"


def test_spectator_snapshot_lists_agents(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        with client.websocket_connect("/v1/spectate") as spec:
            snap = spec.receive_json()
            assert [a["name"] for a in snap["agents"]] == ["wren"]


def test_disconnect_mid_walk(client: TestClient) -> None:
    with client.websocket_connect("/v1/spectate") as spec:
        spec.receive_json()
        with client.websocket_connect("/v1/awp") as ws:
            join(ws)
            act(ws, "m1", "loc:c")
            read_until(ws, lambda m: m["type"] == "ack")
        # agent socket closed; body keeps walking
        assert read_until(spec, is_event("arrived"))["data"]["place"] == "loc:c"
    t1 = client.get("/health").json()["tick"]
    t2 = t1
    for _ in range(200):
        t2 = client.get("/health").json()["tick"]
        if t2 > t1:
            break
    assert t2 > t1


def wait_act() -> dict[str, Any]:
    return {"v": "0.1", "type": "act", "action_id": new_action_id(), "action": "wait"}


def test_rate_limit_rejects_bursts(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        for _ in range(6):  # burst allowance is 5
            ws.send_json(wait_act())
        acks = [read_until(ws, lambda m: m["type"] == "ack") for _ in range(6)]
        statuses = sorted(a["status"] for a in acks)
        assert statuses == ["accepted"] * 5 + ["rejected"]
        assert [a["code"] for a in acks if a["status"] == "rejected"] == ["RATE_LIMITED"]


def test_deep_nesting_after_hello_keeps_session(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        join(ws)
        ws.send_text("[" * 4000)
        assert read_until(ws, lambda m: m["type"] == "error")["code"] == "INVALID_PARAMS"
        ws.send_json(wait_act())
        assert read_until(ws, lambda m: m["type"] == "ack")["status"] == "accepted"


def test_deep_nesting_before_hello_is_refused_cleanly(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as ws:
        ws.send_text("[" * 4000)
        assert ws.receive_json()["code"] == "AUTH_INVALID"


def test_say_over_websocket(client: TestClient) -> None:
    with client.websocket_connect("/v1/awp") as a, client.websocket_connect("/v1/awp") as b:
        join(a, "wren")
        welcome_b = join(b, "ilex")
        b_id = welcome_b["agent"]["id"]
        a.send_json(
            {
                "v": "0.1",
                "type": "act",
                "action_id": new_action_id(),
                "action": "say",
                "params": {"text": "hello ilex", "to": b_id},
            }
        )
        assert read_until(a, lambda m: m["type"] == "ack")["status"] == "accepted"
        heard = read_until(b, is_event("said"))
        assert heard["data"]["to"] == b_id
        assert heard["data"]["text"]["text"] == "hello ilex"
        assert heard["data"]["distance_m"] < 3  # side by side, not on one spot
