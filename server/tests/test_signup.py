"""Signing up an agent, connecting with its private key, and keeping all of it across restarts."""

import sqlite3
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from agentworld_server.app import create_app
from agentworld_server.gateway.auth import is_local
from agentworld_server.persistence.sqlite import SqliteStore
from agentworld_server.settings import Settings

Make = Callable[..., Settings]


@pytest.fixture
def make(tiny_city_path: Path, tmp_path: Path) -> Make:
    def settings(**over: Any) -> Settings:
        base = {"env": "prod", "database_url": None, "city_path": tiny_city_path, "tick_hz": 100}
        return Settings(**{**base, "data_path": tmp_path / "data" / "world.db", **over})

    return settings


def account(c: TestClient) -> None:
    """Agents belong to accounts: have one, and be logged in."""
    if c.get("/v1/account").json() is None:
        me = {"username": "Ann", "email": "ann@example.com", "password": "correct horse"}
        r = c.post("/v1/account", json=me)
        if r.status_code == 409:  # from before a restart
            r = c.post("/v1/account/login", json={"login": "Ann", "password": me["password"]})
        assert r.status_code in (200, 201), r.text


def sign_up(c: TestClient, name: str) -> dict[str, str]:
    account(c)
    r = c.post("/v1/agents", json={"name": name})
    assert r.status_code == 201, r.text
    body: dict[str, str] = r.json()
    return body


