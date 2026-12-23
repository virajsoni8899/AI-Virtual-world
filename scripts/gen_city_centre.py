"""Generate world/city.json: a 7 x 7 block city, laid out after the owner's reference image.

    python scripts/gen_city_centre.py world/city.json

Two separate networks, like a real city:
  * roads  - for cars: the grid of streets ("roads" in the file)
  * walks  - for people: pavements around every block, zebra crossings at every corner, garden
             and park paths, and a door into every building ("nodes"/"edges")

x runs east, z runs south. Zones: City Centre (middle), Business (north-east), Campus
(north-west), Residential (south-west), Industrial (south-east).
"""

import json
import math
import sys

PITCH = 40  # metres from street to street
BLOCKS = range(-3, 4)
LINES = [-140 + PITCH * i for i in range(8)]  # street centre lines
ROAD_W = 7.0
PAVE_W = 3.0
WALK = ROAD_W / 2 + PAVE_W / 2  # pavement centre line, measured from the street centre line
EDGE = PITCH / 2 - WALK  # the same line, measured from the block centre (15 m)

nodes: list[dict] = []
edges: list[list[str]] = []
places: list[dict] = []
homes: list[dict] = []
buildings: list[dict] = []
objects: list[dict] = []
features: list[dict] = []
road_nodes: list[dict] = []
road_edges: list[list[str]] = []
crossings: list[list[str]] = []


def r2(v: float) -> float:
    return round(v, 2) + 0.0


def node(nid: str, x: float, z: float, *links: str) -> str:
    nodes.append({"id": nid, "x": r2(x), "z": r2(z)})
    for other in links:
        edges.append([other, nid])
    return nid


# --- streets, corners and crossings ------------------------------------------------------------
def corner(i: int, j: int, sx: int, sz: int) -> str:
    return f"node:pv_{i}_{j}_{'n' if sz < 0 else 's'}{'w' if sx < 0 else 'e'}"


last = len(LINES) - 1
for i, x in enumerate(LINES):
    for j, z in enumerate(LINES):
        road_nodes.append({"id": f"road:{i}_{j}", "x": x, "z": z})
        if i < last:
            road_edges.append([f"road:{i}_{j}", f"road:{i + 1}_{j}"])
        if j < last:
            road_edges.append([f"road:{i}_{j}", f"road:{i}_{j + 1}"])
        for sx in (-1, 1):
            for sz in (-1, 1):
                node(corner(i, j, sx, sz), x + sx * WALK, z + sz * WALK)
        # across each arm of the junction: a zebra where there is a street, pavement where not
        for a, b, has_road in (
            (corner(i, j, -1, -1), corner(i, j, 1, -1), j > 0),
            (corner(i, j, -1, 1), corner(i, j, 1, 1), j < last),
            (corner(i, j, -1, -1), corner(i, j, -1, 1), i > 0),
            (corner(i, j, 1, -1), corner(i, j, 1, 1), i < last),
        ):
            edges.append([a, b])
            if has_road:
                crossings.append([a, b])

# pavement around the outside of the ring road
for k in range(last):
    edges.append([corner(k, 0, 1, -1), corner(k + 1, 0, -1, -1)])
    edges.append([corner(k, last, 1, 1), corner(k + 1, last, -1, 1)])
    edges.append([corner(0, k, -1, 1), corner(0, k + 1, -1, -1)])
    edges.append([corner(last, k, 1, 1), corner(last, k + 1, 1, -1)])

# the pavement on each side of each block; gates are added while buildings are placed
gates: dict[tuple[int, int, str], dict[float, str]] = {}


def gate(bx: int, bz: int, side: str, along: float) -> str:
    """The point on a block's pavement next to `along` (metres from the middle of that side)."""
    chain = gates.setdefault((bx, bz, side), {})
    if along not in chain:
        cx, cz = bx * PITCH, bz * PITCH
        x, z = {
            "n": (cx + along, cz - EDGE),
            "s": (cx + along, cz + EDGE),
            "w": (cx - EDGE, cz + along),
            "e": (cx + EDGE, cz + along),
        }[side]
        nid = f"node:gate_{bx + 3}_{bz + 3}_{side}{len(chain)}"
        nodes.append({"id": nid, "x": r2(x), "z": r2(z)})
        chain[along] = nid
    return chain[along]


