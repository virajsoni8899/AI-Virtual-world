from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import Insert, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from agentworld_server.world.sim import TickResult
from awp import new_agent_id

from .store import DEDUPE_WINDOW_HOURS, DEV_OWNER_ID
from .tables import actions, agent_keys, agents, events, lives, owners


def _async_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url.removeprefix("postgresql://")
    return url


def _key(agent_id: str, key_hash: str) -> Insert:
    return insert(agent_keys).values(id=key_hash[:32], agent_id=agent_id, key_hash=key_hash)


class PgStore:
    def __init__(self, url: str) -> None:
        self.engine: AsyncEngine = create_async_engine(_async_url(url), pool_size=5)

    async def load_max_seq(self) -> int:
        async with self.engine.connect() as conn:
            value = (await conn.execute(select(func.max(events.c.seq)))).scalar()
        return int(value or 0)

    async def load_seen_actions(self) -> set[tuple[str, str]]:
        since = datetime.now(UTC) - timedelta(hours=DEDUPE_WINDOW_HOURS)
        async with self.engine.connect() as conn:
            rows = await conn.execute(
                select(actions.c.agent_id, actions.c.action_id).where(
                    actions.c.received_at >= since
                )
            )
            return {(r.agent_id, r.action_id) for r in rows}

    async def ensure_dev_agent(self, name: str) -> str | None:
        async with self.engine.begin() as conn:
            await conn.execute(
                insert(owners)
                .values(id=DEV_OWNER_ID, display_name="Local developer")
                .on_conflict_do_nothing()
            )
            await conn.execute(
                insert(agents)
                .values(id=new_agent_id(), owner_id=DEV_OWNER_ID, name=name)
                .on_conflict_do_nothing()
            )
            row = (
                await conn.execute(
                    select(agents.c.id, agents.c.owner_id).where(
                        func.lower(agents.c.name) == name.lower()
                    )
                )
            ).one()
        return str(row.id) if row.owner_id == DEV_OWNER_ID else None

    async def register_agent(self, name: str, owner_id: str, key_hash: str) -> str | None:
        agent_id = new_agent_id()
        try:
            async with self.engine.begin() as conn:
                await conn.execute(insert(owners).values(id=owner_id, display_name=name))
                await conn.execute(insert(agents).values(id=agent_id, owner_id=owner_id, name=name))
                await conn.execute(_key(agent_id, key_hash))
        except IntegrityError:
            return None
        return agent_id

    async def agent_for_key(self, key_hash: str) -> tuple[str, str] | None:
        query = (
            select(agents.c.id, agents.c.name)
            .join(agent_keys, agent_keys.c.agent_id == agents.c.id)
            .where(agent_keys.c.key_hash == key_hash)
        )
        async with self.engine.connect() as conn:
            row = (await conn.execute(query)).first()
        return (str(row.id), str(row.name)) if row else None

    async def replace_key(self, old_hash: str, new_hash: str) -> str | None:
        found = await self.agent_for_key(old_hash)
        if found is None:
            return None
        async with self.engine.begin() as conn:
            await conn.execute(delete(agent_keys).where(agent_keys.c.agent_id == found[0]))
            await conn.execute(_key(found[0], new_hash))
        return found[0]

    async def load_lives(self) -> dict[str, dict[str, Any]]:
        async with self.engine.connect() as conn:
            return {r.agent_id: r.data for r in await conn.execute(select(lives))}

    async def save_lives(self, lives_by_id: dict[str, dict[str, Any]]) -> None:
        rows = [{"agent_id": i, "data": life} for i, life in lives_by_id.items()]
        stmt = insert(lives)
        stmt = stmt.on_conflict_do_update(
            index_elements=["agent_id"], set_={"data": stmt.excluded.data}
        )
        async with self.engine.begin() as conn:
            await conn.execute(stmt, rows)

    async def persist_tick(self, result: TickResult) -> None:
        if not result.events and not result.actions:
            return
        at = result.at or datetime.now(UTC)
        event_rows: list[dict[str, Any]] = [
            {
                "seq": e.seq,
                "at": at,
                "type": e.type,
                "actor_id": e.actor_id,
                "location_id": e.location_id,
                "audience": list(e.audience),
                "data": e.data,
            }
            for e in result.events
        ]
        action_rows: list[dict[str, Any]] = [
            {
                "agent_id": i.agent_id,
                "action_id": i.action_id,
                "action": i.action,
                "params": i.params,
                "received_at": at,
                "ack_status": a.status,
                "error_code": a.code,
            }
            for i, a in result.actions
        ]
        async with self.engine.begin() as conn:
            # seq is assigned by the world core and written explicitly; nothing uses nextval.
            if event_rows:
                await conn.execute(insert(events), event_rows)
            if action_rows:
                await conn.execute(insert(actions).on_conflict_do_nothing(), action_rows)

    async def close(self) -> None:
        await self.engine.dispose()
