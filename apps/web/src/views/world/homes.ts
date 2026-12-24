/** Homes built the way real ones are: a stone base, walls with set-in windows, a door with steps
 * and a lantern, and a pitched roof with eaves, chimney and dormers. Every home faces +z. */
import * as THREE from "three";
import { type Colour, type Kind, type Make, T, ball, box, cyl, small } from "./build";
import type { Rng } from "./maths";

/** Works in the space of `m`, for things on a wall or a roof. */
export const inside =
  (a: Make, m: THREE.Matrix4): Make =>
  (kind, g, color, x = 0, y = 0, z = 0, ry = 0, s = 1, top, win) =>
    a(kind, g, color, m.clone().multiply(x instanceof THREE.Matrix4 ? x : T(x, y, z, ry, s)), 0, 0, 0, 1, top, win);

/** Leaves out the faces against the wall, which nobody sees. */
function facingOut(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const [p, n] = [g.attributes.position, g.attributes.normal];
  const [pos, nor]: number[][] = [[], []];
  for (let i = 0; i < p.count; i += 3)
    if (n.getZ(i) > -0.5)
      for (let k = i; k < i + 3; k++) {
        pos.push(p.getX(k), p.getY(k), p.getZ(k));
        nor.push(n.getX(k), n.getY(k), n.getZ(k));
      }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

const frames = new Map<string, THREE.BufferGeometry>();
/** A window frame with real openings, so that the glass sits back in it. */
function frame(w: number, h: number, across: number, up: number): THREE.BufferGeometry {
  const key = [w, h, across, up].map((v) => v.toFixed(2)).join();
  let g = frames.get(key);
  if (!g) {
    const [edge, bar] = [0.13, 0.055];
    const s = new THREE.Shape([
      new THREE.Vector2(-w / 2 - edge, -edge),
      new THREE.Vector2(w / 2 + edge, -edge),
      new THREE.Vector2(w / 2 + edge, h + edge),
      new THREE.Vector2(-w / 2 - edge, h + edge),
    ]);
    for (let i = 0; i < across; i++)
      for (let j = 0; j < up; j++) {
        const [x0, x1] = [
          -w / 2 + (w * i) / across + (i ? bar / 2 : 0),
          -w / 2 + (w * (i + 1)) / across - (i < across - 1 ? bar / 2 : 0),
        ];
        const [y0, y1] = [(h * j) / up + (j ? bar / 2 : 0), (h * (j + 1)) / up - (j < up - 1 ? bar / 2 : 0)];
        s.holes.push(
          new THREE.Path([
            new THREE.Vector2(x0, y0),
            new THREE.Vector2(x0, y1),
            new THREE.Vector2(x1, y1),
            new THREE.Vector2(x1, y0),
          ]),
        );
      }
    g = small(facingOut(new THREE.ExtrudeGeometry(s, { depth: 0.17, bevelEnabled: false })));
    frames.set(key, g);
  }
  return g.clone();
}

/** Rooms behind the glass: most are lit warmly in the evening, some stay dark. */
const ROOMS = ["#ffcf8a", "#ffc070", "#ffe0ae", "#ffb45e", "#8a6a48", "#3a3442"];
export interface Panes {
  trim?: Colour;
  shutters?: Colour;
  flowers?: boolean;
  across?: number;
  up?: number;
}
export function windowAt(
  a: Make,
  rng: Rng,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  { trim = "#f4efe6", shutters, flowers, across = 2, up = 2 }: Panes = {},
): void {
  a("paint", frame(w, h, across, up), trim, x, y, z);
  a("pane", new THREE.PlaneGeometry(w, h), rng.pick(ROOMS), x, y + h / 2, z + 0.04);
  a("stone", small(box(w + 0.46, 0.1, 0.32)), "#d8d0c6", x, y - 0.22, z + 0.12);
  if (shutters)
    for (const s of [-1, 1])
      a("wood", small(box(w * 0.46, h + 0.14, 0.07)), shutters, x + s * (w * 0.74 + 0.13), y - 0.07, z + 0.05);
  if (flowers) {
    a("wood", small(box(w + 0.2, 0.26, 0.3)), "#7a4f35", x, y - 0.4, z + 0.36);
    for (let i = 0; i < 3; i++)
      a(
        "leaf",
        new THREE.IcosahedronGeometry(0.2, 1),
        "#4f8f45",
        x + (i - 1) * w * 0.36,
        y - 0.06,
        z + 0.36,
        i,
        [1.3, 0.8, 1],
        rng.pick(["#ff8fa8", "#ffd45e", "#f2f0ff", "#e8506a"]),
      );
  }
}

export function doorAt(a: Make, z: number, color: Colour, trim: Colour, { x = 0, steps = 2, hood = true } = {}): void {
  const foot = steps * 0.17;
  for (let i = 0; i < steps; i++)
    a(
      "stone",
      box(2.1 + (steps - i) * 0.3, 0.17, (steps - i) * 0.34 + 0.3),
      "#c9c1b8",
      x,
      i * 0.17,
      z + ((steps - i) * 0.34 + 0.3) / 2,
    );
  a("paint", frame(1.15, 2.75, 1, 1), trim, x, foot, z);
  a("wood", box(1.15, 2.15, 0.08), color, x, foot, z + 0.03);
  for (const [px, py, ph] of [
    [-0.27, 0.25, 0.7],
    [0.27, 0.25, 0.7],
    [-0.27, 1.15, 0.8],
    [0.27, 1.15, 0.8],
  ] as const)
    a("wood", small(box(0.4, ph, 0.03)), color, x + px, foot + py, z + 0.1);
  a("pane", new THREE.PlaneGeometry(1.15, 0.5), "#ffd08a", x, foot + 2.48, z + 0.05);
  a("metal", small(ball(0.055, 5)), "#d9b160", x + 0.44, foot + 1.05, z + 0.16);
  a("metal", box(0.06, 0.06, 0.26), "#2c2f3c", x + 0.92, foot + 2.12, z + 0.12);
  a("glow", ball(0.13, 8), "#ffc878", x + 0.92, foot + 1.98, z + 0.26);
  if (hood) {
    a("tile", box(2.1, 0.12, 1.1), "#5a5f70", T(x, foot + 3.12, z + 0.46, 0, 1, 0.26));
    for (const s of [-1, 1])
      a("wood", box(0.09, 0.09, 0.8), "#6b4a34", T(x + s * 0.85, foot + 2.78, z + 0.36, 0, 1, -0.7));
  }
}

/** Two tiled slopes with eaves over the end walls. The ridge runs along x, `w` wide. */
export function pitchedRoof(
  a: Make,
  w: number,
  d: number,
  h: number,
  color: Colour,
  wall: [Kind, Colour],
  { eaves = 0.55, finish = "tile" as Kind, thick = 0.2, boards = "#efe7da" as Colour } = {},
): void {
  const end = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  a(
    wall[0],
    new THREE.ExtrudeGeometry(end, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2),
    wall[1],
    0,
    0,
    0,
    Math.PI / 2,
    1,
    wall[1],
  );
  const angle = Math.atan2(h, d / 2);
  const run = d / 2 + eaves;
  const length = run / Math.cos(angle);
  for (const s of [0, Math.PI]) {
    const side = inside(a, T(0, h, 0, s).multiply(T(0, 0, 0, 0, 1, angle)));
    side(finish, box(w + eaves * 2, thick, length + 0.06), color, 0, 0, length / 2 - 0.03, 0, 1, color);
    side("paint", box(w + eaves * 2 + 0.04, 0.2, 0.08), boards, 0, -0.08, length); // gutter board
    for (const e of [-1, 1]) side("paint", box(0.09, 0.3, length), boards, e * (w / 2 + eaves), -0.1, length / 2);
  }
  a(
    finish === "thatch" ? "wood" : "tile",
    cyl(0.17, 0.17, w + eaves * 2, 8).rotateZ(Math.PI / 2),
    finish === "thatch" ? "#6d5138" : color,
    w / 2 + eaves,
    h + thick * 0.8,
    0,
  );
}

export function chimney(a: Make, x: number, y: number, z: number, h: number, color: Colour = "#8f5040"): void {
  a("brick", box(0.85, h, 0.65), color, x, y, z);
  a("stone", box(1.05, 0.16, 0.85), "#b9b0a8", x, y + h, z);
  for (const s of [-1, 1]) a("paint", cyl(0.12, 0.15, 0.42, 8), "#b5573d", x + s * 0.22, y + h + 0.14, z);
}

const WALLS: [Kind, Colour][] = [
  ["brick", "#a5583f"],
  ["brick", "#8e4a3b"],
  ["brick", "#b9805a"],
  ["plaster", "#f0e2c6"],
  ["plaster", "#e6cfa0"],
  ["plaster", "#c9d3c0"],
  ["plaster", "#b9c8d2"],
  ["plaster", "#e8c4b0"],
  ["plaster", "#f4eee4"],
];
const ROOFS = ["#a94e38", "#8d4334", "#56606f", "#474e5c", "#6d5346"];
const DOORS = ["#2f5d62", "#8c2f2b", "#1f3a5c", "#3f6b46", "#5b3a24", "#c08a2e"];

export interface Plot {
  w: number;
  d: number;
  h: number;
}

/** A town house of two to nine floors; the tall ones get balconies and a flat or steep roof. */
export function townhouse(a: Make, b: Plot, rng: Rng): void {
  const [kind, color] = rng.pick(WALLS);
  const trim = kind === "brick" || rng.next() < 0.7 ? "#f3ede2" : "#5b4a40";
  const [w, d] = [b.w - 0.9, b.d - 1.7];
  const back = -0.45; // the house stands back a little, behind its steps and hedge
  const tall = b.h > 13;
  const roofH = tall ? 0 : Math.min(3, b.h * 0.3);
  const floors = Math.max(2, Math.round((b.h - roofH) / 3.05));
  const each = (b.h - roofH - 0.45) / floors;
  const top = b.h - roofH;
  const H = inside(a, T(0, 0, back));

  H("brickwork", box(w + 0.16, 0.5, d + 0.16), "#9d958f");
  H(kind, box(w, top - 0.45, d), color, 0, 0.45, 0, 0, 1, color);
  const shutters = !tall && kind === "plaster" && rng.next() < 0.6 ? rng.pick(DOORS) : undefined;
  const across = w > 7 ? 3 : 2;
  const gap = w / across;
  for (let f = 0; f < floors; f++) {
    const y = 0.45 + f * each + each * 0.27;
    const tallPane = Math.min(1.7, each * 0.54);
    if (f) H("stone", box(w + 0.18, 0.13, d + 0.18), trim, 0, 0.45 + f * each - 0.06);
    for (const face of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
      const end = face !== 0 && face !== Math.PI;
      const W = inside(H, T(0, 0, 0, face));
      const z = (end ? w : d) / 2;
      const n = end ? 2 : across;
      const step = end ? d / 2 : gap;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * step;
        if (face === 0 && f === 0 && Math.abs(x) < 1) continue; // the door
        if (end && rng.next() < 0.3) continue;
        const wide = end ? 0.95 : Math.min(1.25, gap * 0.52);
        windowAt(W, rng, x, y, z, wide, tallPane, {
          trim,
          shutters: end ? undefined : shutters,
          flowers: face === 0 && f > 0 && !tall && rng.next() < 0.4,
        });
      }
      if (tall && face === 0 && f > 0 && f % 2 === 1) balcony(W, gap * 0.9, y - 0.4, z);
    }
  }
  doorAt(H, d / 2, rng.pick(DOORS), trim, { hood: rng.next() < 0.6 });

  const roof = rng.pick(ROOFS);
  if (tall) {
    H("stone", box(w + 0.7, 0.34, d + 0.7), trim, 0, top - 0.1);
    H("stone", box(w + 0.3, 0.7, d + 0.3), trim, 0, top + 0.2);
    H("paving", box(w - 0.2, 0.06, d - 0.2), "#8d8a90", 0, top + 0.9);
    H("metal", box(1.8, 1, 1.2), "#9aa2ad", -w * 0.2, top + 0.9, -d * 0.18);
    H(kind, box(2, 2, 2), color, w * 0.24, top + 0.9, -d * 0.15);
    H("leaf", new THREE.IcosahedronGeometry(0.8, 2), "#5b9a4e", -w * 0.3, top + 1.5, d * 0.25);
  } else {
    pitchedRoof(inside(H, T(0, top, 0)), w, d, roofH, roof, [kind, color]);
    H("stone", box(w + 0.24, 0.2, d + 0.24), trim, 0, top - 0.16);
    chimney(H, rng.pick([-1, 1]) * w * 0.3, top + roofH * 0.35, -d * 0.16, roofH + 0.7);
    if (rng.next() < 0.65)
      dormer(inside(H, T(rng.pick([-1, 0, 1]) * w * 0.22, top, 0)), rng, d, roofH, roof, [kind, color], trim);
  }
  // hedges either side of the steps
  for (const s of [-1, 1]) {
    const long = w / 2 - 1.5;
    a(
      "leaf",
      new THREE.BoxGeometry(long, 0.75, 0.55, 5, 2, 2),
      "#3f7a3c",
      s * (1.5 + long / 2),
      0.36,
      b.d / 2 - 0.35,
      0,
      1,
      "#7db556",
    );
  }
}