def close_pavements() -> None:
    for bx in BLOCKS:
        for bz in BLOCKS:
            i, j = bx + 3, bz + 3
            for side, a, b in (
                ("n", corner(i, j, 1, 1), corner(i + 1, j, -1, 1)),
                ("s", corner(i, j + 1, 1, -1), corner(i + 1, j + 1, -1, -1)),
                ("w", corner(i, j, 1, 1), corner(i, j + 1, 1, -1)),
                ("e", corner(i + 1, j, -1, 1), corner(i + 1, j + 1, -1, -1)),
            ):
                chain = gates.get((bx, bz, side), {})
                run = [a, *(chain[k] for k in sorted(chain)), b]
                edges.extend([p, q] for p, q in zip(run, run[1:], strict=False))


# --- things on blocks ----------------------------------------------------------------------------
OUT = {"n": (0, -1), "s": (0, 1), "w": (-1, 0), "e": (1, 0)}


def place(pid: str, name: str, desc: str, anchor: str, indoor: bool) -> None:
    places.append(
        {"id": f"loc:{pid}", "name": name, "description": desc, "anchor": anchor, "indoor": indoor}
    )


def build(
    bid: str,
    block: tuple[int, int],
    dx: float,
    dz: float,
    w: float,
    d: float,
    h: float,
    style: str,
    front: str,
    name: str = "",
    desc: str = "",
) -> None:
    """A building with a door on its `front` side and a path from the door to the pavement.
    With a name it is also a place that agents can walk into."""
    bx, bz = block
    x, z = bx * PITCH + dx, bz * PITCH + dz
    ox, oz = OUT[front]
    g = gate(bx, bz, front, dx if front in "ns" else dz)
    reach = (d if front in "ns" else w) / 2 + 0.7
    door = node(f"node:{bid}_door", x + ox * reach, z + oz * reach, g)
    if name:
        inside = node(f"node:{bid}_in", x, z, door)
        place(bid, name, desc, inside, True)
    buildings.append(
        {
            "id": f"bld:{bid}",
            "place": f"loc:{bid}" if name else None,
            "x": x,
            "z": z,
            "w": w,
            "d": d,
            "h": h,
            "style": style,
            "front": front,
        }
    )


def bench(name: str, x: float, z: float, link: str) -> None:
    k = sum(o["kind"] == "bench" for o in objects) + 1
    n = node(f"node:bench_{k}", x, z, link)
    objects.append(
        {
            "id": f"obj:bench_{k}",
            "kind": "bench",
            "name": name,
            "node": n,
            "verbs": ["sit", "stand"],
        }
    )


def ring(prefix: str, bx: int, bz: int, radius: float) -> list[str]:
    """An eight-sided path around the middle of a block, joined to all four pavements."""
    cx, cz = bx * PITCH, bz * PITCH
    ids = []
    for k in range(8):  # 0 = north, then clockwise
        a = math.radians(45 * k)
        ids.append(node(f"node:{prefix}_{k}", cx + radius * math.sin(a), cz - radius * math.cos(a)))
    for k in range(8):
        edges.append([ids[k], ids[(k + 1) % 8]])
    for k, side in ((0, "n"), (2, "e"), (4, "s"), (6, "w")):
        edges.append([gate(bx, bz, side, 0.0), ids[k]])
    return ids


def houses(bx: int, bz: int) -> None:
    for k, (dx, dz) in enumerate([(-7, -6.5), (7, -6.5), (-7, 6.5), (7, 6.5)]):
        bid = f"house_{bx + 3}_{bz + 3}_{k}"
        build(
            bid,
            (bx, bz),
            dx,
            dz,
            9,
            8,
            5.5,
            "house",
            "n" if dz < 0 else "s",
        )
        inside = node(f"node:{bid}_in", bx * PITCH + dx, bz * PITCH + dz, f"node:{bid}_door")
        homes.append({"id": f"home:{bid}", "name": f"House {len(homes) + 1}", "anchor": inside})
        buildings[-1]["place"] = f"home:{bid}"


