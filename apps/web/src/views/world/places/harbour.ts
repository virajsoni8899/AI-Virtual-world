/** Neon Harbour: the town the agents live in, drawn from their own map. Everything on land is
 * rebuilt when the map changes, so what agents build shows up. */
import * as THREE from "three";
import type { CityMap, Site } from "../../../store/world";
import {
  Builder,
  type Halos,
  type Make,
  T,
  ball,
  blob,
  box,
  cyl,
  dome,
  gable,
  hide,
  lathe,
  put,
  ring,
  sail,
  taper,
} from "../build";
import { HARBOUR_LAND, PLACES, R, canalX, dirAt } from "../globe";
import { FINISH, type Finish } from "../look";
import { BRIDGE_HALF, BRIDGE_WIDTH, SLAB_LIFT, STREET_LIFT, blocksOf, bridgeLift } from "../harbourMap";
import { cottage, townhouse } from "../homes";
import { C, Rng, TAU, V, hashText } from "../maths";

type Building = CityMap["buildings"][number];
type Feature = NonNullable<CityMap["features"]>[number];

const NEON = ["#ff4fa3", "#39e6ff", "#ffb347", "#9d6bff", "#5dffb0"];
const WALL = ["#5b6a9a", "#7a6fa8", "#46628f", "#8c7fa6", "#3f7a94", "#a08aa0"];
const AWNING = ["#e9765b", "#f0b45a", "#58b5ab", "#d77fa8"];
const CREAM = "#f7e6cf";
const STONE = "#e8dfe6";
const GOLD = "#f3c060";
const WARM = "#ffc878";
const FACING: Record<string, number> = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };

/** Stone walls with a broad coping along both sides of the canal. */
function quay(H: Builder): void {
  for (const s of [-1, 1]) {
    // outline of the wall, from the water up and over its coping, away from the canal
    const line = [
      [5.9, -3],
      [6.15, 4.72],
      [5.95, 4.76],
      [5.95, 5.1],
      [7.7, 5.1],
      [7.8, 4.8],
    ];
    for (let i = 0; i + 1 < line.length; i++) {
      const g = new THREE.PlaneGeometry(1, 1, 90, 1);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const z = -146 + (p.getX(k) + 0.5) * 174;
        const [d, h] = line[i + (p.getY(k) > 0 ? 1 : 0)];
        p.setXYZ(k, canalX(z) + s * d, h, z);
      }
      const list: THREE.BufferGeometry[] = [];
      put(
        list,
        s > 0 ? flip(g) : g,
        i ? "#cfc6c4" : "#a89c98",
        null,
        i ? "#d6cecb" : "#bdb2ac",
        undefined,
        0,
        i ? FINISH.stone : FINISH.brickwork,
      );
      const q = list[0].attributes.position;
      const at = list[0].attributes.at;
      for (let k = 0; k < q.count; k++) {
        const [x, h, z] = [q.getX(k), q.getY(k), q.getZ(k)];
        at.setXY(k, z, i === 3 ? x : h);
        const v = dirAt(H.p, x, z).multiplyScalar(R + h);
        q.setXYZ(k, v.x, v.y, v.z);
      }
      list[0].computeVertexNormals();
      H.parts.solid.push(list[0]);
    }
  }
}
const flip = (g: THREE.BufferGeometry) => {
  const a = g.index!;
  for (let i = 0; i < a.count; i += 3) {
    const v = a.getX(i);
    a.setX(i, a.getX(i + 1));
    a.setX(i + 1, v);
  }
  return g;
};

