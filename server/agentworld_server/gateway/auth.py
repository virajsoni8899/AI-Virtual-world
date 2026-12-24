"""Who is connecting: an agent with its private key, or a ``dev:<name>`` on this computer."""

import hashlib
import ipaddress
import re
import secrets
from collections.abc import Mapping

from agentworld_server.persistence.store import Store
from agentworld_server.settings import Settings

NAME = re.compile(r"[A-Za-z0-9_-]{2,24}", re.ASCII)
NAME_RULE = "A name is 2 to 24 letters, digits, - or _."
DEV_PREFIX, KEY_PREFIX = "dev:", "awk_"


def new_key() -> str:
    return KEY_PREFIX + secrets.token_urlsafe(32)


def key_hash(key: str) -> str:
    """Keys are 256 random bits, so a plain hash cannot be guessed back (no slow hash needed)."""
    return hashlib.sha256(key.encode()).hexdigest()


def is_local(
    client: str | None, headers: Mapping[str, str], *, trust_network: bool = False
) -> bool:
    """Did this connection start on the computer the server runs on?

    ngrok and other tunnels also arrive from 127.0.0.1, but they say who they forward for.
    """
    if client is None or "x-forwarded-for" in headers or "forwarded" in headers:
        return False
    try:
        return trust_network or ipaddress.ip_address(client).is_loopback
    except ValueError:
        return True  # not a network address at all: an in-process test client


async def resolve_dev_token(token: str, settings: Settings, store: Store) -> tuple[str, str] | None:
    """Return ``(agent_id, name)`` for a valid dev token, else ``None``. Only if ``AW_ENV=dev``."""
    name = token.removeprefix(DEV_PREFIX)
    if settings.env != "dev" or name == token or not NAME.fullmatch(name):
        return None
    agent_id = await store.ensure_dev_agent(name)
    return (agent_id, name) if agent_id else None


async def resolve_token(
    token: str, settings: Settings, store: Store, *, local: bool
) -> tuple[str, str] | None:
    if token.startswith(KEY_PREFIX):
        return await store.agent_for_key(key_hash(token))
    return await resolve_dev_token(token, settings, store) if local else None
