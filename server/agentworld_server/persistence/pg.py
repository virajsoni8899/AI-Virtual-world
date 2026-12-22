from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from agentworld_server.world.sim import TickResult
from awp import new_agent_id

from .store import DEDUPE_WINDOW_HOURS, DEV_OWNER_ID
from .tables import actions, agents, events, owners


def _async_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url.removeprefix("postgresql://")
    return url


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
                .on_conflict_do_nothing(index_elements=["name"])
            )
            row = (
                await conn.execute(
                    select(agents.c.id, agents.c.owner_id).where(agents.c.name == name)
                )
            ).one()
        return str(row.id) if row.owner_id == DEV_OWNER_ID else None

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