/** The Tide Gate and the piers: always there. */
export function buildBay(scene: THREE.Object3D, halos: Halos): void {
  const H = new Builder(PLACES.harbour, new Rng(11), halos);
  quay(H);
  const a = H.on(H.frame(0, 72, 0, 0, 1, true));
  for (const s of [-1, 1]) {
    a(
      "tower",
      taper(
        [
          [s * 40, -16, 0],
          [s * 38, 14, 0],
          [s * 27, 44, 0],
          [s * 9, 60, 0],
        ],
        6.5,
        1.6,
        36,
        14,
      ),
      "#e6e9f4",
      0,
      0,
      0,
      0,
      1,
      "#ffffff",
    );
    a(
      "glow",
      taper(
        [
          [s * 34.5, 4, 5],
          [s * 33.2, 16, 4.6],
          [s * 23.5, 42, 3.4],
          [s * 9, 57, 1.8],
        ],
        0.35,
        0.3,
        30,
        5,
      ),
      "#39e6ff",
    );
    a(
      "solid",
      lathe(
        [
          [0.1, -14],
          [11, -14],
          [11, 3],
          [9, 4.4],
          [0.1, 4.6],
        ],
        28,
      ),
      "#c9c3d2",
      s * 40,
    );
  }
  a("solid", ring(11, 1.3), GOLD, 0, 60, 0);
  a("glow", ball(6.4, 24), "#8ff4ff", 0, 60, 0);
  a("glow", ring(8.8, 0.25), "#ff7fc0", 0, 60, 0);
  halos.add(V().setFromMatrixPosition(H.frame(0, 72, 60, 0, 1, true)), "#8ff4ff", 60);
  for (const x of [-88, -62, 34, 58, 104]) {
    const p = H.on(H.frame(x, 46, 2.4, 0, 1, true));
    p("solid", box(4, 0.7, 30), "#b98a66");
    for (let i = -1; i <= 1; i++) {
      p("solid", cyl(0.4, 0.4, 12, 6), "#7a5a4a", 1.6, -9, i * 10);
      p("glow", ball(0.4, 6), WARM, -1.7, 2.6, i * 11);
    }
  }
  hide(scene, H.group(), H.p.up, 0.25);
}

// --- streets ------------------------------------------------------------------------------------------

/** A flat box laid onto the curve of the world. */
function bent(
  B: Builder,
  w: number,
  h: number,
  d: number,
  x: number,
  z: number,
  top: number,
  color: string,
  finish: Finish,
): void {
  const g = new THREE.BoxGeometry(w, h, d, 6, 1, 6);
  const list: THREE.BufferGeometry[] = [];
  put(list, g, color, null, color, undefined, 0, FINISH[finish]);
  const p = list[0].attributes.position;
  for (let i = 0; i < p.count; i++) {
    const at = dirAt(B.p, x + p.getX(i), z + p.getZ(i)).multiplyScalar(R + HARBOUR_LAND + top - h / 2 + p.getY(i));
    p.setXYZ(i, at.x, at.y, at.z);
  }
  list[0].computeVertexNormals();
  B.parts.solid.push(list[0]);
}

function lamp(a: Make, x: number, z: number): void {
  a("solid", cyl(0.09, 0.13, 3.7, 6), "#3b3f5e", x, 0, z);
  a("glow", ball(0.3, 6), WARM, x, 3.8, z);
}

function streets(B: Builder, map: CityMap): void {
  const blocks = blocksOf(map);
  for (const [x, z] of blocks) {
    bent(B, 30.4, 0.5, 30.4, x, z, STREET_LIFT, "#6a6a72", "asphalt");
    bent(B, 21.6, 0.5, 21.6, x, z, SLAB_LIFT - 0.02, "#d5cfc8", "stone"); // the kerb
    bent(B, 21, 0.5, 21, x, z, SLAB_LIFT, "#b9b0a8", "paving");
    const a = B.on(B.frame(x, z, SLAB_LIFT));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lamp(a, sx * 10.3, sz * 10.3);
  }
  for (const b of map.land?.bridges ?? []) {
    const top: THREE.Vector2[] = [];
    const under: THREE.Vector2[] = [];
    for (let i = -10; i <= 10; i++) {
      top.push(new THREE.Vector2(i, bridgeLift(i * 0.99)));
      under.push(new THREE.Vector2(i, bridgeLift(i * 0.99) - (Math.abs(i) > 8 ? 1.6 : 0.9)));
    }
    const deck = new THREE.ExtrudeGeometry(new THREE.Shape([...top, ...under.reverse()]), {
      depth: BRIDGE_WIDTH,
      bevelEnabled: false,
    });
    const a = B.on(B.frame(canalX(b.z), b.z, HARBOUR_LAND, 0, 1, true));
    a("solid", deck.translate(0, 0, -BRIDGE_WIDTH / 2), "#e4dce0", 0, 0, 0, 0, 1, "#f6f1ec");
    for (const s of [-1, 1]) {
      const rail = [-10, -5, 0, 5, 10].map((x): [number, number, number] => [
        x,
        bridgeLift(x * 0.99) + 1,
        s * (BRIDGE_WIDTH / 2 - 0.15),
      ]);
      a("solid", taper(rail, 0.14, 0.14, 20, 5), "#d9577a");
      for (let i = -2; i <= 2; i++) {
        const x = i * (BRIDGE_HALF / 2.6);
        a("solid", cyl(0.08, 0.1, 1.9, 5), "#3b3f5e", x, bridgeLift(x), s * (BRIDGE_WIDTH / 2 - 0.15));
        a("glow", ball(0.3, 6), "#ffd08a", x, bridgeLift(x) + 2, s * (BRIDGE_WIDTH / 2 - 0.15));
      }
    }
  }
}