function balcony(a: Make, w: number, y: number, z: number): void {
  a("stone", box(w, 0.16, 1), "#d8d0c6", 0, y, z + 0.5);
  a("metal", box(w, 0.06, 0.06), "#2c2f3c", 0, y + 1.05, z + 0.96);
  for (const s of [-1, 1]) a("metal", box(0.06, 0.06, 0.95), "#2c2f3c", s * (w / 2 - 0.04), y + 1.05, z + 0.5);
  for (let i = 0; i <= 6; i++)
    a("metal", small(box(0.035, 0.95, 0.035)), "#2c2f3c", (i / 6 - 0.5) * (w - 0.08), y + 0.14, z + 0.96);
}

function dormer(a: Make, rng: Rng, d: number, roofH: number, roof: Colour, wall: [Kind, Colour], trim: Colour): void {
  const z = d * 0.3;
  const y = roofH * 0.22;
  a(wall[0], box(1.5, 1.25, d * 0.3), wall[1], 0, y, z - d * 0.1);
  windowAt(a, rng, 0, y + 0.25, z + d * 0.05, 0.85, 0.8, { trim });
  pitchedRoof(inside(a, T(0, y + 1.25, z - d * 0.12, Math.PI / 2)), d * 0.36, 1.5, 0.6, roof, wall, {
    eaves: 0.2,
    thick: 0.12,
  });
}

