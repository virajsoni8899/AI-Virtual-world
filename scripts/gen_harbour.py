"""Write ``world/city.json``: Neon Harbour, the first place on the planet where agents live.

    uv run python scripts/gen_harbour.py

Streets run on a grid beside a winding canal that ends in a bay to the south. x is east, z south,
in metres. The look of things is up to the viewer; this file decides where they stand and where
people can walk. Nodes are never moved once agents live here, because saved cities refer to them.
"""

import json
import math
import random
from pathlib import Path
from typing import Any

OUT = Path(__file__).resolve().parents[1] / "world" / "city.json"
COLS = {k: s * (22 + 26 * i + 13) for i in range(5) for s, k in ((-1, -1 - i), (1, 1 + i))}
ROWS = [1, -25, -51, -77, -103, -129]
LINES_X = sorted(s * (22 + 26 * i) for i in range(6) for s in (-1, 1))
LINES_Z = [14 - 26 * i for i in range(7)]
BRIDGES = LINES_Z[:5]
QUAY = 9.3  # the walk beside the canal, from its middle
rng = random.Random(7)

# (column, row) -> what stands there; columns count outwards from the canal, west is negative
PUBLIC: dict[tuple[int, int], str] = {
    (-1, 0): "plaza", (1, 0): "mall", (-2, 0): "cafe", (2, 0): "market",
    (3, 0): "warehouse", (4, 0): "factory",
    (-1, 1): "townhall", (-2, 1): "hospital", (1, 1): "office", (2, 1): "bank",
    (3, 1): "police", (4, 1): "plot_c",
    (-1, 2): "library", (-2, 2): "park", (-3, 2): "school", (2, 2): "square",
    (-1, 3): "university", (-2, 3): "science_lab", (-3, 3): "plot_b", (2, 3): "plot_a",
    (-1, 4): "field",
}  # fmt: skip
HOMES = [(-3, 0), (-4, 0), (-3, 1), (-4, 1), (-4, 2), (3, 2), (4, 2), (1, 3), (3, 3)]
TOWERS = [(1, 2), (1, 4), (-2, 4), (2, 4)]
EXPANSIONS = [
    ((-5, 0), "w"), ((-5, 1), "w"), ((-5, 2), "w"), ((-4, 3), "w"), ((-3, 4), "w"),
    ((5, 0), "e"), ((5, 1), "e"), ((5, 2), "e"), ((4, 3), "e"), ((3, 4), "e"),
    ((-1, 5), "n"), ((1, 5), "n"), ((-2, 5), "n"), ((2, 5), "n"),
]  # fmt: skip
SIZES = {
    "hospital": (18, 14, 24, "hospital"), "townhall": (18, 14, 17, "civic"),
    "office": (15, 15, 66, "office"), "mall": (18, 17, 13, "mall"), "cafe": (13, 11, 7, "cafe"),
    "police": (16, 13, 18, "police"), "market": (18, 14, 8, "market"),
    "library": (18, 14, 14, "library"), "university": (18, 14, 26, "university"),
    "school": (18, 13, 11, "school"), "science_lab": (17, 14, 15, "lab"),
    "bank": (15, 14, 38, "bank"), "factory": (18, 15, 12, "factory"),
    "warehouse": (18, 16, 10, "warehouse"),
}  # fmt: skip
PLACES = [
    ("plaza", "Harbour Plaza", "A wide square by the canal with a fountain and a notice board."),
    ("hospital", "City Hospital", "A white hospital tower with a red cross over the door."),
    ("townhall", "Town Hall", "The domed town hall, where the city's decisions are made."),
    ("office", "Office Tower", "The tallest tower in the harbour, all glass and light."),
    ("mall", "City Mall", "A busy mall beside the canal with bright signs."),
    ("cafe", "Café", "A cosy café with a striped awning."),
    ("police", "Police Station", "The police station, with a blue light over the door."),
    ("market", "Market Hall", "A covered market full of food stalls."),
    ("square", "Whiteboard Square", "A paved square with a big public whiteboard."),
    ("park", "Park", "Trees, a pond and quiet benches."),
    ("library", "Library", "A columned library full of public-domain books."),
    ("university", "University", "Lecture halls behind a row of columns."),
    ("school", "School", "A school with big windows."),
    ("science_lab", "Science Lab", "A bright laboratory under a glass dome."),
    ("field", "Sports Field", "A green football pitch beside the campus."),
    ("bank", "Bank", "A solid stone tower with golden doors."),
    ("factory", "Factory", "A busy factory with two tall chimneys."),
    ("warehouse", "Warehouse", "A big storage hall for building materials."),
    ("plot_a", "Empty Plot A", "An empty plot of land, ready for something new."),
    ("plot_b", "Empty Plot B", "An empty plot of land, ready for something new."),
    ("plot_c", "Empty Plot C", "An empty plot of land, ready for something new."),
]
VERBS = {"cafe": "eat", "market": "eat", "park": "relax", "library": "read", "field": "play"}
JOBS = [  # place, title, pay, seconds in a shift, openings
    ("cafe", "Barista", 10, 60, 1), ("market", "Stall keeper", 11, 60, 2),
    ("mall", "Shop assistant", 11, 60, 2), ("library", "Library assistant", 10, 60, 1),
    ("school", "Teaching assistant", 13, 75, 1), ("hospital", "Hospital helper", 14, 75, 2),
    ("office", "Office clerk", 14, 80, 3), ("factory", "Factory worker", 20, 100, 3),
    ("warehouse", "Porter", 18, 90, 2),
]  # fmt: skip