// --- buildings ----------------------------------------------------------------------------------------
// Every recipe stands at the middle of its plot and faces +z.

function neonSigns(a: Make, rng: Rng, w: number, h: number, d: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const s = rng.pick([-1, 1]);
    const tall = rng.range(3, Math.max(3.5, Math.min(10, h * 0.45)));
    const y = rng.range(3.4, Math.max(4, h * 0.6 - tall));
    a("solid", box(0.4, tall + 0.7, 1.7), "#20254a", s * (w / 2 + 0.25), y, d / 2 - 1.1);
    a("glow", box(0.5, tall, 0.4), rng.pick(NEON), s * (w / 2 + 0.27), y + 0.35, d / 2 - 0.2);
  }
}

function doorway(a: Make, d: number, color = WARM, w = 1.7): void {
  a("solid", box(w + 0.7, 3.1, 0.3), "#20254a", 0, 0, d / 2 + 0.02);
  a("glow", box(w, 2.6, 0.2), color, 0, 0.1, d / 2 + 0.16);
}

function tower(a: Make, b: Building, rng: Rng): void {
  const col = rng.pick(WALL);
  let { w, d } = b;
  let y = 0;
  if (rng.next() < 0.18 && b.h > 26) {
    const r = Math.min(w, d) / 2;
    a("tower", cyl(r * 0.72, r, b.h, 18), col, 0, 0, 0, 0, 1, "#cbb7e0", 2);
    for (let i = 1; i < 4; i++)
      a("glow", ring(r * (1.06 - i * 0.06), 0.2).rotateX(Math.PI / 2), rng.pick(NEON), 0, (b.h * i) / 4);
    y = b.h;
  } else {
    const tiers = b.h > 30 ? 3 : b.h > 16 ? 2 : 1;
    for (let i = 0; i < tiers; i++) {
      const h = b.h / tiers;
      a("tower", box(w, h, d), col, 0, y, 0, 0, 1, C(col).lerp(C("#ffd6c0"), 0.3), 1);
      y += h;
      a("solid", box(w + 0.6, 0.6, d + 0.6), STONE, 0, y - 0.3, 0);
      w *= rng.range(0.68, 0.86);
      d *= rng.range(0.68, 0.86);
    }
  }
  if (b.h > 34) {
    a("solid", cyl(0.12, 0.35, 11, 6), STONE, 0, y);
    a("glow", ball(0.6, 6), "#ff5d5d", 0, y + 11);
  } else if (rng.next() < 0.6) {
    a("leaf", box(w * 0.8, 0.9, d * 0.8), "#5fae5a", 0, y + 0.3);
    a("leaf", blob(1.3), "#6fbf62", w * 0.2, y + 1.8);
  } else a("solid", cyl(1.2, 1.2, 2.2, 10), "#c98a5a", 0, y + 0.3);
  doorway(a, b.d);
  neonSigns(a, rng, b.w, b.h, b.d, b.style === "home" ? 1 : 2);
}

/** Columns along the front under a pointed roof. */
function temple(a: Make, w: number, h: number, d: number, wall: string, roof: string): void {
  a("solid", box(w, 0.7, d), STONE);
  a("tower", box(w - 2, h * 0.72, d - 3.4), wall, 0, 0.7, -1, 0, 1, "#fff3df", 1);
  for (let i = 0; i < 6; i++)
    a("solid", cyl(0.42, 0.5, h * 0.72, 10), "#f7f0e6", (i - 2.5) * ((w - 2.4) / 5), 0.7, d / 2 - 0.8);
  a("solid", box(w, 0.8, d), "#f7f0e6", 0, 0.7 + h * 0.72);
  a("solid", gable(w, h * 0.28, d), roof, 0, 1.5 + h * 0.72, 0, 0, 1, "#f1d9b0");
}

