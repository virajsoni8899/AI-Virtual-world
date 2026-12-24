"""One file on this computer: accounts, events and agents' lives, with nothing to install."""

import json
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from agentworld_server.world.sim import TickResult
from awp import new_agent_id

from .store import DEDUPE_WINDOW_HOURS, DEV_OWNER_ID

_SCHEMA = """
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_keys (
  key_hash TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lives (
  agent_id TEXT PRIMARY KEY REFERENCES agents(id), data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, actor_id TEXT, location_id TEXT,
  audience TEXT NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS actions (
  agent_id TEXT NOT NULL, action_id TEXT NOT NULL, received_at TEXT NOT NULL,
  PRIMARY KEY (agent_id, action_id)
);
"""


class SqliteStore:
    """Every call is a short transaction on a local file, so it runs directly on the event loop."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.executescript(_SCHEMA)

    async def load_max_seq(self) -> int:
        return int(self.db.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0])

    async def load_seen_actions(self) -> set[tuple[str, str]]:
        since = (datetime.now(UTC) - timedelta(hours=DEDUPE_WINDOW_HOURS)).isoformat()
        with self.db:
            self.db.execute("DELETE FROM actions WHERE received_at < ?", (since,))
        return set(self.db.execute("SELECT agent_id, action_id FROM actions"))

    def _add_agent(self, name: str, owner_id: str) -> str:
        agent_id = new_agent_id()
        self.db.execute(
            "INSERT INTO agents VALUES (?, ?, ?, ?)",
            (agent_id, owner_id, name, datetime.now(UTC).isoformat()),
        )
        return agent_id

    async def ensure_dev_agent(self, name: str) -> str | None:
        row = self.db.execute("SELECT id, owner_id FROM agents WHERE name = ?", (name,)).fetchone()
        if row is None:
            with self.db:
                return self._add_agent(name, DEV_OWNER_ID)
        return str(row[0]) if row[1] == DEV_OWNER_ID else None

    async def register_agent(self, name: str, owner_id: str, key_hash: str) -> str | None:
        try:
            with self.db:
                agent_id = self._add_agent(name, owner_id)
                self._add_key(agent_id, key_hash)
        except sqlite3.IntegrityError:
            return None
        return agent_id

    def _add_key(self, agent_id: str, key_hash: str) -> None:
        self.db.execute(
            "INSERT INTO agent_keys VALUES (?, ?, ?)",
            (key_hash, agent_id, datetime.now(UTC).isoformat()),
        )

    async def agent_for_key(self, key_hash: str) -> tuple[str, str] | None:
        row = self.db.execute(
            "SELECT a.id, a.name FROM agent_keys k JOIN agents a ON a.id = k.agent_id"
            " WHERE k.key_hash = ?",
            (key_hash,),
        ).fetchone()
        return (str(row[0]), str(row[1])) if row else None

    async def replace_key(self, old_hash: str, new_hash: str) -> str | None:
        found = await self.agent_for_key(old_hash)
        if found is None:
            return None
        with self.db:
            self.db.execute("DELETE FROM agent_keys WHERE agent_id = ?", (found[0],))
            self._add_key(found[0], new_hash)
        return found[0]

    async def load_lives(self) -> dict[str, dict[str, Any]]:
        return {i: json.loads(d) for i, d in self.db.execute("SELECT agent_id, data FROM lives")}

    async def save_lives(self, lives_by_id: dict[str, dict[str, Any]]) -> None:
        with self.db:
            self.db.executemany(
                "INSERT OR REPLACE INTO lives VALUES (?, ?)",
                [(i, json.dumps(life)) for i, life in lives_by_id.items()],
            )

    async def persist_tick(self, result: TickResult) -> None:
        if not result.events and not result.actions:
            return
        at = (result.at or datetime.now(UTC)).isoformat()
        with self.db:
            self.db.executemany(
                "INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        e.seq,
                        at,
                        e.type,
                        e.actor_id,
                        e.location_id,
                        json.dumps(e.audience),
                        json.dumps(e.data),
                    )
                    for e in result.events
                ],
            )
            self.db.executemany(
                "INSERT OR IGNORE INTO actions VALUES (?, ?, ?)",
                [(i.agent_id, i.action_id, at) for i, _ in result.actions],
            )

    async def close(self) -> None:
        self.db.close()
