"""Whose turn it is to think, when several agents share one local model.

A computer without a graphics card runs one model call at a time. Without this, every agent looks
at the world, waits in line, and then answers a moment that has long passed.
"""

from __future__ import annotations

HEAD_START_S = 20.0  # someone who was just spoken to goes this far ahead in the line
GIVES_UP_S = 5.0  # not asked again for this long: no longer waiting


class Turns:
    def __init__(self) -> None:
        self._busy = False
        self._line: dict[str, tuple[float, float]] = {}  # name -> (waiting since, last asked)

    def ask(self, name: str, *, now: float, spoken_to: bool = False) -> bool:
        """May this agent think now? Keep asking until it may; then call ``done``."""
        since, _ = self._line.get(name, (now, now))
        if spoken_to:
            since = min(since, now - HEAD_START_S)
        self._line[name] = (since, now)
        waiting = {n: s for n, (s, asked) in self._line.items() if now - asked < GIVES_UP_S}
        if self._busy or min(waiting, key=lambda n: waiting[n]) != name:
            return False
        del self._line[name]
        self._busy = True
        return True

    def done(self) -> None:
        self._busy = False