function awning(a: Make, w: number, d: number, color: string, y = 3.4): void {
  const n = Math.max(4, Math.round(w / 1.5));
  for (let i = 0; i < n; i++)
    a(
      "cloth",
      box(w / n, 0.16, 1.9),
      i % 2 ? "#fff4e0" : color,
      T((i - (n - 1) / 2) * (w / n), y, d / 2 + 0.7, 0, 1, 0.34),
    );
}

const RECIPES: Record<string, (a: Make, b: Building, rng: Rng) => void> = {
  tower,
  home: townhouse,
  office: (a, b, rng) => {
    let { w, d } = b;
    const h = b.h / 4;
    for (let i = 0; i < 4; i++) {
      a("tower", box(w, h, d), "#46628f", 0, i * h, 0, 0, 1, "#8fb7d8", 1);
      a("glow", box(w + 0.3, 0.3, d + 0.3), i % 2 ? "#ff4fa3" : "#39e6ff", 0, (i + 1) * h - 0.2);
      w *= 0.82;
      d *= 0.82;
    }
    a("solid", cyl(0.2, 0.7, 14, 8), STONE, 0, b.h);
    a("glow", ball(0.9, 8), "#ff5d5d", 0, b.h + 14);
    doorway(a, b.d, WARM, 4);
    neonSigns(a, rng, b.w, 40, b.d, 3);
  },
  bank: (a, b) => {
    a("tower", box(b.w, b.h, b.d), "#8c7fa6", 0, 0, 0, 0, 1, "#e6cfb0", 1);
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        a("solid", box(1.1, b.h + 1, 1.1), "#f1e3c8", s * (b.w / 2 - 0.3), 0, t * (b.d / 2 - 0.3));
    a("solid", box(b.w + 0.8, 1, b.d + 0.8), GOLD, 0, b.h);
    a("solid", new THREE.ConeGeometry(b.w * 0.55, 8, 4, 1).rotateY(Math.PI / 4), GOLD, 0, b.h + 5, 0, 0, 1, "#fff0b0");
    doorway(a, b.d, "#ffdf7a", 3.4);
  },
  hospital: (a, b) => {
    a("tower", box(b.w, b.h * 0.4, b.d), "#dfe9f4", 0, 0, 0, 0, 1, "#ffffff", 1);
    a("tower", box(b.w * 0.6, b.h, b.d * 0.7), "#dfe9f4", 0, 0, -1.4, 0, 1, "#ffffff", 1);
    a("solid", cyl(4.4, 4.4, 0.5, 24), "#6e7ba0", 0, b.h, -1.4);
    a("glow", ring(3.6, 0.16).rotateX(Math.PI / 2), "#5dffb0", 0, b.h + 0.6, -1.4);
    for (const [w, h] of [
      [4.4, 1.4],
      [1.4, 4.4],
    ])
      a("glow", box(w, h, 0.3), "#ff4d5e", 0, b.h * 0.78 - h / 2, b.d * 0.35 - 1.2);
    doorway(a, b.d, "#dffaff", 4);
  },
  civic: (a, b) => {
    temple(a, b.w, b.h * 0.7, b.d, "#e9dcc8", "#8f7fc4");
    a("solid", cyl(4.4, 4.6, 4, 24), "#f7f0e6", 0, b.h * 0.62, -1);
    a("solid", dome(4.6), "#3f9fa0", 0, b.h * 0.62 + 4, -1, 0, 1, "#aef0e0");
    a("solid", cyl(0.1, 0.25, 4, 6), GOLD, 0, b.h * 0.62 + 8.4, -1);
    a("glow", ring(4.7, 0.14).rotateX(Math.PI / 2), "#ffd98a", 0, b.h * 0.62 + 4, -1);
  },
  mall: (a, b, rng) => {
    a("tower", box(b.w, b.h, b.d), "#7a6fa8", 0, 0, 0, 0, 1, "#d7b6e6", 1);
    a("glow", box(b.w - 3, 4, 0.3), WARM, 0, 0.4, b.d / 2 + 0.05);
    a("solid", box(b.w + 1, 0.5, 2.4), "#20254a", 0, 4.8, b.d / 2 + 0.6);
    for (let i = 0; i < 5; i++)
      a("glow", box(2.5, rng.range(2.4, 4.6), 0.4), NEON[i], (i - 2) * 3.2, 5.8, b.d / 2 + 0.3);
    a("solid", dome(5), "#39a6c8", 0, b.h, 0, 0, [1, 0.6, 1], "#c8f4ff");
  },
  cafe: (a, b) => shopfront(a, b, CREAM, "#e9765b", "#c96f4a"),
  shop: (a, b) => shopfront(a, b, "#d5dbe8", "#58b5ab", "#6a5a86"),
  stall: (a, b, rng) => {
    // a stall faces the water: its long side is the front
    const [w, d] = [b.d, b.w];
    a("solid", box(w, 4.4, d), rng.pick([CREAM, "#e9d3c4", "#d5dbe8"]));
    a("glow", box(w - 1.8, 2.2, 0.15), WARM, 0, 0.9, d / 2 + 0.03);
    a("cloth", box(w - 0.2, 0.18, 1.6), rng.pick(AWNING), T(0, 3.9, d / 2 + 0.6, 0, 1, 0.32));
    a("solid", box(w + 0.4, 0.5, d + 0.4), "#6a5a86", 0, 4.4);
    a("glow", box(3.6, 0.9, 0.3), rng.pick(NEON), 0, 5.2, d / 2 - 0.2);
  },
  police: (a, b) => {
    a("tower", box(b.w, b.h * 0.55, b.d), "#5b6a9a", 0, 0, 0, 0, 1, "#b9c6e6", 1);
    a("tower", box(b.w * 0.45, b.h, b.d * 0.6), "#46628f", -b.w * 0.2, 0, -1, 0, 1, "#b9c6e6", 1);
    a("solid", box(b.w + 0.5, 0.6, b.d + 0.5), "#e8e4f0", 0, b.h * 0.55);
    a("glow", box(b.w * 0.5, 0.9, 0.3), "#4d8dff", b.w * 0.18, b.h * 0.42, b.d / 2 + 0.1);
    a("glow", ball(0.8, 10), "#4d8dff", 0, 4, b.d / 2 + 0.5);
    doorway(a, b.d, "#d6e6ff", 2.6);
  },
  market: (a, b, rng) => {
    a("solid", box(b.w, 0.5, b.d), "#d8c3a5");
    for (const x of [-1, 0, 1])
      for (const z of [-1, 1])
        a("solid", cyl(0.2, 0.25, b.h * 0.8, 6), "#7a4a3a", x * (b.w / 2 - 0.5), 0, z * (b.d / 2 - 0.5));
    for (let i = 0; i < 4; i++) {
      const [x0, x1] = [(i / 4 - 0.5) * b.w, ((i + 1) / 4 - 0.5) * b.w];
      const [y0, y1] = i % 2 ? [b.h, b.h * 0.72] : [b.h * 0.72, b.h];
      a(
        "cloth",
        sail(V(x0, y0, -b.d / 2), V(x1, y1, -b.d / 2), V(x0, y0, b.d / 2), V(x1, y1, b.d / 2), 0.7),
        AWNING[i],
      );
    }
    for (const x of [-6, 6])
      for (const z of [-3.4, 1.6]) {
        a("solid", box(4, 1.1, 1.7), "#a8623f", x, 0.5, z);
        for (let k = 0; k < 5; k++)
          a(
            "solid",
            ball(0.4, 7),
            rng.pick(["#ef5a3c", "#ffc13d", "#79b84a", "#8a4f9e", "#f7e9c8"]),
            x - 1.6 + k * 0.8,
            1.9,
            z,
          );
        a("glow", ball(0.32, 6), "#ffb45a", x, 4, z);
      }
  },
  library: (a, b) => {
    temple(a, b.w, b.h, b.d, "#e2cfae", "#46708f");
    doorway(a, b.d - 5.4, WARM, 2.4);
  },
  university: (a, b) => {
    temple(a, b.w, b.h * 0.6, b.d, "#e0c8b0", "#b8574a");
    a("tower", box(5, b.h, 5), "#c98f76", 0, 0, -2.6, 0, 1, "#f1d3b4", 1);
    a("solid", new THREE.ConeGeometry(4.2, 6, 4, 1).rotateY(Math.PI / 4), "#46708f", 0, b.h + 3, -2.6, 0, 1, "#8fb7c4");
    a("glow", cyl(1.3, 1.3, 0.3, 20).rotateX(Math.PI / 2), "#fff0c0", 0, b.h - 2.6, 0);
  },
  school: (a, b) => {
    a("tower", box(b.w, b.h * 0.7, b.d), "#d99a6c", 0, 0, 0, 0, 1, "#f7d9a8", 1);
    a("solid", gable(b.d + 1.4, b.h * 0.34, b.w + 1), "#b8574a", 0, b.h * 0.7, 0, Math.PI / 2, 1, "#e98a6a");
    a("solid", box(3, b.h * 0.9, 2.2), "#f1d3b4", 0, 0, b.d / 2 - 0.6);
    a("glow", cyl(1, 1, 0.2, 20).rotateX(Math.PI / 2), "#fff0c0", 0, b.h * 0.8, b.d / 2 + 0.6);
    doorway(a, b.d + 1, WARM);
  },
  lab: (a, b) => {
    a("tower", box(b.w, b.h * 0.5, b.d), "#79b7cf", 0, 0, 0, 0, 1, "#e6fbff", 1);
    a("tower", dome(b.d * 0.42), "#79b7cf", 0, b.h * 0.5, 0, 0, 1, "#d6f6ff", 2);
    a("glow", ring(b.d * 0.43, 0.2).rotateX(Math.PI / 2), "#7ff0ff", 0, b.h * 0.5 + 0.2);
    a("solid", cyl(0.12, 0.2, 5, 6), STONE, b.w / 2 - 1.4, b.h * 0.5, -b.d / 2 + 1.4);
    a("glow", ball(0.4, 6), "#5dffb0", b.w / 2 - 1.4, b.h * 0.5 + 5, -b.d / 2 + 1.4);
    doorway(a, b.d, "#c8fbff", 3);
  },
  factory: (a, b) => {
    a("solid", box(b.w, b.h * 0.6, b.d), "#a0614e", 0, 0, 0, 0, 1, "#cf8a6a");
    for (let i = 0; i < 3; i++)
      a("solid", gable(b.w / 3, b.h * 0.3, b.d), "#5b6a7a", (i - 1) * (b.w / 3), b.h * 0.6, 0, 0, 1, "#9fb0bf");
    for (const x of [-1, 1]) {
      a("solid", cyl(0.9, 1.3, b.h * 1.5, 12), "#c9693f", x * 4.4, 0, -b.d / 2 + 2, 0, 1, "#f1d3b4");
      a("glow", ring(0.95, 0.14).rotateX(Math.PI / 2), "#ff5d5d", x * 4.4, b.h * 1.5, -b.d / 2 + 2);
    }
    for (const x of [-6, 6]) a("glow", box(3.4, 1.8, 0.2), WARM, x, 3, b.d / 2 + 0.05);
    doorway(a, b.d, WARM, 3.6);
  },
  warehouse: (a, b) => {
    a("solid", box(b.w, b.h * 0.6, b.d), "#6f7f98", 0, 0, 0, 0, 1, "#a9b8cc");
    a(
      "solid",
      cyl(b.w / 2, b.w / 2, b.d, 24)
        .rotateX(Math.PI / 2)
        .translate(0, 0, -b.d / 2),
      "#4f8a9c",
      0,
      b.h * 0.6,
      0,
      0,
      [1, 0.42, 1],
      "#a8d6de",
    );
    for (const x of [-5, 0, 5]) a("solid", box(3.6, 3.8, 0.3), x ? "#e9765b" : "#f0b45a", x, 0, b.d / 2 + 0.04);
    a("glow", box(6, 0.8, 0.3), "#ffb347", 0, b.h * 0.6 + 0.8, b.d / 2 + 0.1);
  },
  house: cottage,
};

