"""Walk graph with A* (Euclidean heuristic, deterministic tie-break by node id)."""

import heapq
import math

from .city import City


class WalkGraph:
    def __init__(self, city: City) -> None:
        self._nodes = city.nodes
        self._adj: dict[str, list[tuple[str, float]]] = {n: [] for n in city.nodes}
        for a, b in city.edges:
            d = self.distance(a, b)
            self._adj[a].append((b, d))
            self._adj[b].append((a, d))
        for lst in self._adj.values():
            lst.sort()

    def distance(self, a: str, b: str) -> float:
        na, nb = self._nodes[a], self._nodes[b]
        return math.hypot(na.x - nb.x, na.z - nb.z)

    def neighbors(self, node_id: str) -> list[tuple[str, float]]:
        return list(self._adj[node_id])

    def find_path(self, start: str, goal: str) -> list[str] | None:
        if start not in self._nodes or goal not in self._nodes:
            return None
        if start == goal:
            return [start]
        g_score: dict[str, float] = {start: 0.0}
        came_from: dict[str, str] = {}
        open_heap: list[tuple[float, str]] = [(self.distance(start, goal), start)]
        closed: set[str] = set()
        while open_heap:
            _, current = heapq.heappop(open_heap)
            if current == goal:
                path = [goal]
                while path[-1] != start:
                    path.append(came_from[path[-1]])
                path.reverse()
                return path
            if current in closed:
                continue
            closed.add(current)
            for nxt, w in self._adj[current]:
                tentative = g_score[current] + w
                if tentative < g_score.get(nxt, math.inf) - 1e-12:
                    g_score[nxt] = tentative
                    came_from[nxt] = current
                    heapq.heappush(open_heap, (tentative + self.distance(nxt, goal), nxt))
        return None

    def path_length(self, path: list[str]) -> float:
        return sum(self.distance(a, b) for a, b in zip(path, path[1:], strict=False))

    def nearest_node(self, x: float, z: float) -> str:
        return min(self._nodes.values(), key=lambda n: (math.hypot(n.x - x, n.z - z), n.id)).id