def r2(v: float) -> float:
    return round(v, 2) + 0.0


def canal_x(z: float) -> float:
    return -4 * math.sin(z * 0.05)


def centre(cell: tuple[int, int]) -> tuple[float, float]:
    return COLS[cell[0]], ROWS[cell[1]]


class Walks:
    def __init__(self) -> None:
        self.at: dict[str, tuple[float, float]] = {}
        self.edges: list[tuple[str, str]] = []
        self.streets: set[tuple[str, str]] = set()

    def node(self, name: str, x: float, z: float) -> str:
        ident = f"node:{name}"
        if ident not in self.at:
            self.at[ident] = (r2(x), r2(z))
        return ident

    def link(self, a: str, b: str, street: bool = False) -> None:
        self.edges.append((a, b))
        if street:
            self.streets.add((a, b))

    def join(self, ident: str, side: str | None = None) -> None:
        """Lead from a spot straight to the street, splitting the street there."""
        x, z = self.at[ident]
        best = None
        for a, b in sorted(self.streets):
            (x1, z1), (x2, z2) = self.at[a], self.at[b]
            n = (x2 - x1) ** 2 + (z2 - z1) ** 2
            t = ((x - x1) * (x2 - x1) + (z - z1) * (z2 - z1)) / n
            px, pz = x1 + (x2 - x1) * t, z1 + (z2 - z1) * t
            way = {"n": z - pz, "s": pz - z, "e": px - x, "w": x - px}
            if not -1e-9 <= t <= 1 + 1e-9 or (side and way[side] < 0.1):
                continue
            if side and max(way, key=lambda k: way[k]) != side:
                continue
            found = (math.hypot(px - x, pz - z), a, b, px, pz)
            best = found if best is None or found < best else best
        assert best, ident
        _, a, b, px, pz = best
        for end in (a, b):
            if math.dist(self.at[end], (px, pz)) < 0.05:
                self.link(ident, end)
                return
        mid = self.node(f"st_{r2(px):g}_{r2(pz):g}".replace(".", "p").replace("-", "m"), px, pz)
        self.edges.remove((a, b))
        self.streets.remove((a, b))
        self.link(a, mid, street=True)
        self.link(mid, b, street=True)
        self.link(ident, mid)

    def split(self, ident: str) -> None:
        """Put a spot that lies on a street into that street."""
        x, z = self.at[ident]
        for a, b in sorted(self.streets):
            pa, pb = self.at[a], self.at[b]
            if math.dist(pa, (x, z)) + math.dist((x, z), pb) - math.dist(pa, pb) < 0.01:
                self.edges.remove((a, b))
                self.streets.remove((a, b))
                self.link(a, ident, street=True)
                self.link(ident, b, street=True)
                return
        raise ValueError(f"{ident} is not on a street")