function shopfront(a: Make, b: Building, wall: string, cloth: string, roof: string): void {
  a("solid", box(b.w, b.h, b.d), wall);
  a("solid", box(b.w + 0.6, 0.7, b.d + 0.6), roof, 0, b.h);
  for (const s of [-1, 1]) a("glow", box(b.w / 2 - 2, 2.1, 0.15), WARM, s * (b.w / 4 + 0.6), 0.9, b.d / 2 + 0.04);
  awning(a, b.w, b.d, cloth);
  a("glow", box(b.w * 0.5, 1.1, 0.3), NEON[wall === CREAM ? 2 : 1], 0, b.h - 1.7, b.d / 2 + 0.2);
  a("leaf", blob(1.1), "#6fbf62", b.w / 2 - 1.4, b.h + 1.3, 0);
  doorway(a, b.d);
}

export const STYLES = Object.keys(RECIPES);

// --- open spaces and building sites -------------------------------------------------------------------

function tree(a: Make, x: number, z: number, s: number, pink = false): void {
  a("solid", cyl(0.16, 0.26, 2.2 * s, 6), "#6e4a3c", x, 0, z);
  a("leaf", blob(1.7 * s), pink ? "#ec86a8" : "#4f9f55", x, 3 * s, z, x, [1, 0.85, 1], pink ? "#ffe0e6" : "#b9dc70");
}

