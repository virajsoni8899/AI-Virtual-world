from typing import Any

from agentworld_server.world.sim import TickResult, WorldEvent
from awp import new_agent_id

from .store import DEV_OWNER_ID


class MemoryStore:
    """In-process store for tests and quick local runs. Nothing survives a restart."""

    def __init__(self) -> None:
        self.events: list[WorldEvent] = []
        self.actions: dict[tuple[str, str], str] = {}
        self.agents: dict[str, tuple[str, str]] = {}  # name -> (agent id, owner id)
        self.keys: dict[str, str] = {}  # key hash -> name
        self.lives: dict[str, dict[str, Any]] = {}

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
