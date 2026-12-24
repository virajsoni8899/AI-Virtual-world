/** Saffron Sands: a desert market around an oasis. */
import type * as THREE from "three";
import { Builder, type Halos, T, ball, box, cyl, dome, hide, lathe, ring, sail } from "../build";
import { PLACES } from "../globe";
import { doorAt, inside, windowAt } from "../homes";
import { Rng, TAU, V } from "../maths";
import type { Motes } from "../motes";

export function buildDesert(scene: THREE.Object3D, halos: Halos, motes: Motes): void {
  const rng = new Rng(1080641236);
  const fine = new Rng(78); // details, so that they never change where things stand
  const D = new Builder(PLACES.desert, rng, halos),
    CLAY = ["#e8b27a", "#dc9c66", "#f0c591", "#d58a5e", "#f5dcb4"],
    SAIL = ["#e4574a", "#f2a93b", "#2f9e9a", "#8a4f9e", "#f4ead2"],
    used: [number, number][] = [];
  for (let n = 0; n < 500 && used.length < 52; n++) {
    const a0 = rng.range(0, TAU),
      q = rng.range(33, 72),
      x = -8 + Math.cos(a0) * q,
      z = 14 + Math.sin(a0) * q;
    if (Math.hypot(x, z) > 82 || used.some(([a, b]) => Math.hypot(a - x, b - z) < 10.5) || (x > 24 && z < -14))
      continue;
    used.push([x, z]);
    const turn = Math.atan2(-8 - x, 14 - z) + rng.range(-0.2, 0.2);
    const a = D.on(D.frame(x, z, -1, turn)),
      c = rng.pick(CLAY),
      w = rng.range(6, 9),
      d = rng.range(6, 9),
      h = rng.range(5, 12);
    a("plaster", box(w, h, d), c, 0, 0, 0, 0, 1, c);
    a("solid", box(w + 0.6, 0.8, d + 0.6), "#f8e6c6", 0, h, 0);
    const t = rng.next();
    if (t < 0.35) {
      a(
        "solid",
        dome(w * 0.42),
        rng.pick(["#2f9e9a", "#f4ead2", "#3f77a8"]),
        0,
        h + 0.7,
        0,
        0,
        [1, 1.15, 1],
        "#c8efe0",
      );
      a("solid", cyl(0.08, 0.2, 2, 5), "#f3c060", 0, h + w * 0.48, 0);
    } else if (t < 0.65) {
      a("solid", box(w * 0.36, 6, d * 0.36), c, w * 0.2, h, 0);
      for (let i = -1; i <= 1; i++) a("solid", box(0.35, 3.2, d * 0.38), "#7a4a3a", w * 0.2 + i * 0.8, h + 2.2, 0);
    } else a("solid", box(w * 0.6, h * 0.4, d * 0.6), rng.pick(CLAY), -w * 0.15, h + 0.6, 0);
    const door = fine.pick(["#2f7f8a", "#7a4632", "#3f5f94", "#8a5a34"]);
    doorAt(inside(a, T(0, 0.9, 0)), d / 2, door, "#f3e2c2", { steps: 1, hood: false });
    for (let face = 0; face < 4; face++) {
      const [long, deep] = face % 2 ? [d, w] : [w, d];
      const W = inside(a, T(0, 0, 0, (face * Math.PI) / 2));
      for (let y = 2; y < h - 1.6; y += 3.1)
        for (const s of [-1, 1])
          if (fine.next() < 0.7)
            windowAt(W, fine, s * long * 0.3, y, deep / 2, 0.8, 1.25, {
              trim: "#f3e2c2",
              shutters: fine.next() < 0.4 ? door : undefined,
            });
      // roof beams that stick out of the wall
      for (let k = -2; k <= 2; k++)
        W("wood", cyl(0.11, 0.11, 0.7, 6).rotateX(Math.PI / 2), "#7a4a3a", k * long * 0.2, h - 0.7, deep / 2);
    }
    D.contact(D.frame(x, z, 0.05, turn), w, d, 0.4, 1.8);
  }
  for (let i = 0; i < 20; i++) {
    const a0 = (i / 20) * TAU,
      a = D.on(D.frame(-8 + Math.cos(a0) * 29.6, 14 + Math.sin(a0) * 29.6, 0, -a0 + Math.PI / 2)),
      c = rng.pick(SAIL);
    a("cloth", sail(V(-3.4, 5, -2.6), V(3.4, 4.2, -2.6), V(-3.4, 3.6, 2.6), V(3.4, 4.6, 2.6), 0.9), c, 0, 0, 0);
    for (const [x, z, h] of [
      [-3.4, -2.6, 5],
      [3.4, -2.6, 4.2],
      [-3.4, 2.6, 3.6],
      [3.4, 2.6, 4.6],
    ])
      a("solid", cyl(0.12, 0.14, h, 5), "#7a4a3a", x, 0, z);
    a("solid", box(4.6, 1.1, 1.6), "#a8623f");
    for (let b = 0; b < 6; b++)
      a(
        "solid",
        ball(0.42, 7),
        rng.pick(["#ef5a3c", "#ffc13d", "#79b84a", "#8a4f9e", "#f7e9c8"]),
        -1.9 + b * 0.75,
        1.4,
        rng.range(-0.4, 0.4),
      );
    a("glow", ball(0.35, 6), "#ffb45a", 0, 3.5, 0);
  }
  {
    const a = D.on(D.frame(54, -46, 6));
    for (const [r, w, rx, rz, c] of [
      [34, 2.2, 0.25, 0.35, "#c98a3f"],
      [27, 1.7, 1.15, -0.4, "#e0aa55"],
      [20, 1.4, 0.7, 1.0, "#b87a4a"],
    ] as [number, number, number, number, string][]) {
      a("solid", ring(r, w, 72), c, T(0, 6, 0, 0.5, 1, rx, rz), 0, 0, 0, 1, "#ffe0a0");
      for (let i = 0; i < 12; i++)
        a(
          "solid",
          box(1.2, w * 3.2, w * 1.5),
          "#8a5a3a",
          T(0, 6, 0, 0.5, 1, rx, rz).multiply(
            T(Math.cos(i * 0.5236) * r, Math.sin(i * 0.5236) * r, 0, 0, 1, 0, i * 0.5236).multiply(T(0, -w * 1.6, 0)),
          ),
        );
    }
    a("solid", ball(8, 28), "#3f9fa0", 0, 8, 0, 0, 1, "#aef0e0");
    a("glow", ring(8.3, 0.3), "#9ffff0", T(0, 8, 0, 0, 1, 1.3, 0.3));
  }
  for (const [x, z, h, r] of [
    [-84, -30, 44, 13],
    [-70, -58, 60, 15],
    [-40, -80, 36, 11],
    [88, 30, 40, 13],
    [70, 66, 28, 10],
  ])
    D.on(D.frame(x, z, -3))(
      "solid",
      lathe(
        [
          [r * 1.35, 0],
          [r * 1.05, h * 0.2],
          [r * 0.86, h * 0.45],
          [r * 0.95, h * 0.6],
          [r * 0.8, h * 0.8],
          [r * 0.9, h * 0.97],
          [r * 0.7, h],
          [0.01, h * 1.01],
        ],
        11,
      ),
      "#c9693f",
      0,
      0,
      0,
      rng.range(0, 3),
      1,
      "#f3a765",
    );
  motes.add("dust", D.frame(-8, 14, 8), [70, 9, 70], 420, 0.11, 6);
  hide(scene, D.group(), D.p.up, 0.2);
}
