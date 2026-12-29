from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from sqlalchemy import Table, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import Insert, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from agentworld_server.world.sim import TickResult
from awp import new_agent_id

from .store import DEDUPE_WINDOW_HOURS, DEV_OWNER_ID, Account
from .tables import (
    accounts,
    actions,
    agent_keys,
    agents,
    events,
    lives,
    logins,
    owners,
    resets,
)


def _async_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url.removeprefix("postgresql://")
    return url


def _key(agent_id: str, key_hash: str) -> Insert:
    return insert(agent_keys).values(id=key_hash[:32], agent_id=agent_id, key_hash=key_hash)


_ACCOUNT = select(accounts.c.id, accounts.c.username, accounts.c.email, accounts.c.password)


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
                await conn.execute(
                    insert(owners).values(id=owner_id, display_name=name).on_conflict_do_nothing()
                )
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

    async def create_account(self, account: Account) -> Literal["username", "email"] | None:
        a = account
        try:
            async with self.engine.begin() as conn:
                await conn.execute(insert(owners).values(id=a.id, display_name=a.username))
                await conn.execute(
                    insert(accounts).values(
                        id=a.id, username=a.username, email=a.email, password=a.password
                    )
                )
        except IntegrityError:
            same_name = func.lower(accounts.c.username) == a.username.lower()
            async with self.engine.connect() as conn:
                row = (await conn.execute(_ACCOUNT.where(same_name))).first()
            return "username" if row else "email"
        return None

    async def find_account(self, login: str) -> Account | None:
        query = _ACCOUNT.where(
            or_(
                func.lower(accounts.c.username) == login.lower(),
                func.lower(accounts.c.email) == login.lower(),
            )
        )
        async with self.engine.connect() as conn:
            row = (await conn.execute(query)).first()
        return Account(*row) if row else None

    async def set_password(self, account_id: str, password: str) -> None:
        async with self.engine.begin() as conn:
            await conn.execute(
                update(accounts).where(accounts.c.id == account_id).values(password=password)
            )
            for table in (logins, resets):
                await conn.execute(delete(table).where(table.c.account_id == account_id))

    async def _add_token(
        self, table: Table, token_hash: str, account_id: str, until: datetime
    ) -> None:
        async with self.engine.begin() as conn:
            await conn.execute(delete(table).where(table.c.expires_at <= datetime.now(UTC)))
            await conn.execute(
                insert(table).values(token_hash=token_hash, account_id=account_id, expires_at=until)
            )

    async def add_login(self, token_hash: str, account_id: str, until: datetime) -> None:
        await self._add_token(logins, token_hash, account_id, until)

    async def _account_for(self, table: Table, token_hash: str) -> Account | None:
        query = _ACCOUNT.join(table, table.c.account_id == accounts.c.id).where(
            table.c.token_hash == token_hash, table.c.expires_at > datetime.now(UTC)
        )
        async with self.engine.connect() as conn:
            row = (await conn.execute(query)).first()
        return Account(*row) if row else None

    async def account_for_login(self, token_hash: str) -> Account | None:
        return await self._account_for(logins, token_hash)

    async def end_login(self, token_hash: str) -> None:
        async with self.engine.begin() as conn:
            await conn.execute(delete(logins).where(logins.c.token_hash == token_hash))

    async def add_reset(self, token_hash: str, account_id: str, until: datetime) -> None:
        await self._add_token(resets, token_hash, account_id, until)

    async def account_for_reset(self, token_hash: str) -> Account | None:
        return await self._account_for(resets, token_hash)

    async def agents_of(self, account_id: str) -> list[tuple[str, str, bool]]:
        query = (
            select(agents.c.id, agents.c.name, agents.c.status)
            .where(agents.c.owner_id == account_id)
            .order_by(agents.c.created_at, agents.c.id)
        )
        async with self.engine.connect() as conn:
            rows = await conn.execute(query)
            return [(r.id, r.name, r.status == "removed") for r in rows]

    async def set_key(self, agent_id: str, key_hash: str | None) -> None:
        status = "removed" if key_hash is None else "active"
        async with self.engine.begin() as conn:
            await conn.execute(delete(agent_keys).where(agent_keys.c.agent_id == agent_id))
            if key_hash is not None:
                await conn.execute(_key(agent_id, key_hash))
            await conn.execute(update(agents).where(agents.c.id == agent_id).values(status=status))

    async def link_agent(self, agent_id: str, account_id: str) -> bool:
        query = (
            update(agents)
            .where(
                agents.c.id == agent_id,
                agents.c.owner_id != DEV_OWNER_ID,
                agents.c.owner_id.not_in(select(accounts.c.id)),
            )
            .values(owner_id=account_id)
            .returning(agents.c.id)
        )
        async with self.engine.begin() as conn:
            return (await conn.execute(query)).first() is not None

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
