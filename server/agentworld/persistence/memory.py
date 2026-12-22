from agentworld.world.sim import TickResult, WorldEvent
from awp import new_agent_id


class MemoryStore:
    """In-process store for tests and quick local runs. Nothing survives a restart."""

    def __init__(self) -> None:
        self.events: list[WorldEvent] = []
        self.actions: dict[tuple[str, str], str] = {}
        self.agents: dict[str, str] = {}  # name -> id

    async def load_max_seq(self) -> int:
        return self.events[-1].seq if self.events else 0

    async def load_seen_actions(self) -> set[tuple[str, str]]:
        return set(self.actions)

    async def load_agent_names(self) -> dict[str, str]:
        return {i: n for n, i in self.agents.items()}

    async def ensure_dev_agent(self, name: str) -> str:
        if name not in self.agents:
            self.agents[name] = new_agent_id()
        return self.agents[name]

    async def persist_tick(self, result: TickResult) -> None:
        self.events.extend(result.events)
        for intent, ack in result.actions:
            self.actions.setdefault((intent.agent_id, intent.action_id), ack.status)

    async def close(self) -> None:
        return None
