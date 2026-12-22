import re

from agentworld.persistence.store import Store
from agentworld.settings import Settings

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
    return await store.ensure_dev_agent(name), name