function feature(a: Make, f: Feature): void {
  const k = f.scale ?? 1;
  if (f.kind === "fountain") {
    a("solid", cyl(7.8, 7.8, 0.12, 40), "#d9cfd8", 0, -0.08);
    a(
      "solid",
      lathe(
        [
          [3.4, 0],
          [3.4, 0.8],
          [3, 0.8],
          [2.9, 0.3],
          [0.1, 0.3],
        ],
        32,
      ),
      STONE,
      0,
      0,
      0,
      0,
      k,
    );
    a("water", cyl(2.9, 2.9, 0.1, 32), "#4fb4c4", 0, 0.5 * k, 0, 0, k);
    a(
      "solid",
      lathe(
        [
          [0.7, 0],
          [0.4, 1.2],
          [1.5, 1.9],
          [0.2, 2],
          [0.2, 2.8],
          [0.8, 3.2],
          [0.1, 3.3],
        ],
        20,
      ),
      STONE,
      0,
      0.3,
      0,
      0,
      k,
    );
    a("glow", ball(0.45, 8), "#c8fbff", 0, 5, 0);
    for (const [x, z] of [
      [-9.2, 0],
      [9.2, 0],
    ])
      tree(a, x, z + 4, 0.8, true);
  } else if (f.kind === "pond") {
    a("lawn", box(20.6, 0.1, 20.6), "#6fae55", 0, -0.02, 0, 0, 1, "#86c566");
    a("solid", cyl(3.3, 3.4, 0.3, 28), "#cfc4b4", 0, 0, 0, 0, k);
    a("water", cyl(3, 3, 0.1, 28), "#3f9fb4", 0, 0.28 * k, 0, 0, [k, 1, k]);
    for (const [x, z, s] of [
      [-9, -9, 1],
      [9, -9, 1.2],
      [9.2, 2.6, 0.8],
      [-9.2, 3, 0.9],
      [-4, -9.4, 0.8],
      [4.4, 9.2, 0.7],
    ])
      tree(a, x, z, s, z > 2);
  } else if (f.kind === "field") {
    const [w, d] = [f.w ?? 18, f.d ?? 13];
    a("lawn", box(w, 0.1, d), "#58a558", 0, -0.01, 0, 0, 1, "#6cbc62");
    for (const s of [-1, 1]) {
      a("solid", box(w - 1, 0.04, 0.14), "#ffffff", 0, 0.1, s * (d / 2 - 0.5), 0, 1, "#ffffff");
      a("solid", box(0.14, 0.04, d - 1), "#ffffff", s * (w / 2 - 0.5), 0.1, 0, 0, 1, "#ffffff");
      for (const t of [-1, 1]) a("solid", cyl(0.08, 0.08, 2, 5), "#ffffff", s * (w / 2 - 0.5), 0, t * 1.8);
      a("solid", box(0.14, 0.14, 3.7), "#ffffff", s * (w / 2 - 0.5), 2);
    }
    a("solid", ring(2, 0.06).rotateX(Math.PI / 2), "#ffffff", 0, 0.1);
    a("solid", ball(0.3, 8), "#ffffff", 1.2, 0.35, 0.6);
  } else if (f.kind === "plot") {
    a("solid", box(18, 0.08, 16), "#b08a63", 0, -0.01, 0, 0, 1, "#c9a37a");
    for (const x of [-9, 0, 9])
      for (const z of [-8, 8]) if (x || z < 0) a("solid", box(0.2, 1.2, 0.2), "#f3ece2", x, 0, z);
    a("solid", box(0.2, 2.2, 0.2), "#7a5a4a", 5.4, 0, 7);
    a("glow", box(2.8, 1.3, 0.15), "#5dffb0", 5.4, 1.9, 7);
  }
}

