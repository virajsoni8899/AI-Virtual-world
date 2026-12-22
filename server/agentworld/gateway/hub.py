"""The hub owns the tick task and every open connection.

Each tick: step the world -> persist -> send acks -> send events to their audience ->
send public events to spectators. A failed send drops only that connection.
"""

import asyncio
import logging
from datetime import UTC, datetime
from typing import Protocol

from agentworld.persistence.store import Store
from agentworld.world.sim import TickResult, World, WorldEvent
from awp import Ack, ErrorCode, Event, Observation, dump

log = logging.getLogger(__name__)


class Connection(Protocol):
    async def send_text(self, data: str) -> None: ...

    async def close(self, code: int = 1000, reason: str | None = None) -> None: ...


def event_message(ev: WorldEvent, at: datetime) -> str:
    return dump(Event(seq=ev.seq, at=at, event=ev.type, data=ev.data))


class Hub:
    def __init__(self, world: World, store: Store, tick_s: float) -> None:
        self.world = world
        self.store = store
        self.tick_s = tick_s
        self.agents: dict[str, Connection] = {}
        self.spectators: set[Connection] = set()
        self._pending: list[WorldEvent] = []

    # --- connections ----------------------------------------------------------------------

    def attach_agent(self, agent_id: str, conn: Connection) -> Connection | None:
        old = self.agents.get(agent_id)
        self.agents[agent_id] = conn
        return old if old is not conn else None

    def detach_agent(self, agent_id: str, conn: Connection) -> None:
        if self.agents.get(agent_id) is conn:
            del self.agents[agent_id]

    def attach_spectator(self, conn: Connection) -> None:
        self.spectators.add(conn)

    def detach_spectator(self, conn: Connection) -> None:
        self.spectators.discard(conn)

    def spawn(self, agent_id: str, name: str) -> None:
        """Place the agent in the world; its join event goes out with the next tick."""
        self._pending.extend(self.world.spawn(agent_id, name))

    def observation(self, agent_id: str) -> str:
        return dump(Observation.model_validate(self.world.observe(agent_id)))

    # --- tick -----------------------------------------------------------------------------

    async def run(self) -> None:
        loop = asyncio.get_running_loop()
        next_at = loop.time()
        while True:
            try:
                await self.tick_once()
            except Exception:  # never let one bad tick kill the world
                log.exception("tick %s failed", self.world.tick)
            next_at += self.tick_s
            await asyncio.sleep(max(0.0, next_at - loop.time()))

    async def tick_once(self) -> TickResult:
        result = self.world.step()
        if self._pending:
            result.events[:0] = self._pending
            self._pending = []
        await self.store.persist_tick(result)
        await self.deliver(result)
        return result

    async def deliver(self, result: TickResult) -> None:
        now = datetime.now(UTC)
        for ack in result.acks:
            conn = self.agents.get(ack.agent_id)
            if conn is not None:
                msg = Ack(
                    action_id=ack.action_id,
                    status=ack.status,
                    code=ErrorCode(ack.code) if ack.code else None,
                    message=ack.message,
                )
                await self._send_agent(ack.agent_id, conn, dump(msg))
        for ev in result.events:
            text = event_message(ev, now)
            for agent_id in ev.audience:
                conn = self.agents.get(agent_id)
                if conn is not None:
                    await self._send_agent(agent_id, conn, text)
            if ev.public:
                for spec in list(self.spectators):
                    await self._send_spectator(spec, text)
            if ev.type == "arrived" and ev.actor_id in self.agents:
                actor = ev.actor_id
                await self._send_agent(actor, self.agents[actor], self.observation(actor))

    async def _send_agent(self, agent_id: str, conn: Connection, text: str) -> None:
        try:
            await conn.send_text(text)
        except Exception:
            self.detach_agent(agent_id, conn)

    async def _send_spectator(self, conn: Connection, text: str) -> None:
        try:
            await conn.send_text(text)
        except Exception:
            self.detach_spectator(conn)