def flats(bx: int, bz: int, h: float) -> None:
    build(f"flats_{bx + 3}_{bz + 3}_a", (bx, bz), 0, -7.5, 22, 9, h, "apartment", "n")
    build(f"flats_{bx + 3}_{bz + 3}_b", (bx, bz), 0, 7.5, 22, 9, h * 0.75, "apartment", "s")


def tower(bx: int, bz: int, w: float, d: float, h: float) -> None:
    build(f"tower_{bx + 3}_{bz + 3}", (bx, bz), 0, 0, w, d, h, "office", "s")


def shops(bx: int, bz: int) -> None:
    for k, (dx, dz) in enumerate([(-7, -7), (7, -7), (-7, 7), (7, 7)]):
        build(
            f"shop_{bx + 3}_{bz + 3}_{k}",
            (bx, bz),
            dx,
            dz,
            11,
            9,
            6.5,
            "shop",
            "n" if dz < 0 else "s",
        )


# City Centre -------------------------------------------------------------------------------------
plaza = ring("plaza", 0, 0, 10)
place(
    "plaza",
    "Central Plaza",
    "A wide square with a big fountain and a notice board.",
    plaza[4],
    False,
)
features.append({"kind": "fountain", "x": 0, "z": 0, "scale": 2.0})
node("node:plaza_board", 10.5, -10.5, plaza[1])
objects.append(
    {
        "id": "obj:plaza_board",
        "kind": "notice_board",
        "name": "Plaza notice board",
        "node": "node:plaza_board",
        "verbs": ["read", "post"],
    }
)
for px, pz, at in ((10.5, 10.5, 3), (-10.5, 10.5, 5), (-10.5, -10.5, 7)):
    bench(f"Plaza bench {at // 2}", px, pz, plaza[at])

build(
    "hospital",
    (-1, -1),
    0,
    -1,
    22,
    18,
    12,
    "hospital",
    "s",
    "City Hospital",
    "A clean white hospital with a red cross over the door.",
)
build(
    "townhall",
    (0, -2),
    0,
    -1,
    22,
    16,
    13,
    "civic",
    "s",
    "Town Hall",
    "The columned town hall, where the city's decisions are made.",
)
build(
    "office",
    (1, -1),
    0,
    0,
    18,
    18,
    34,
    "office",
    "s",
    "Office Building",
    "A tall glass office tower.",
)
build(
    "mall",
    (1, 0),
    0,
    0,
    22,
    22,
    11,
    "mall",
    "w",
    "City Mall",
    "A busy mall with a striped awning and big windows.",
)
build(
    "cafe",
    (-1, 0),
    6,
    -5.5,
    13,
    11,
    7,
    "cafe",
    "e",
    "Café",
    "A cosy red-brick café with a striped awning.",
)
build("bakery", (-1, 0), -7, 7, 11, 9, 6.5, "shop", "s")
build("bookshop", (-1, 0), 7, 7, 11, 9, 6.5, "shop", "s")
build("tailor", (-1, 0), -8, -7, 9, 9, 6.5, "shop", "n")
build(
    "police",
    (0, 1),
    0,
    0,
    20,
    15,
    9,
    "police",
    "n",
    "Police Station",
    "The police station, with a blue sign and patrol cars outside.",
)
build(
    "market",
    (1, 1),
    0,
    0,
    22,
    16,
    7,
    "mall",
    "n",
    "Market Hall",
    "A covered market full of food stalls.",
)

sq = [gate(0, -1, s, 0.0) for s in "nesw"]
node("node:square_c", 0, -PITCH, *sq)
node("node:square_wb", 7, -PITCH - 7, "node:square_c")
place(
    "square",
    "Whiteboard Square",
    "A paved square with a big public whiteboard.",
    "node:square_c",
    False,
)
objects.append(
    {
        "id": "obj:square_whiteboard",
        "kind": "whiteboard",
        "name": "Square whiteboard",
        "node": "node:square_wb",
        "verbs": ["read", "write", "erase"],
    }
)
bench("Square bench", -7, -PITCH + 7, "node:square_c")

