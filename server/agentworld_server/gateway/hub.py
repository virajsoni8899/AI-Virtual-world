"""The hub owns the tick task and every open connection.

Each tick: step the world -> stamp time -> deliver (acks, events to their audience, public
events to spectators) -> persist. Delivery never waits on a client (see :mod:`.outbox`), and a
database outage never stops delivery: unsaved ticks are kept in order and retried.
"""

import asyncio
import json
import logging
from collections import deque
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from agentworld_server.persistence.store import Store
from agentworld_server.world.sim import TickResult, World, WorldEvent
from awp import Ack, Bye, ErrorCode, Event, Observation, dump

from .outbox import Connection, Outbox

log = logging.getLogger(__name__)

LIVES_EVERY_S = 10.0  # how often money, needs and places are saved
NEEDS_EVERY_S = 5.0  # how often viewers get everyone's needs
DEFAULT_MAX_UNSAVED = 3000  # 5 minutes of ticks at 10 Hz


def event_message(ev: WorldEvent, at: datetime, extra: dict[str, Any] | None = None) -> str:
    data = ev.data if not extra else {**ev.data, **extra}
    return dump(Event(seq=ev.seq, at=at, event=ev.type, data=data))


class Hub:
    def __init__(
        self,
        world: World,
        store: Store,
        tick_s: float,
        *,
        max_unsaved: int = DEFAULT_MAX_UNSAVED,
        outbox_size: int = 256,
        roles: Mapping[str, str] | None = None,
        save_path: Path | None = None,
    ) -> None:
        self.world = world
        self.store = store
        self.tick_s = tick_s
        self.max_unsaved = max_unsaved
        self.outbox_size = outbox_size
        self.roles = dict(roles or {})  # agent name -> role, set by whoever runs the world
        self.save_path = save_path  # where a city that has grown is kept
        self._saved_city: object = world.city
        self._agents: dict[str, Outbox] = {}
        self._spectators: set[Outbox] = set()
        self._pending: list[WorldEvent] = []
        self._unsaved: deque[TickResult] = deque()
        self._persist_failures = 0
        self._saved_lives = dict(world.lives)

    # --- connections ----------------------------------------------------------------------

    def _outbox(self, conn: Connection, on_dead: Callable[[Outbox], None]) -> Outbox:
        return Outbox(conn, maxsize=self.outbox_size, on_dead=on_dead)

    def attach_agent(self, agent_id: str, conn: Connection) -> Outbox:
        """Attach ``conn`` as the agent's live session, replacing (and closing) any old one."""

        def gone(box: Outbox) -> None:
            if self._agents.get(agent_id) is box:
                del self._agents[agent_id]
                self.world.set_present(agent_id, False)

        box = self._outbox(conn, gone)
        old = self._agents.get(agent_id)
        self._agents[agent_id] = box
        if old is not None:
            old.on_dead = None
            old.send(dump(Bye(reason="replaced")))
            old.close(1000)
        return box

    def detach_agent(self, agent_id: str, box: Outbox) -> None:
        if self._agents.get(agent_id) is box:
            del self._agents[agent_id]
            self.world.set_present(agent_id, False)
        box.close()

    def disconnect(self, agent_id: str) -> None:
        """End the agent's live session (its key was replaced)."""
        if box := self._agents.get(agent_id):
            self.detach_agent(agent_id, box)

    async def remove(self, agent_id: str) -> None:
        """Its owner takes the agent out of the world; what it has is kept for its return."""
        self.disconnect(agent_id)
        events = self.world.leave(agent_id)
        if events:
            self._pending.extend(events)
            life = self.world.lives[agent_id]
            await self.store.save_lives({agent_id: life})
            self._saved_lives[agent_id] = life

    def attach_spectator(self, conn: Connection, first: str | None = None) -> Outbox:
        box = self._outbox(conn, self._spectators.discard)
        if first is not None:
            box.send(first)
        self._spectators.add(box)
        return box

    def detach_spectator(self, box: Outbox) -> None:
        self._spectators.discard(box)
        box.close()

    def is_connected(self, agent_id: str) -> bool:
        return agent_id in self._agents

    @property
    def spectator_count(self) -> int:
        return len(self._spectators)

    @property
    def unsaved_ticks(self) -> int:
        return len(self._unsaved)

    def agent_outboxes(self) -> list[Outbox]:
        return list(self._agents.values())

    def spawn(self, agent_id: str, name: str) -> None:
        """Place the agent in the world; its join event goes out with the next tick."""
        self._pending.extend(self.world.spawn(agent_id, name, role=self.roles.get(name.lower())))
        self.world.set_present(agent_id, True)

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
        result.at = datetime.now(UTC)
        self.deliver(result)
        self._save_city()
        if self._spectators and result.tick % max(1, round(NEEDS_EVERY_S / self.tick_s)) == 0:
            self._send_needs()
        if result.events or result.actions:
            self._unsaved.append(result)
            while len(self._unsaved) > self.max_unsaved:
                dropped = self._unsaved.popleft()
                log.error("dropping unsaved tick %s: database unavailable too long", dropped.tick)
        await self._flush()
        if result.tick % max(1, round(LIVES_EVERY_S / self.tick_s)) == 0:
            await self.save_lives()
        return result

    async def save_lives(self) -> None:
        now = self.world.current_lives()
        changed = {i: life for i, life in now.items() if self._saved_lives.get(i) != life}
        if not changed:
            return
        try:
            await self.store.save_lives(changed)
        except Exception:
            log.exception("could not save agents' lives; trying again later")
            return
        self._saved_lives |= changed

    def _save_city(self) -> None:
        """Keep a grown city, so what agents built is still there after a restart."""
        if self.save_path is None or self.world.city is self._saved_city:
            return
        self._saved_city = self.world.city
        try:
            self.save_path.parent.mkdir(parents=True, exist_ok=True)
            part = self.save_path.with_suffix(".part")
            part.write_text(json.dumps(self.world.city.raw, ensure_ascii=False), encoding="utf-8")
            part.replace(self.save_path)  # all or nothing: never a half-written city
        except OSError:
            log.exception("could not save the city")

    def _send_needs(self) -> None:
        msg = {
            "v": "0.1",
            "type": "needs",
            "agents": self.world.public_needs(),
            "money": self.world.public_money(),
            "jobs": self.world.open_jobs(),
            "sites": self.world.sites(),
        }
        text = json.dumps(msg)
        for spec in list(self._spectators):
            spec.send(text)

    async def _flush(self) -> None:
        while self._unsaved:
            try:
                await self.store.persist_tick(self._unsaved[0])
            except Exception:
                self._persist_failures += 1
                if self._persist_failures == 1 or self._persist_failures % 100 == 0:
                    log.exception(
                        "persist failed (%s in a row, %s ticks waiting)",
                        self._persist_failures,
                        len(self._unsaved),
                    )
                return
            self._unsaved.popleft()
            if self._persist_failures:
                log.warning("database back after %s failed attempts", self._persist_failures)
                self._persist_failures = 0

    def deliver(self, result: TickResult) -> None:
        at = result.at or datetime.now(UTC)
        for ack in result.acks:
            box = self._agents.get(ack.agent_id)
            if box is not None:
                msg = Ack(
                    action_id=ack.action_id,
                    status=ack.status,
                    code=ErrorCode(ack.code) if ack.code else None,
                    message=ack.message,
                )
                box.send(dump(msg))
        refresh: list[str] = []  # agents owed a fresh observation after this tick's events
        for ev in result.events:
            text = event_message(ev, at)
            for agent_id in ev.audience:
                box = self._agents.get(agent_id)
                if box is None:
                    continue
                extra = ev.personal.get(agent_id)
                box.send(text if not extra else event_message(ev, at, extra))
            if ev.public:
                for spec in list(self._spectators):
                    spec.send(text)
            if ev.type in ("arrived", "activity_ended") and ev.actor_id is not None:
                refresh.append(ev.actor_id)
            if ev.type == "said" and isinstance(ev.data.get("to"), str):
                refresh.append(ev.data["to"])
        refresh.extend(result.looks)
        for agent_id in dict.fromkeys(refresh):  # once per agent, in order
            box = self._agents.get(agent_id)
            if box is not None and self.world.has_agent(agent_id):
                box.send(self.observation(agent_id))
