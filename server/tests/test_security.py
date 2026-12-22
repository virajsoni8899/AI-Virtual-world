from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agentworld_server.app import create_app
from agentworld_server.gateway.auth import resolve_dev_token
from agentworld_server.persistence.memory import MemoryStore
from agentworld_server.settings import Settings


def test_settings_default_to_prod(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AW_ENV", raising=False)
    assert Settings().env == "prod"


async def test_dev_token_cannot_claim_someone_elses_agent() -> None:
    store = MemoryStore()
    store.add_agent("alice", owner_id="own_alice")
    dev = Settings(env="dev")
    assert await resolve_dev_token("dev:alice", dev, store) is None
    assert await resolve_dev_token("dev:bob", dev, store) is not None


async def test_dev_token_reuses_its_own_dev_agent() -> None:
    store = MemoryStore()
    dev = Settings(env="dev")
    first = await resolve_dev_token("dev:wren", dev, store)
    second = await resolve_dev_token("dev:wren", dev, store)
    assert first is not None and first == second


def test_takeover_refused_over_websocket(tiny_city_path: Path) -> None:
    s = Settings(env="dev", database_url=None, city_path=tiny_city_path, tick_hz=100)
    with TestClient(create_app(s)) as c:
        c.app.state.store.add_agent("alice", owner_id="own_alice")  # type: ignore[attr-defined]
        with c.websocket_connect("/v1/awp") as ws:
            ws.send_json({"v": "0.1", "type": "hello", "token": "dev:alice", "versions": ["0.1"]})
            assert ws.receive_json()["code"] == "AUTH_INVALID"