park = ring("park", -1, 1, 9)
place("park", "Park", "Trees, a pond and quiet benches.", park[4], False)
features.append({"kind": "pond", "x": -PITCH, "z": PITCH, "scale": 2.4})
for n, (px, pz, at) in enumerate(((10.5, 10.5, 3), (-10.5, 10.5, 5), (-10.5, -10.5, 7)), start=1):
    bench(f"Park bench {n}", -PITCH + px, PITCH + pz, park[at])

# Campus (north-west) ---------------------------------------------------------------------------
build(
    "library",
    (-1, -2),
    0,
    -1,
    22,
    16,
    10,
    "library",
    "s",
    "Library",
    "A columned library full of public-domain books.",
)
node("node:library_shelf", -PITCH + 6, -2 * PITCH - 4, "node:library_in")
objects.append(
    {
        "id": "obj:library_shelf",
        "kind": "shelf",
        "name": "Library shelf",
        "node": "node:library_shelf",
        "verbs": ["browse", "read"],
    }
)
build(
    "university",
    (-2, -2),
    0,
    -1,
    23,
    17,
    13,
    "civic",
    "s",
    "University",
    "Lecture halls behind a row of columns.",
)
build(
    "school",
    (-2, -1),
    0,
    0,
    22,
    14,
    8,
    "school",
    "s",
    "School",
    "A red-brick school with big windows.",
)
build(
    "science_lab",
    (-3, -2),
    0,
    0,
    20,
    16,
    11,
    "lab",
    "s",
    "Science Lab",
    "A bright white laboratory building.",
)
flats(-3, -3, 14)
flats(-2, -3, 14)
flats(-3, -1, 11)
features.append({"kind": "field", "x": -PITCH, "z": -3 * PITCH, "w": 26, "d": 17})
node("node:field_side", -PITCH, -3 * PITCH + 10.5, gate(-1, -3, "s", 0.0))
place(
    "field", "Sports Field", "A green football pitch beside the campus.", "node:field_side", False
)

# Business (north-east) -------------------------------------------------------------------------
build(
    "bank", (2, -1), 0, 0, 20, 16, 12, "civic", "s", "Bank", "A solid old bank with stone columns."
)
for (tx, tz), (w, d, h) in {
    (1, -2): (20, 16, 26),
    (2, -2): (17, 17, 44),
    (3, -2): (18, 18, 30),
    (1, -3): (18, 18, 22),
    (2, -3): (20, 16, 32),
    (3, -3): (16, 16, 38),
    (3, -1): (20, 18, 20),
}.items():
    tower(tx, tz, w, d, h)
flats(0, -3, 18)

# Residential (south-west) ----------------------------------------------------------------------
flats(-2, 0, 14)
flats(0, 3, 12)
for hx, hz in ((-3, 0), (-3, 1), (-2, 1), (-3, 2), (-2, 2), (-1, 2), (-3, 3), (-2, 3), (-1, 3)):
    houses(hx, hz)

# Industrial (south-east) -----------------------------------------------------------------------
shops(2, 0)
flats(3, 0, 12)
build(
    "factory",
    (3, 2),
    0,
    0,
    24,
    18,
    11,
    "factory",
    "w",
    "Factory",
    "A busy factory with two tall chimneys.",
)
build(
    "warehouse",
    (2, 2),
    0,
    0,
    24,
    18,
    9,
    "warehouse",
    "e",
    "Warehouse",
    "A big storage hall for building materials.",
)
build("factory_2", (3, 3), 0, 0, 22, 20, 12, "factory", "n")
build("factory_3", (3, 1), 0, 0, 20, 18, 10, "factory", "s")
build("warehouse_2", (2, 3), 0, -7, 24, 11, 8, "warehouse", "n")
build("warehouse_3", (2, 3), 0, 7, 24, 11, 8, "warehouse", "s")
build("warehouse_4", (2, 1), 0, 0, 24, 16, 9, "warehouse", "s")

