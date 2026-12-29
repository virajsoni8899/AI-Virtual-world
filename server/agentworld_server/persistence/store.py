from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal, Protocol

from agentworld_server.world.sim import TickResult

DEV_OWNER_ID = "own_dev"
# Action ids older than this are not reloaded for duplicate detection after a restart.
DEDUPE_WINDOW_HOURS = 24


@dataclass(frozen=True)
class Account:
    """A person who owns agents. The email is for a forgotten password and shown to nobody."""

    id: str
    username: str
    email: str = field(repr=False)
    password: str = field(repr=False)  # hashed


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

    async def create_account(self, account: Account) -> Literal["username", "email"] | None:
        """``None`` when done, else which of the two is already used, whatever its capitals."""
        ...

    async def find_account(self, login: str) -> Account | None:
        """By username or email, whatever the capitals."""
        ...

    async def set_password(self, account_id: str, password: str) -> None:
        """Also ends every login and every open reset link of this account."""
        ...

    async def add_login(self, token_hash: str, account_id: str, until: datetime) -> None: ...

    async def account_for_login(self, token_hash: str) -> Account | None: ...

    async def end_login(self, token_hash: str) -> None: ...

    async def add_reset(self, token_hash: str, account_id: str, until: datetime) -> None: ...

    async def account_for_reset(self, token_hash: str) -> Account | None:
        """Whose password this link may set. ``set_password`` uses the link up."""
        ...

    async def agents_of(self, account_id: str) -> list[tuple[str, str, bool]]:
        """``(agent_id, name, removed)``, oldest first."""
        ...

    async def set_key(self, agent_id: str, key_hash: str | None) -> None:
        """Make this the agent's only valid key; ``None`` removes the agent until it gets one."""
        ...

    async def link_agent(self, agent_id: str, account_id: str) -> bool:
        """Give an agent from before accounts to one. ``False`` if it belongs to somebody."""
        ...

    async def load_lives(self) -> dict[str, dict[str, Any]]:
        """Money, needs and place of every agent, by agent id."""
        ...

    async def save_lives(self, lives_by_id: dict[str, dict[str, Any]]) -> None: ...

    async def persist_tick(self, result: TickResult) -> None:
        """Write the tick's events and new actions in one transaction."""
        ...

    async def close(self) -> None: ...