function object(a: Make, kind: string): void {
  if (kind === "bench") {
    a("solid", box(2.2, 0.14, 0.7), "#b98a66", 0, 0.5);
    a("solid", box(2.2, 0.7, 0.12), "#b98a66", 0, 0.6, -0.35);
    for (const s of [-1, 1]) a("solid", box(0.14, 0.5, 0.6), "#3b3f5e", s * 0.9);
  } else if (kind === "whiteboard" || kind === "notice_board") {
    const dark = kind === "notice_board";
    for (const s of [-1, 1]) a("solid", box(0.16, 3, 0.16), "#7a5a4a", s * 1.5, 0, -0.8);
    a("solid", box(3.3, 1.9, 0.18), dark ? "#a8623f" : "#f8fbff", 0, 1.1, -0.8, 0, 1, dark ? "#c98a5a" : "#ffffff");
    for (let i = 0; i < 4; i++)
      a(
        "solid",
        box(0.5, 0.6, 0.05),
        ["#ffe39a", "#9fe0ff", "#ffb0c8", "#c8f0a8"][i],
        -1.1 + i * 0.73,
        1.5 + (i % 2) * 0.4,
        -0.68,
      );
  }
}

/** Everything on land, from the map: rebuilt whenever agents finish something. */
export function buildTown(map: CityMap, halos: Halos): THREE.Group {
  const B = new Builder(PLACES.harbour, new Rng(11), halos);
  streets(B, map);
  for (const b of map.buildings) {
    const recipe = RECIPES[b.style ?? "tower"] ?? tower;
    const at = B.frame(b.x, b.z, SLAB_LIFT, FACING[b.front ?? "s"] ?? 0);
    recipe(B.on(at), b, new Rng(hashText(b.id)));
    B.contact(at, b.w - 0.6, b.d - 0.6, 0.5, 1.6);
  }
  for (const f of map.features ?? []) feature(B.on(B.frame(f.x, f.z, SLAB_LIFT)), f);
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  for (const o of map.objects) {
    const n = nodes.get(o.node);
    if (n) object(B.on(B.frame(n.x, n.z, SLAB_LIFT)), o.kind);
  }
  return B.group();
}

