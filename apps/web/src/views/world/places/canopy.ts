/** Canopy Town: homes wound around one giant tree. */
import * as THREE from "three";
import { Builder, type Halos, type Make, T, ball, blob, box, cyl, dome, hide, ring, taper } from "../build";
import { PLACES } from "../globe";
import { doorAt, inside, windowAt } from "../homes";
import { Rng, TAU } from "../maths";
import type { Motes } from "../motes";

/** A mass of leaves: where its middle is, and how big. */
export type Bough = [x: number, y: number, z: number, r: number];

export function buildCanopy(scene: THREE.Object3D, halos: Halos, motes: Motes): Bough[] {
  const boughs: Bough[] = [];
  const rng = new Rng(153663385);
  const fine = new Rng(79); // details, so that they never change where things stand
  const K = new Builder(PLACES.canopy, rng, halos),
    a = K.on(K.frame(0, 0, -4)),
    trunk = (y: number) => 11 * Math.pow(1 - y / 150, 1.3) + 3 + 9 * Math.exp(-y / 9),
    lean = (y: number) => 5 * Math.sin(y * 0.035);
  a(
    "solid",
    taper(
      Array.from({ length: 12 }, (_, i): [number, number, number] => [lean(i * 9), i * 9, 0]),
      1,
      (t) => trunk(t * 99),
      60,
      18,
    ),
    "#8a6248",
    0,
    0,
    0,
    0,
    1,
    "#b98e68",
  );
  for (let i = 0; i < 9; i++) {
    const q = (i / 9) * TAU;
    a(
      "solid",
      taper(
        [
          [Math.cos(q) * 8, 13, Math.sin(q) * 8],
          [Math.cos(q + 0.15) * 18, 5, Math.sin(q + 0.15) * 18],
          [Math.cos(q + 0.3) * 31, -1, Math.sin(q + 0.3) * 31],
          [Math.cos(q + 0.3) * 38, -6, Math.sin(q + 0.3) * 38],
        ],
        4.4,
        1,
        20,
        8,
      ),
      "#8a6248",
    );
  }
  for (let i = 0; i < 13; i++) {
    const q = i * 2.4,
      y = 66 + i * 3,
      l = rng.range(24, 42) * (1 - i * 0.03),
      X = Math.cos(q),
      Z = Math.sin(q),
      e: [number, number, number] = [lean(y) + X * l, y + 16, Z * l];
    a("solid", taper([[lean(y), y, 0], [lean(y) + X * l * 0.5, y + 6, Z * l * 0.5], e], 3.2, 0.9, 12, 7), "#8a6248");
    for (let j = 0; j < 4; j++) {
      const r = rng.range(9, 15);
      const color = rng.pick(["#3d9150", "#4ea654", "#6bb956", "#2f8250"]);
      const [x, up, z] = [e[0] + rng.range(-9, 9), e[1] + rng.range(-2, 7), e[2] + rng.range(-9, 9)];
      boughs.push([x, up - 4, z, r]);
      a(
        "leaf",
        blob(r),
        color,
        x,
        up,
        z,
        rng.range(0, 6),
        [1.25, 0.62, 1.25],
        rng.pick(["#b6dd72", "#9ad46c", "#d8e67e"]),
      );
    }
  }
  a("leaf", blob(23), "#4ea654", lean(110), 116, 0, 0, [1.3, 0.6, 1.3], "#d8e67e");
  const steps2: [number, number, number][] = [];
  for (let i = 0; i <= 150; i++) {
    const t = i / 150,
      y = 9 + t * 64,
      q = t * TAU * 2.6;
    steps2.push([lean(y) + Math.cos(q) * (trunk(y) + 2.6), y, Math.sin(q) * (trunk(y) + 2.6)]);
    if (i % 3 === 0) a("solid", box(5, 0.5, 2.6), "#d3a468", steps2[i][0], y, steps2[i][2], -q);
    if (i % 9 === 4)
      a("glow", ball(0.5, 7), "#ffcf6b", lean(y) + Math.cos(q) * (trunk(y) + 5), y + 3, Math.sin(q) * (trunk(y) + 5));
  }
  const hut = (b: Make, k = 1) => {
    b("wood", cyl(5.6 * k, 4 * k, 1, 14), "#a97a4c", 0, -1, 0);
    for (let i = 0; i < 12; i++) {
      const q = (i / 12) * TAU;
      b("wood", cyl(0.07, 0.09, 1.1, 5), "#7a5236", Math.sin(q) * 5.3 * k, 0, Math.cos(q) * 5.3 * k);
      b("wood", box(0.26, 4.2 * k, 0.2), "#6a4630", Math.sin(q) * 3.5 * k, 0, Math.cos(q) * 3.5 * k, q);
    }
    b("wood", ring(5.3 * k, 0.07, 28).rotateX(Math.PI / 2), "#7a5236", 0, 1.1, 0);
    b("plaster", cyl(3.6 * k, 3.3 * k, 4.2 * k, 12), rng.pick(["#f3dfb4", "#e8c994", "#f6e8cc"]));
    b(
      "thatch",
      new THREE.ConeGeometry(5.6 * k, 4.8 * k, 14, 1),
      rng.pick(["#e0803f", "#4f9f5a", "#c9563f", "#e3b04a"]),
      0,
      6.5 * k,
      0,
      0,
      1,
      "#f7dc8c",
    );
    for (let i = 0; i < 3; i++)
      if (i) windowAt(inside(b, T(0, 0, 0, i * 2.1)), fine, 0, 1.3 * k, 3.36 * k, 1.1, 1.4, { trim: "#6a4630" });
      else doorAt(b, 3.36 * k, "#8a5a38", "#6a4630", { steps: 0, hood: false });
  };
  for (let i = 0; i < 13; i++) {
    const t = (i + 0.7) / 13.5,
      y = 12 + t * 62,
      q = t * 1.0 * TAU * 2.6 + 0.35,
      r = trunk(y) + 8;
    const o = T(lean(y) + Math.cos(q) * r, y, Math.sin(q) * r);
    hut(
      (k, g, c, x, yy = 0, z = 0, ry = 0, s = 1, top) =>
        a(k, g, c, o.clone().multiply(x instanceof THREE.Matrix4 ? x : T(x ?? 0, yy, z, ry, s)), 0, 0, 0, 1, top),
      rng.range(0.85, 1.15),
    );
    a(
      "solid",
      taper(
        [
          [lean(y) + Math.cos(q) * (r - 6), y - 9, Math.sin(q) * (r - 6)],
          [lean(y) + Math.cos(q) * r, y - 1, Math.sin(q) * r],
        ],
        1,
        0.7,
        5,
        6,
      ),
      "#8a6248",
    );
  }
  for (let i = 0; i < 13; i++) {
    const q = (i / 13) * TAU + 0.2,
      r = rng.range(42, 56);
    hut(K.on(K.frame(Math.cos(q) * r, Math.sin(q) * r, 2.4)), rng.range(0.9, 1.2));
  }
  for (const [x, z, r] of [
    [-64, 40, 8],
    [58, 52, 7],
    [70, -30, 9],
  ]) {
    const b = K.on(K.frame(x, z, -1));
    for (let i = 0; i < 5; i++) {
      const q = i * 1.26,
        h = r * rng.range(0.9, 1.9);
      b(
        "solid",
        taper(
          [
            [Math.cos(q) * r * 0.5, 0, Math.sin(q) * r * 0.5],
            [Math.cos(q) * r * 0.55, h, Math.sin(q) * r * 0.55],
          ],
          0.8,
          0.5,
          5,
          7,
        ),
        "#f5e8d8",
      );
      b(
        "solid",
        dome(r * 0.42),
        "#d9596b",
        Math.cos(q) * r * 0.55,
        h - 0.6,
        Math.sin(q) * r * 0.55,
        0,
        [1, 0.8, 1],
        "#ff9f8f",
      );
    }
  }
  motes.add("firefly", K.frame(0, 0, 6), [58, 6, 58], 420, 0.38, 3);
  motes.add("firefly", K.frame(0, 0, 45), [24, 34, 24], 160, 0.38, 3);
  motes.add("dust", K.frame(0, 0, 30), [55, 30, 55], 320, 0.13, 5);
  hide(scene, K.group(), K.p.up, 0.2);
  return boughs;
}
