import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import insert, select, update

from agentworld_server.persistence.pg import PgStore
from agentworld_server.persistence.tables import actions, agents, events, owners
from agentworld_server.world.sim import AckResult, Intent, TickResult, WorldEvent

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
        at = datetime.now(UTC)  # recent, or it is outside the dedupe window
        result = TickResult(
            tick=1,
            acks=[ack],
            events=[_event(41, agent_id), _event(42, agent_id)],
            actions=[(intent, ack)],
            at=at,
        )
        await store.persist_tick(result)
        await store.persist_tick(TickResult(tick=2, actions=[(intent, ack)]))  # no conflict error
        assert await store.load_max_seq() == 42
        assert (agent_id, intent.action_id) in await store.load_seen_actions()
        async with store.engine.connect() as conn:
            stored_at = (await conn.execute(select(events.c.at).where(events.c.seq == 41))).scalar()
        assert stored_at == at  # same timestamp the clients were sent

        # action ids older than the dedupe window are not loaded back into memory
        old = Intent(agent_id, "01JFB7Q2K8M3X9Z4C6V1N0P5RZ", "wait", {})
        await store.persist_tick(TickResult(tick=3, actions=[(old, ack)]))
        async with store.engine.begin() as conn:
            await conn.execute(
                update(actions)
                .where(actions.c.action_id == old.action_id)
                .values(received_at=datetime.now(UTC) - timedelta(days=2))
            )
        assert (agent_id, old.action_id) not in await store.load_seen_actions()

        # a dev token must not claim an agent that another owner registered
        async with store.engine.begin() as conn:
            await conn.execute(insert(owners).values(id="own_alice", display_name="Alice"))
            await conn.execute(
                insert(agents).values(id="agt_alice", owner_id="own_alice", name="alice")
            )
        assert await store.ensure_dev_agent("alice") is None

        # signing up, whatever the capitals; keys; lives
        assert await store.register_agent("ALICE", "own_x", "h0") is None
        nova = await store.register_agent("Nova", "own_nova", "h1")
        assert nova is not None
        assert await store.agent_for_key("h1") == (nova, "Nova")
        assert await store.replace_key("h1", "h2") == nova
        assert await store.agent_for_key("h1") is None
        assert await store.replace_key("h1", "h3") is None
        await store.save_lives({nova: {"money": 5}})
        await store.save_lives({nova: {"money": 6}})
        assert await store.load_lives() == {nova: {"money": 6}}
    finally:
        await store.close()
