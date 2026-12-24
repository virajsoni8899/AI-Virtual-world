from typing import Any, Protocol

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

    async def register_agent(self, name: str, owner_id: str, key_hash: str) -> str | None:
        """Create an agent with its key; ``None`` if the name is taken, whatever its capitals."""
        ...

    async def agent_for_key(self, key_hash: str) -> tuple[str, str] | None:
        """``(agent_id, name)`` of the agent this key belongs to."""
        ...

    async def replace_key(self, old_hash: str, new_hash: str) -> str | None:
        """Make the new key the only valid one. Returns the agent id, ``None`` if not valid."""
        ...

    async def load_lives(self) -> dict[str, dict[str, Any]]:
        """Money, needs and place of every agent, by agent id."""
        ...

    async def save_lives(self, lives_by_id: dict[str, dict[str, Any]]) -> None: ...

    async def persist_tick(self, result: TickResult) -> None:
        """Write the tick's events and new actions in one transaction."""
        ...

    async def close(self) -> None: ...