/** A wider home in its own garden, with a porch. */
export function cottage(a: Make, b: Plot, rng: Rng): void {
  const wall = rng.pick(WALLS.slice(3));
  const trim = "#f3ede2";
  const roof = rng.pick(ROOFS);
  const [w, d] = [b.w - 2, b.d - 2.6];
  const top = b.h * 0.6 + 0.3;
  const H = inside(a, T(0, 0, -0.5));
  H("brickwork", box(w + 0.2, 0.5, d + 0.2), "#9d958f");
  H(wall[0], box(w, top - 0.4, d), wall[1], 0, 0.4, 0, 0, 1, wall[1]);
  const floors = Math.max(1, Math.round(top / 3));
  const each = (top - 0.4) / floors;
  for (let f = 0; f < floors; f++)
    for (const face of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
      const end = Math.abs(Math.sin(face)) > 0.5;
      const W = inside(H, T(0, 0, 0, face));
      const n = Math.max(2, Math.round((end ? d : w) / 3));
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * ((end ? d : w) / n);
        if (face === 0 && f === 0 && Math.abs(x) < 1.3) continue;
        windowAt(W, rng, x, 0.4 + f * each + each * 0.28, (end ? w : d) / 2, 1.2, Math.min(1.5, each * 0.5), {
          trim,
          shutters: end ? undefined : rng.pick(DOORS.slice(0, 1)),
          flowers: face === 0,
        });
      }
    }
  doorAt(H, d / 2, rng.pick(DOORS), trim, { hood: false });
  // porch
  for (const s of [-1, 1]) H("wood", box(0.16, 2.7, 0.16), trim, s * 1.7, 0, d / 2 + 1.5);
  H("tile", box(4.2, 0.14, 2), roof, T(0, 3.05, d / 2 + 0.8, 0, 1, 0.2));
  pitchedRoof(inside(H, T(0, top, 0)), w, d, b.h * 0.5, roof, wall, { eaves: 0.7 });
  chimney(H, w * 0.28, top + b.h * 0.15, -d * 0.14, b.h * 0.5);
  for (const s of [-1, 1])
    a(
      "leaf",
      new THREE.BoxGeometry(b.w / 2 - 1.6, 0.8, 0.6, 6, 2, 2),
      "#3f7a3c",
      s * (b.w / 4 + 0.8),
      0.38,
      b.d / 2 - 0.3,
      0,
      1,
      "#7db556",
    );
}
