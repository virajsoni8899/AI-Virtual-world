"""Speech helpers for the world core: the link rule and per-agent heard-speech memory."""

import re
from collections import deque
from typing import Any

_URL = re.compile(
    r"https?://|www\.|\b[\w-]+\.(com|net|org|io|dev|app|ai|co|gg|me|xyz|info|ly)\b/?",
    re.IGNORECASE,
)


def contains_url(text: str) -> bool:
    """True if ``text`` contains a link (open decision D8: links are rejected, not rewritten)."""
    return _URL.search(text) is not None


class HeardBuffer:
    """The last ``capacity`` lines an agent heard, each stamped with the tick it was heard."""

    def __init__(self, capacity: int = 10) -> None:
        self._lines: deque[tuple[int, dict[str, Any]]] = deque(maxlen=capacity)

    def add(self, entry: dict[str, Any], tick: int) -> None:
        self._lines.append((tick, entry))

    def recent(self, now_tick: int, window_ticks: int) -> list[tuple[int, dict[str, Any]]]:
        return [(t, e) for t, e in self._lines if now_tick - t <= window_ticks]

    def has_seq(self, seq: int, now_tick: int, window_ticks: int) -> bool:
        return any(e["seq"] == seq for _, e in self.recent(now_tick, window_ticks))
