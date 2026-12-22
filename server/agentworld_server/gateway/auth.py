import re

from agentworld_server.persistence.store import Store
from agentworld_server.settings import Settings

DEV_TOKEN = re.compile(r"^dev:([A-Za-z0-9_-]{2,24})$")


async def resolve_dev_token(token: str, settings: Settings, store: Store) -> tuple[str, str] | None:
    """Return ``(agent_id, name)`` for a valid dev token, else ``None``.

    Dev tokens exist only while ``AW_ENV=dev``; real API keys arrive in week 2.
    """
    if settings.env != "dev":
        return None
    m = DEV_TOKEN.match(token)
    if not m:
        return None
    name = m.group(1)
    agent_id = await store.ensure_dev_agent(name)
    return (agent_id, name) if agent_id else None
