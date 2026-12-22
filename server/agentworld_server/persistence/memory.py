from agentworld_server.world.sim import TickResult, WorldEvent
from awp import new_agent_id

from .store import DEV_OWNER_ID


class MemoryStore:
    """In-process store for tests and quick local runs. Nothing survives a restart."""

    def __init__(self) -> None:
        self.events: list[WorldEvent] = []
        self.actions: dict[tuple[str, str], str] = {}
        self.agents: dict[str, tuple[str, str]] = {}  # name -> (agent id, owner id)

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

    async def persist_tick(self, result: TickResult) -> None:
        self.events.extend(result.events)
        for intent, ack in result.actions:
            self.actions.setdefault((intent.agent_id, intent.action_id), ack.status)

    async def close(self) -> None:
        return None
