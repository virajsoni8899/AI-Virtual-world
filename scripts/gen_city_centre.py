"""Generate world/city.json: the City Centre district, laid out after the owner's reference image.

    python scripts/gen_city_centre.py world/city.json

Fountain plaza in the middle; hospital, glass office tower, mall and a small square face it;
library and café to the east, town hall/offices/shop to the north, apartments and a park with a
pond to the west, a row of coloured-roof houses to the south, and one empty plot for building.
"""

import json
import sys

G = [-40, -20, 0, 20, 40]


def gid(x: int, z: int) -> str:
    return f"node:st_{x}_{z}".replace("-", "m")


nodes: list[dict] = []
edges: list[list[str]] = []
for x in G:
    for z in G:
        nodes.append({"id": gid(x, z), "x": x, "z": z})
for x in G:
    for i in range(4):
        edges.append([gid(x, G[i]), gid(x, G[i + 1])])
        edges.append([gid(G[i], x), gid(G[i + 1], x)])


def node(nid: str, x: float, z: float, link: str) -> None:
    nodes.append({"id": nid, "x": x, "z": z})
    edges.append([link, nid])


# interiors around the plaza open onto it; the others onto their nearest street corner
node("node:hospital_in", -10, -10, gid(0, 0))
node("node:office_in", 10, -10, gid(0, 0))
node("node:mall_in", 10, 10, gid(0, 0))
node("node:square_c", -10, 10, gid(0, 0))
node("node:square_wb", -10, 14, "node:square_c")
node("node:library_in", 30, -10, gid(20, 0))
node("node:library_shelf", 33, -13, "node:library_in")
node("node:cafe_in", 30, 10, gid(20, 0))
node("node:park_c", -30, 10, gid(-20, 0))
for i, (dx, dz) in enumerate([(-6, -4), (6, -4), (0, 7)], start=1):
    node(f"node:park_bench_{i}", -30 + dx, 10 + dz, "node:park_c")
node("node:plaza_board", 0, -6, gid(0, 0))
node("node:plot_a", 30, 30, gid(20, 20))


def place(i: str, name: str, desc: str, anchor: str, indoor: bool) -> dict:
    return {"id": i, "name": name, "description": desc, "anchor": anchor, "indoor": indoor}


places = [
    place(
        "loc:plaza",
        "Central Plaza",
        "A wide square with a big fountain and a notice board.",
        gid(0, 0),
        False,
    ),
    place(
        "loc:hospital",
        "City Hospital",
        "A clean white hospital with a red cross over the door.",
        "node:hospital_in",
        True,
    ),
    place("loc:office", "Office Building", "A tall glass office tower.", "node:office_in", True),
    place(
        "loc:mall",
        "City Mall",
        "A busy mall with a striped awning and big windows.",
        "node:mall_in",
        True,
    ),
    place(
        "loc:library",
        "Library",
        "A columned library full of public-domain books.",
        "node:library_in",
        True,
    ),
    place("loc:cafe", "Café", "A cosy red-brick café with a striped awning.", "node:cafe_in", True),
    place("loc:park", "Park", "Trees, a pond and three benches.", "node:park_c", False),
    place(
        "loc:square",
        "Whiteboard Square",
        "A small square with a big public whiteboard.",
        "node:square_c",
        False,
    ),
    place(
        "loc:plot_a",
        "Empty Plot",
        "An empty plot of land, ready for something new.",
        "node:plot_a",
        False,
    ),
]


def bld(
    i: str, p: str | None, x: float, z: float, w: float, d: float, h: float, style: str
) -> dict:
    return {"id": i, "place": p, "x": x, "z": z, "w": w, "d": d, "h": h, "style": style}


buildings = [
    bld("bld:hospital", "loc:hospital", -10, -10, 11.5, 10, 9, "hospital"),
    bld("bld:office", "loc:office", 10, -10, 10, 10, 22, "office"),
    bld("bld:mall", "loc:mall", 10, 10, 11.5, 11, 8, "mall"),
    bld("bld:library", "loc:library", 30, -10, 11.5, 10, 8, "library"),
    bld("bld:cafe", "loc:cafe", 30, 10, 10, 9, 6.5, "cafe"),
    bld("bld:townhall", None, -10, -30, 11, 10, 11, "civic"),
    bld("bld:office_2", None, 10, -30, 9, 9, 16, "office"),
    bld("bld:shop_ne", None, 30, -30, 10, 9, 7, "shop"),
    bld("bld:flats_nw", None, -30, -30, 10, 9, 13, "apartment"),
    bld("bld:flats_w", None, -30, -10, 10, 9, 10, "apartment"),
]
for bx in (-30, -10, 10):
    for k, dx in enumerate((-4.2, 4.2)):
        buildings.append(
            bld(f"bld:house_{bx}_{k}".replace("-", "m"), None, bx + dx, 30, 6.5, 7, 5, "house")
        )

objects = [
    {
        "id": "obj:plaza_board",
        "kind": "notice_board",
        "name": "Plaza notice board",
        "node": "node:plaza_board",
        "verbs": ["read", "post"],
    },
    {
        "id": "obj:square_whiteboard",
        "kind": "whiteboard",
        "name": "Square whiteboard",
        "node": "node:square_wb",
        "verbs": ["read", "write", "erase"],
    },
    {
        "id": "obj:library_shelf",
        "kind": "shelf",
        "name": "Library shelf",
        "node": "node:library_shelf",
        "verbs": ["browse", "read"],
    },
] + [
    {
        "id": f"obj:park_bench_{n}",
        "kind": "bench",
        "name": f"Park bench {n}",
        "node": f"node:park_bench_{n}",
        "verbs": ["sit", "stand"],
    }
    for n in (1, 2, 3)
]

city = {
    "version": 1,
    "size_m": 120,
    "nodes": nodes,
    "edges": edges,
    "places": places,
    "buildings": buildings,
    "objects": objects,
}
with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as f:
    f.write(json.dumps(city, indent=1, ensure_ascii=False) + "\n")
print(len(nodes), "nodes,", len(buildings), "buildings,", len(places), "places")
