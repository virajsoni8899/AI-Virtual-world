from dataclasses import replace
from datetime import UTC, datetime
from typing import Any, Literal

from agentworld_server.world.sim import TickResult, WorldEvent
from awp import new_agent_id

from .store import DEV_OWNER_ID, Account


class MemoryStore:
    """In-process store for tests and quick local runs. Nothing survives a restart."""

    def __init__(self) -> None:
        self.events: list[WorldEvent] = []
        self.actions: dict[tuple[str, str], str] = {}
        self.agents: dict[str, tuple[str, str]] = {}  # name -> (agent id, owner id)
        self.keys: dict[str, str] = {}  # key hash -> name
        self.lives: dict[str, dict[str, Any]] = {}
        self.accounts: dict[str, Account] = {}
        self.logins: dict[str, tuple[str, datetime]] = {}  # token hash -> (account id, until)
        self.resets: dict[str, tuple[str, datetime]] = {}

    async def load_max_seq(self) -> int:
        return self.events[-1].seq if self.events else 0

    async def load_seen_actions(self) -> set[tuple[str, str]]:
        return set(self.actions)

    def add_agent(self, name: str, owner_id: str) -> str:
        agent_id = new_agent_id()
        self.agents[name] = (agent_id, owner_id)
        return agent_id

    async def ensure_dev_agent(self, name: str) -> str | None:
        if name not in self.agents:
            self.add_agent(name, DEV_OWNER_ID)
        agent_id, owner = self.agents[name]
        return agent_id if owner == DEV_OWNER_ID else None

    async def register_agent(self, name: str, owner_id: str, key_hash: str) -> str | None:
        if name.lower() in {n.lower() for n in self.agents}:
            return None
        self.keys[key_hash] = name
        return self.add_agent(name, owner_id)

    async def agent_for_key(self, key_hash: str) -> tuple[str, str] | None:
        name = self.keys.get(key_hash)
        return (self.agents[name][0], name) if name else None

    async def replace_key(self, old_hash: str, new_hash: str) -> str | None:
        name = self.keys.pop(old_hash, None)
        if name is None:
            return None
        self.keys[new_hash] = name
        return self.agents[name][0]

    async def create_account(self, account: Account) -> Literal["username", "email"] | None:
        if any(a.username.lower() == account.username.lower() for a in self.accounts.values()):
            return "username"
        if any(a.email.lower() == account.email.lower() for a in self.accounts.values()):
            return "email"
        self.accounts[account.id] = account
        return None

    async def find_account(self, login: str) -> Account | None:
        for a in self.accounts.values():
            if login.lower() in (a.username.lower(), a.email.lower()):
                return a
        return None

    async def set_password(self, account_id: str, password: str) -> None:
        self.accounts[account_id] = replace(self.accounts[account_id], password=password)
        self.logins = {t: v for t, v in self.logins.items() if v[0] != account_id}
        self.resets = {t: v for t, v in self.resets.items() if v[0] != account_id}

    def _valid(self, entry: tuple[str, datetime] | None) -> Account | None:
        return self.accounts[entry[0]] if entry and entry[1] > datetime.now(UTC) else None

    async def add_login(self, token_hash: str, account_id: str, until: datetime) -> None:
        self.logins[token_hash] = (account_id, until)

    async def account_for_login(self, token_hash: str) -> Account | None:
        return self._valid(self.logins.get(token_hash))

    async def end_login(self, token_hash: str) -> None:
        self.logins.pop(token_hash, None)

    async def add_reset(self, token_hash: str, account_id: str, until: datetime) -> None:
        self.resets[token_hash] = (account_id, until)

    async def account_for_reset(self, token_hash: str) -> Account | None:
        return self._valid(self.resets.get(token_hash))

    async def agents_of(self, account_id: str) -> list[tuple[str, str, bool]]:
        keyed = set(self.keys.values())
        mine = [(i, n) for n, (i, owner) in self.agents.items() if owner == account_id]
        return [(i, n, n not in keyed) for i, n in mine]

    async def set_key(self, agent_id: str, key_hash: str | None) -> None:
        name = next(n for n, (i, _) in self.agents.items() if i == agent_id)
        self.keys = {h: n for h, n in self.keys.items() if n != name}
        if key_hash is not None:
            self.keys[key_hash] = name

    async def link_agent(self, agent_id: str, account_id: str) -> bool:
        name, owner = next((n, o) for n, (i, o) in self.agents.items() if i == agent_id)
        if owner == DEV_OWNER_ID or owner in self.accounts:
            return False
        self.agents[name] = (agent_id, account_id)
        return True

    async def load_lives(self) -> dict[str, dict[str, Any]]:
        return dict(self.lives)

    async def save_lives(self, lives_by_id: dict[str, dict[str, Any]]) -> None:
        self.lives.update(lives_by_id)

    async def persist_tick(self, result: TickResult) -> None:
        self.events.extend(result.events)
        for intent, ack in result.actions:
            self.actions.setdefault((intent.agent_id, intent.action_id), ack.status)

    async def close(self) -> None:
        return None
