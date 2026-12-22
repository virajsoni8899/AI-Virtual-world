import os
import subprocess
import sys
from pathlib import Path

import pytest

from agentworld.persistence.pg import PgStore
from agentworld.world.sim import AckResult, Intent, TickResult, WorldEvent

DB_URL = os.environ.get("AW_TEST_DATABASE_URL")
SERVER_DIR = Path(__file__).resolve().parents[1]

pytestmark = [
    pytest.mark.pg,
    pytest.mark.skipif(not DB_URL, reason="AW_TEST_DATABASE_URL not set"),
]


def _migrate() -> None:
    env = {**os.environ, "AW_DATABASE_URL": DB_URL or ""}
    for cmd in (["downgrade", "base"], ["upgrade", "head"]):
        subprocess.run([sys.executable, "-m", "alembic", *cmd], cwd=SERVER_DIR, env=env, check=True)


def _event(seq: int, actor: str) -> WorldEvent:
    return WorldEvent(seq, 1, "arrived", actor, "loc:cafe", (actor,), {"at": "node:x"})


async def test_migration_and_persist() -> None:
    _migrate()
    store = PgStore(DB_URL or "")
    try:
        agent_id = await store.ensure_dev_agent("wren")
        assert agent_id.startswith("agt_")
        assert await store.ensure_dev_agent("wren") == agent_id
        intent = Intent(agent_id, "01JFB7Q2K8M3X9Z4C6V1N0P5RT", "move", {"to": "loc:cafe"})
        ack = AckResult(agent_id, intent.action_id, "accepted")
        result = TickResult(
            tick=1,
            acks=[ack],
            events=[_event(41, agent_id), _event(42, agent_id)],
            actions=[(intent, ack)],
        )
        await store.persist_tick(result)
        await store.persist_tick(TickResult(tick=2, actions=[(intent, ack)]))  # no conflict error
        assert await store.load_max_seq() == 42
        assert (agent_id, intent.action_id) in await store.load_seen_actions()
        assert (await store.load_agent_names())[agent_id] == "wren"
    finally:
        await store.close()
