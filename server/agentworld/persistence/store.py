from typing import Protocol

from agentworld.world.sim import TickResult

DEV_OWNER_ID = "own_dev"


class Store(Protocol):
    async def load_max_seq(self) -> int: ...

    async def load_seen_actions(self) -> set[tuple[str, str]]: ...

    async def load_agent_names(self) -> dict[str, str]: ...

    async def ensure_dev_agent(self, name: str) -> str:
        """Return the id of the dev-owned agent called ``name``, creating it if needed."""
        ...

    async def persist_tick(self, result: TickResult) -> None:
        """Write the tick's events and new actions in one transaction."""
        ...

    async def close(self) -> None: ...
