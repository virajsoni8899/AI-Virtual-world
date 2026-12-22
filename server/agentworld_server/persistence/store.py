from typing import Protocol

from agentworld_server.world.sim import TickResult

DEV_OWNER_ID = "own_dev"
# Action ids older than this are not reloaded for duplicate detection after a restart.
DEDUPE_WINDOW_HOURS = 24


class Store(Protocol):
    async def load_max_seq(self) -> int: ...

    async def load_seen_actions(self) -> set[tuple[str, str]]:
        """Action ids received within the dedupe window."""
        ...

    async def ensure_dev_agent(self, name: str) -> str | None:
        """Return the id of the dev-owned agent called ``name``, creating it if needed.

        Returns ``None`` when an agent with that name belongs to another owner: a dev token
        must never take over someone else's agent.
        """
        ...

    async def persist_tick(self, result: TickResult) -> None:
        """Write the tick's events and new actions in one transaction."""
        ...

    async def close(self) -> None: ...