/** The things being built right now; `done` runs from 0 to 1. */
export function buildSite(site: Site, done: number, halos: Halos): THREE.Group {
  const B = new Builder(PLACES.harbour, new Rng(hashText(site.id)), halos);
  const a = B.on(B.frame(site.x, site.z, SLAB_LIFT));
  const [w, d, h] = [site.w ?? 16, site.d ?? 12, site.h ?? 1.2];
  if (site.kind === "street") {
    a("asphalt", box(24 * Math.max(0.08, done), 0.25, 24), "#6a6a72", 0, -0.2);
    a("solid", box(3, 1.6, 1.8), "#f0b45a", -4, 0, 3);
  } else {
    a("solid", box(w, 0.35, d), "#b8b0b8");
    a("solid", box(w - 1, Math.max(0.2, (h - 0.5) * done), d - 1), "#d8b48a", 0, 0.35);
    for (const x of [-1, 0, 1])
      for (const z of [-1, 1]) a("solid", cyl(0.1, 0.1, h + 1.6, 5), "#e0a24a", (x * w) / 2, 0, (z * d) / 2);
    for (let y = 2; y < h + 1; y += 2.2)
      for (const z of [-1, 1]) a("solid", box(w + 0.4, 0.16, 0.8), "#c98a5a", 0, y, (z * d) / 2);
  }
  for (let i = 0; i < 8; i++) {
    const q = (i / 8) * TAU;
    a(
      "solid",
      new THREE.ConeGeometry(0.35, 0.9, 8).translate(0, 0.45, 0),
      "#ff7a3c",
      Math.cos(q) * (w / 2 + 1.4),
      0,
      Math.sin(q) * (d / 2 + 1.4),
      0,
      1,
      "#ffe0c0",
    );
  }
  a("glow", ball(0.4, 6), "#ffb347", -w / 2 - 0.6, h + 2, d / 2);
  return B.group();
}