# Empty plots, ready for agents to build on -----------------------------------------------------
for pid, name, bx, bz in (
    ("plot_a", "Empty Plot A", 0, 2),
    ("plot_b", "Empty Plot B", 1, 2),
    ("plot_c", "Empty Plot C", 1, 3),
):
    node(f"node:{pid}", bx * PITCH, bz * PITCH + 11, gate(bx, bz, "s", 0.0))
    place(pid, name, "An empty plot of land, ready for something new.", f"node:{pid}", False)
    features.append(
        {
            "kind": "plot",
            "x": bx * PITCH,
            "z": bz * PITCH,
            "w": 20,
            "d": 20,
            "place": f"loc:{pid}",
        }
    )

# Cars parked beside a few buildings (moving traffic is simulated by the viewer)
for x, z in ((-7, PITCH - 11), (7, PITCH - 11)):
    features.append({"kind": "police_car", "x": x, "z": z})
for x, z in ((-PITCH - 8, -PITCH + 11.3), (-PITCH + 8, -PITCH + 11.3)):
    features.append({"kind": "ambulance", "x": x, "z": z})

close_pavements()

# What people can do at a place, and the round the police walk ----------------------------------
VERBS = {
    "cafe": ["eat"],
    "market": ["eat"],
    "park": ["relax"],
    "library": ["read"],
    "field": ["play"],
}
for p in places:
    if p["id"].removeprefix("loc:") in VERBS:
        p["verbs"] = VERBS[p["id"].removeprefix("loc:")]
        if "eat" in p["verbs"]:
            p["price"] = 8

jobs = [
    {
        "id": f"job:{pid}",
        "title": title,
        "place": f"loc:{pid}",
        "pay": pay,
        "shift_s": shift,
        "slots": slots,
    }
    for pid, title, pay, shift, slots in (
        ("cafe", "Barista", 10, 60, 1),
        ("market", "Stall keeper", 11, 60, 2),
        ("mall", "Shop assistant", 11, 60, 2),
        ("library", "Library assistant", 10, 60, 1),
        ("school", "Teaching assistant", 13, 75, 1),
        ("hospital", "Hospital helper", 14, 75, 2),
        ("office", "Office clerk", 14, 80, 3),
        ("factory", "Factory worker", 20, 100, 3),
        ("warehouse", "Porter", 18, 90, 2),
    )
]
roles = {
    "police": {
        "title": "Police officer",
        "duty": "Keep the city safe: walk your round, look around, and check that people are fine.",
        "beat": [
            "loc:mall",
            "loc:bank",
            "loc:square",
            "loc:hospital",
            "loc:cafe",
            "loc:park",
            "loc:market",
            "loc:police",
        ],
        "pay": 4,
    }
}

zones = [
    {"name": "City Centre", "x": 0, "z": 0},
    {"name": "Business District", "x": 80, "z": -90},
    {"name": "Campus District", "x": -85, "z": -90},
    {"name": "Residential District", "x": -90, "z": 80},
    {"name": "Industrial District", "x": 100, "z": 85},
]

city = {
    "version": 1,
    "size_m": 300,
    "nodes": nodes,
    "edges": edges,
    "places": places,
    "homes": homes,
    "roles": roles,
    "jobs": jobs,
    "buildings": buildings,
    "objects": objects,
    "features": features,
    # how the city grows: see server/agentworld_server/world/growth.py
    "blocks": [[bx + 3, bz + 3] for bx in BLOCKS for bz in BLOCKS],
    "plot_count": 3,
    "expand_at": "loc:townhall",
    "sites": [],
    "zones": zones,
    "roads": {
        "width": ROAD_W,
        "pavement": PAVE_W,
        "nodes": road_nodes,
        "edges": road_edges,
        "crossings": crossings,
    },
}
with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as f:
    # one item per line keeps diffs readable without a 10,000-line file
    f.write("{\n")
    for n_key, (key, value) in enumerate(city.items()):
        end = ",\n" if n_key < len(city) - 1 else "\n"
        if isinstance(value, list):
            rows = ",\n".join("  " + json.dumps(v, ensure_ascii=False) for v in value)
            f.write(f' "{key}": [\n{rows}\n ]{end}')
        else:
            f.write(f' "{key}": {json.dumps(value, ensure_ascii=False)}{end}')
    f.write("}\n")
print(
    len(nodes),
    "walk nodes,",
    len(buildings),
    "buildings,",
    len(places),
    "places,",
    len(road_edges),
    "streets",
)
