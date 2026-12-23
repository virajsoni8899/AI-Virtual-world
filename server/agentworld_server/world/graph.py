"""Walk graph with A* (Euclidean heuristic, deterministic tie-break by node id)."""

import heapq
import math

from .city import City


class WalkGraph:
    def __init__(self, city: City) -> None:
        self._nodes = city.nodes
        self._edges = city.edges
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
        return self.find_path_from({start: 0.0}, goal)

    def find_path_from(self, starts: dict[str, float], goal: str) -> list[str] | None:
        """Shortest path when you can begin at any of ``starts`` (node -> metres to reach it)."""
        if goal not in self._nodes or any(s not in self._nodes for s in starts):
            return None
        g_score: dict[str, float] = dict(starts)
        came_from: dict[str, str] = {}
        open_heap = [(d + self.distance(s, goal), s) for s, d in starts.items()]
        heapq.heapify(open_heap)
        closed: set[str] = set()
        while open_heap:
            _, current = heapq.heappop(open_heap)
            if current == goal:
                path = [goal]
                while path[-1] in came_from:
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

    def distances(self, starts: dict[str, float]) -> dict[str, float]:
        """Walking distance from ``starts`` to every reachable node (one Dijkstra pass)."""
        best = dict(starts)
        heap = [(d, s) for s, d in starts.items()]
        heapq.heapify(heap)
        while heap:
            d, current = heapq.heappop(heap)
            if d > best[current]:
                continue
            for nxt, w in self._adj[current]:
                if d + w < best.get(nxt, math.inf) - 1e-12:
                    best[nxt] = d + w
                    heapq.heappush(heap, (d + w, nxt))
        return best

    def entries(self, x: float, z: float) -> dict[str, float]:
        """Where someone standing at (x, z) can join the network: both ends of the walkway they
        are on. (Not simply the nearest node, which may be across a road or behind a wall.)"""
        best: tuple[float, str, str] | None = None
        for a, b in self._edges:
            na, nb = self._nodes[a], self._nodes[b]
            dx, dz = nb.x - na.x, nb.z - na.z
            len2 = dx * dx + dz * dz
            t = 0.0 if len2 == 0 else ((x - na.x) * dx + (z - na.z) * dz) / len2
            t = min(1.0, max(0.0, t))
            found = (math.hypot(na.x + dx * t - x, na.z + dz * t - z), a, b)
            if best is None or found < best:
                best = found
        if best is None:
            return {self.nearest_node(x, z): 0.0}
        return {n: math.hypot(self._nodes[n].x - x, self._nodes[n].z - z) for n in best[1:]}

    def path_length(self, path: list[str]) -> float:
        return sum(self.distance(a, b) for a, b in zip(path, path[1:], strict=False))

    def nearest_node(self, x: float, z: float) -> str:
        return min(self._nodes.values(), key=lambda n: (math.hypot(n.x - x, n.z - z), n.id)).id