def streets(w: Walks, cells: set[tuple[int, int]]) -> None:
    """A street along every side of every block, the quays, and the bridges between them."""

    def corner(x: float, z: float) -> str:
        return w.node(f"x_{x:g}_{z:g}".replace("-", "m"), x, z)

    sides = set()
    for cell in cells:
        x, z = centre(cell)
        c = [corner(x + dx, z + dz) for dx, dz in ((-13, -13), (13, -13), (13, 13), (-13, 13))]
        for a, b in ((c[0], c[1]), (c[1], c[2]), (c[3], c[2]), (c[0], c[3])):
            sides.add(tuple(sorted((a, b))))
    for a, b in sorted(sides):
        w.link(a, b, street=True)
    for s in (-1, 1):
        last = None
        for i in range((len(LINES_Z) - 1) * 4 + 1):
            z = 14 - 6.5 * i
            here = w.node(f"quay_{'w' if s < 0 else 'e'}{i}", canal_x(z) + s * QUAY, z)
            if last:
                w.link(last, here, street=True)
            last = here
            if i % 4 == 0:
                w.link(here, corner(s * 22, z), street=True)
    for i, z in enumerate(BRIDGES):
        mid = w.node(f"bridge_{i}", canal_x(z), z)
        w.link(f"node:quay_w{i * 4}", mid)
        w.link(mid, f"node:quay_e{i * 4}")


def tall(x: float, z: float) -> float:
    return max(10, min(70, 62 - math.hypot(x, z + 30) * 0.42 + rng.uniform(-12, 14)))