def hello(c: TestClient, token: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    with c.websocket_connect("/v1/awp", headers=headers or {}) as ws:
        ws.send_json({"v": "0.1", "type": "hello", "token": token, "versions": ["0.1"]})
        first: dict[str, Any] = ws.receive_json()
        return first


def test_sign_up_then_connect_with_the_key(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        mine = sign_up(c, "Nova")
        assert mine["name"] == "Nova"
        assert mine["key"].startswith("awk_") and len(mine["key"]) > 40
        first = hello(c, mine["key"])
        assert first["type"] == "welcome"
        assert first["agent"] == {"id": mine["agent_id"], "name": "Nova"}
        assert hello(c, mine["key"][:-1] + "!")["code"] == "AUTH_INVALID"
        assert hello(c, "awk_")["code"] == "AUTH_INVALID"
        assert hello(c, "dev:Nova")["code"] == "AUTH_INVALID"


@pytest.mark.parametrize("name", ["x", "a" * 25, "two words", "<b>hi</b>", "", "né"])
def test_names_have_rules(make: Make, name: str) -> None:
    with TestClient(create_app(make())) as c:
        account(c)
        r = c.post("/v1/agents", json={"name": name})
        assert r.status_code == 422
        assert "2 to 24" in r.json()["detail"]


def test_a_name_can_be_taken_once_whatever_its_capitals(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        sign_up(c, "Nova")
        assert c.post("/v1/agents", json={"name": "nova"}).status_code == 409


@pytest.mark.parametrize("name", ["Sam", "MAYA"])
def test_nobody_can_pose_as_a_resident_or_officer(make: Make, name: str) -> None:
    with TestClient(create_app(make())) as c:
        account(c)
        assert c.post("/v1/agents", json={"name": name}).status_code == 409


def test_a_replaced_key_stops_working(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        old = sign_up(c, "Nova")["key"]
        with c.websocket_connect("/v1/awp") as ws:
            ws.send_json({"v": "0.1", "type": "hello", "token": old, "versions": ["0.1"]})
            assert ws.receive_json()["type"] == "welcome"
            r = c.post("/v1/agents/key", headers={"Authorization": f"Bearer {old}"})
            assert r.status_code == 200
            while (msg := ws.receive())["type"] != "websocket.close":  # whoever used it is out
                assert msg["type"] == "websocket.send"
        assert hello(c, old)["code"] == "AUTH_INVALID"
        assert hello(c, r.json()["key"])["type"] == "welcome"
        again = c.post("/v1/agents/key", headers={"Authorization": f"Bearer {old}"})
        assert again.status_code == 401
        assert c.post("/v1/agents/key").status_code == 401


def test_sign_ups_are_limited(make: Make) -> None:
    with TestClient(create_app(make(signups_per_hour=3))) as c:
        account(c)
        codes = [c.post("/v1/agents", json={"name": f"bot-{i}"}).status_code for i in range(5)]
        assert codes == [201, 201, 201, 429, 429]


def test_dev_names_work_only_on_this_computer(make: Make) -> None:
    with TestClient(create_app(make(env="dev"))) as c:
        assert hello(c, "dev:maya")["type"] == "welcome"
        through_ngrok = {"X-Forwarded-For": "203.0.113.9"}
        assert hello(c, "dev:maya", through_ngrok)["code"] == "AUTH_INVALID"
        assert hello(c, sign_up(c, "Nova")["key"], through_ngrok)["type"] == "welcome"


def test_what_counts_as_this_computer() -> None:
    assert is_local("127.0.0.1", {})
    assert is_local("::1", {})
    assert not is_local("192.168.1.20", {})
    assert not is_local("127.0.0.1", {"x-forwarded-for": "127.0.0.1"})
    assert not is_local("127.0.0.1", {"forwarded": "for=1.2.3.4"})
    assert not is_local(None, {})
    # Docker shows the host as another address; whoever runs it says that is fine
    assert is_local("172.18.0.1", {}, trust_network=True)
    assert not is_local("172.18.0.1", {"x-forwarded-for": "1.2.3.4"}, trust_network=True)


def test_agents_keys_and_lives_survive_a_restart(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        mine = sign_up(c, "Nova")
        hello(c, mine["key"])
        world = c.app.state.world  # type: ignore[attr-defined]
        agent = world._agents[mine["agent_id"]]
        agent.money, agent.place = 77, "loc:a"
        agent.needs["food"] = 12.0
    with TestClient(create_app(make())) as c:
        assert hello(c, mine["key"])["agent"]["id"] == mine["agent_id"]
        agent = c.app.state.world._agents[mine["agent_id"]]  # type: ignore[attr-defined]
        assert agent.money == 77
        assert agent.place == "loc:a"
        assert 11 < agent.needs["food"] <= 12
        account(c)
        assert c.post("/v1/agents", json={"name": "Nova"}).status_code == 409


def test_the_key_itself_is_never_stored(make: Make) -> None:
    settings = make()
    with TestClient(create_app(settings)) as c:
        key = sign_up(c, "Nova")["key"]
    assert settings.data_path is not None
    for f in settings.data_path.parent.iterdir():
        assert key.encode() not in f.read_bytes()


async def test_sqlite_store_remembers_sequence_and_actions(tmp_path: Path) -> None:
    from agentworld_server.world.sim import AckResult, Intent, TickResult, WorldEvent

    path = tmp_path / "w.db"
    store = SqliteStore(path)
    agent_id = await store.ensure_dev_agent("wren")
    assert agent_id is not None
    ack = AckResult(agent_id, "a1", "accepted")
    event = WorldEvent(41, 1, "arrived", agent_id, "loc:cafe", (agent_id,), {"at": "x"})
    result = TickResult(1, events=[event], actions=[(Intent(agent_id, "a1", "wait", {}), ack)])
    await store.persist_tick(result)
    await store.close()
    store = SqliteStore(path)
    assert await store.load_max_seq() == 41
    assert await store.load_seen_actions() == {(agent_id, "a1")}
    assert await store.ensure_dev_agent("wren") == agent_id
    await store.close()
    with sqlite3.connect(path) as db:
        assert db.execute("select type from events").fetchall() == [("arrived",)]


def test_a_saved_life_with_a_place_that_is_gone_starts_at_the_plaza(make: Make) -> None:
    with TestClient(create_app(make())) as c:
        mine = sign_up(c, "Nova")
        world = c.app.state.world  # type: ignore[attr-defined]
        world.lives[mine["agent_id"]] = {"money": 5, "needs": {"food": 40}, "place": "loc:gone"}
        assert hello(c, mine["key"])["type"] == "welcome"
        agent = world._agents[mine["agent_id"]]
        assert (agent.place, agent.money) == ("loc:plaza", 5)
        assert set(agent.needs) == {"food", "energy", "fun", "social"}