def build() -> dict[str, Any]:
    w = Walks()
    cells = {*PUBLIC, *HOMES, *TOWERS}
    streets(w, cells)
    buildings: list[dict[str, Any]] = []
    features: list[dict[str, Any]] = []
    objects: list[dict[str, Any]] = []
    anchors: dict[str, str] = {}

    def house(name: str, place: str | None, at: tuple[float, ...], style: str, front: str) -> None:
        x, z, bw, d, h = at
        buildings.append(
            {"id": f"bld:{name}", "place": place, "x": r2(x), "z": r2(z), "w": bw, "d": d,
             "h": r2(h), "style": style, "front": front}
        )  # fmt: skip
        if place:
            out = d / 2 + 0.7
            inside = w.node(f"{name}_in", x, z)
            door = w.node(f"{name}_door", x, z + (out if front == "s" else -out))
            w.link(door, inside)
            w.join(door, front)
            anchors[place] = inside

    def thing(ident: str, kind: str, name: str, node: str, *verbs: str) -> None:
        objects.append(
            {"id": f"obj:{ident}", "kind": kind, "name": name, "node": node, "verbs": list(verbs)}
        )

    def ring(name: str, x: float, z: float, radius: float) -> list[str]:
        ns = []
        for i in range(8):
            a = i * math.pi / 4
            spot = x + radius * math.sin(a), z - radius * math.cos(a)
            ns.append(w.node(f"{name}_{i}", *spot))
        for i in range(8):
            w.link(ns[i], ns[(i + 1) % 8])
        for i, side in ((0, "n"), (2, "e"), (4, "s"), (6, "w")):
            w.join(ns[i], side)
        return ns

    def bench(n: int, name: str, x: float, z: float, to: str) -> None:
        node = w.node(f"bench_{n}", x, z)
        w.link(node, to)
        thing(f"bench_{n}", "bench", name, node, "sit", "stand")

    for cell, name in PUBLIC.items():
        x, z = centre(cell)
        place = f"loc:{name}"
        if name in SIZES:
            bw, d, h, style = SIZES[name]
            house(name, place, (x, z, bw, d, h), style, "s")
        elif name == "plaza":
            ns = ring("plaza", x, z, 7)
            features.append({"kind": "fountain", "x": x, "z": z, "scale": 1.4})
            board = w.node("plaza_board", x + 7.6, z - 7.6)
            w.link(board, ns[1])
            thing("plaza_board", "notice_board", "Plaza notice board", board, "read", "post")
            for n, (sx, sz, i) in enumerate(((1, 1, 3), (-1, 1, 5), (-1, -1, 7)), 1):
                bench(n, f"Plaza bench {n}", x + 7.6 * sx, z + 7.6 * sz, ns[i])
            anchors[place] = ns[4]
        elif name == "park":
            ns = ring("park", x, z, 7.5)
            features.append({"kind": "pond", "x": x, "z": z, "scale": 1.9})
            for n, (sx, sz, i) in enumerate(((1, 1, 3), (-1, 1, 5), (-1, -1, 7)), 5):
                bench(n, f"Park bench {n - 4}", x + 8 * sx, z + 8 * sz, ns[i])
            anchors[place] = ns[4]
        elif name == "square":
            c = w.node("square_c", x, z)
            for side in "nesw":
                w.join(c, side)
            board = w.node("square_wb", x + 6, z - 6)
            w.link(board, c)
            thing(
                "square_whiteboard", "whiteboard", "Square whiteboard", board,
                "read", "write", "erase",
            )  # fmt: skip
            bench(4, "Square bench", x - 6, z + 6, c)
            anchors[place] = c
        elif name == "field":
            features.append({"kind": "field", "x": x, "z": z, "w": 18, "d": 13})
            side_line = w.node("field_side", x, z + 8.5)
            w.join(side_line, "s")
            anchors[place] = side_line
        else:
            features.append({"kind": "plot", "x": x, "z": z, "w": 20, "d": 18, "place": place})
            spot = w.node(name, x, z + 10)
            w.join(spot, "s")
            anchors[place] = spot
        if name == "library":
            shelf = w.node("library_shelf", x + 5, z - 3)
            w.link(shelf, "node:library_in")
            thing("library_shelf", "shelf", "Library shelf", shelf, "browse", "read")

    homes = []
    old_blocks = [(0, 3), (0, 4), (1, 4), (0, 5), (1, 5), (2, 5), (0, 6), (1, 6), (2, 6)]
    for cell, (i, j) in zip(HOMES, old_blocks, strict=True):
        x, z = centre(cell)
        for k in range(4):
            name = f"house_{i}_{j}_{k}"
            hx, hz = x + (-5.7, 5.7)[k % 2], z + (-5.4, 5.4)[k // 2]
            h = max(9.0, tall(hx, hz) * rng.uniform(0.4, 0.85))
            house(name, f"home:{name}", (hx, hz, 9, 8, h), "home", "n" if k < 2 else "s")
            homes.append(
                {"id": f"home:{name}", "name": f"House {len(homes) + 1}",
                 "anchor": f"node:{name}_in"}
            )  # fmt: skip
    for n, cell in enumerate(TOWERS):
        x, z = centre(cell)
        for k in range(4):
            tx, tz = x + (-5.6, 5.6)[k % 2], z + (-5.6, 5.6)[k // 2]
            size = rng.choice((8, 9, 9.6)), rng.choice((8, 9, 9.6)), tall(tx, tz)
            house(f"tower_{n}_{k}", None, (tx, tz, *size), "tower", "s")
    for s in (-1, 1):
        n = 0
        for i in range(14):
            z = 7.6 - 8.6 * i
            if min(abs(z - b) for b in LINES_Z) < 6.4:
                continue
            x = canal_x(z) + s * 13.6
            side = "w" if s > 0 else "e"
            house(f"quay_{'w' if s < 0 else 'e'}_{n}", None, (x, z, 4.6, 7.4, 4.6), "stall", side)
            n += 1

    expansions = []
    for (col, row), side in EXPANSIONS:
        x, z = centre((col, row))
        half = ("w" if col < 0 else "e") if side == "n" else ""  # n reaches over the canal
        ident = f"{side}{half}{row}{abs(col)}"
        neighbour = {"w": (1, 0), "e": (-1, 0), "n": (0, 1)}[side]
        inner = [(x + 13 * neighbour[0], z - 13), (x + 13 * neighbour[0], z + 13)]
        outer = [(x - 13 * neighbour[0], z - 13), (x - 13 * neighbour[0], z + 13)]
        if side == "n":
            inner, outer = (
                [(x - 13, z + 13), (x + 13, z + 13)],
                [(x - 13, z - 13), (x + 13, z - 13)],
            )
        near = [f"node:x_{a:g}_{b:g}".replace("-", "m") for a, b in inner]
        assert all(n in w.at for n in near), ident
        gate = w.node(f"gate_{ident}", sum(p[0] for p in inner) / 2, sum(p[1] for p in inner) / 2)
        w.split(gate)
        far = [f"node:{ident}_o{k}" for k in range(2)]
        plot, south = f"node:plot_{ident}", f"node:{ident}_s"
        nodes = [(far[k], *outer[k]) for k in range(2)] + [(plot, x, z + 10)]
        if side == "n":
            links = [(near[0], far[0]), (far[0], far[1]), (far[1], near[1]), (plot, gate)]
        else:
            nodes.append((south, x, z + 13))
            links = [
                (near[0], far[0]), (far[0], far[1]), (far[1], south), (south, near[1]),
                (plot, south),
            ]  # fmt: skip
        expansions.append(
            {"id": f"exp:{ident}", "side": side, "x": x, "z": z, "gate": gate,
             "nodes": [{"id": i, "x": r2(a), "z": r2(b)} for i, a, b in nodes],
             "edges": [list(e) for e in links]}
        )  # fmt: skip

    places = []
    for name, title, text in PLACES:
        ident = f"loc:{name}"
        p: dict[str, Any] = {"id": ident, "name": title, "description": text,
                             "anchor": anchors[ident], "indoor": name in SIZES}  # fmt: skip
        if name in VERBS:
            p["verbs"] = [VERBS[name]]
        if VERBS.get(name) == "eat":
            p["price"] = 8
        places.append(p)
    beat = ["mall", "bank", "square", "hospital", "cafe", "park", "market", "police"]
    return {
        "version": 1,
        "size_m": 330,
        "land": {
            "kind": "harbour",
            "blocks": [list(centre(c)) for c in sorted(cells)],
            "bridges": [{"x": r2(canal_x(z)), "z": z} for z in BRIDGES],
        },
        "nodes": [{"id": i, "x": x, "z": z} for i, (x, z) in w.at.items()],
        "edges": [list(e) for e in w.edges],
        "places": places,
        "homes": homes,
        "roles": {
            "police": {
                "title": "Police officer",
                "duty": "Keep the city safe: walk your round, look around, and check that people "
                "are fine.",
                "beat": [f"loc:{b}" for b in beat],
                "pay": 4,
            }
        },
        "jobs": [
            {
                "id": f"job:{n}",
                "title": t,
                "place": f"loc:{n}",
                "pay": pay,
                "shift_s": shift,
                "slots": slots,
            }
            for n, t, pay, shift, slots in JOBS
        ],  # fmt: skip
        "buildings": buildings,
        "objects": objects,
        "features": features,
        "expansions": expansions,
        "opened": [],
        "plot_count": 3,
        "expand_at": "loc:townhall",
        "sites": [],
        "zones": [
            {"name": "Canal Quarter", "x": 0, "z": -12},
            {"name": "Tower Quarter", "x": 50, "z": -64},
            {"name": "Scholars' Side", "x": -62, "z": -64},
            {"name": "West Homes", "x": -100, "z": -12},
            {"name": "East Docks", "x": 100, "z": -2},
        ],
    }


if __name__ == "__main__":
    city = build()
    OUT.write_text(json.dumps(city, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{OUT}: {len(city['nodes'])} nodes, {len(city['buildings'])} buildings")
