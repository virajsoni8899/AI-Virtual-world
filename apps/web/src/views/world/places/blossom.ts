/** Blossom Vale: a river village under a waterfall. */
import * as THREE from "three";
import { Builder, type Halos, T, box, cyl, fall, gable, hide, ring, taper } from "../build";
import { PLACES, riverX } from "../globe";
import { Rng } from "../maths";

export function buildBlossom(scene: THREE.Object3D, halos: Halos): void {
  const rng = new Rng(825175285);
  const B = new Builder(PLACES.blossom, rng, halos);
  const house = (x: number, z: number, ry: number, k = 1) => {
    const a = B.on(B.frame(x, z, -0.6, ry, k)),
      w = rng.range(7, 9),
      d = rng.range(9, 12),
      thatch = rng.pick(["#c99a5b", "#b98650", "#a97a55"]);
    a("solid", box(w + 1, 1.2, d + 1), "#a59a94");
    a("solid", box(w, 3.4, d), "#fbf0dc", 0, 1, 0);
    for (const X of [-1, 1])
      for (const Z of [-1, 0, 1]) a("solid", box(0.35, 3.4, 0.35), "#6b4637", (X * w) / 2, 1, (Z * d) / 2);
    a("solid", gable(w + 3.4, rng.range(7, 8.6), d + 2.6), thatch, 0, 4.2, 0, 0, 1, "#e6c387");
    a("solid", box(0.8, 0.6, d + 3.2), "#7a5138", 0, 11.6, 0);
    a("solid", gable(w * 0.62, 4, d + 2.7), "#fbf0dc", 0, 4.6, 0);
    for (const s of [-1, 1]) {
      a("glow", box(1.3, 1.5, 0.1), "#ffd48a", s * 1.6, 2, d / 2 + 0.05);
      a("glow", box(1.1, 1.2, 0.1), "#ffd48a", s * 0.8, 5.4, d / 2 + 1.42);
    }
    if (rng.next() < 0.5)
      a(
        "solid",
        taper(
          [
            [0, 8, 0],
            [0.3, 12.6, 0],
          ],
          0.5,
          0.35,
          4,
          6,
        ),
        "#8a7a74",
        2,
        0,
        -2,
      );
  };
  for (let z = -52; z < 74; z += 14.5)
    for (const s of [-1, 1])
      if (rng.next() < 0.92)
        house(
          riverX(z) + s * rng.range(21, 24),
          z + rng.range(-2, 2),
          s * -1.57 + rng.range(-0.25, 0.25),
          rng.range(0.85, 1.05),
        );
  for (const [x, z] of [
    [44, -30],
    [55, 8],
    [47, 40],
    [-48, -18],
    [-58, 20],
    [-45, 52],
    [66, -14],
  ])
    house(x, z, rng.range(0, 6), 0.95);
  for (const z of [-38, 6, 48]) {
    const a = B.on(B.frame(riverX(z), z, 0, 0, 1, true));
    a(
      "solid",
      taper(
        [
          [-11, 3.6, 0],
          [-6, 6.4, 0],
          [0, 7.6, 0],
          [6, 6.4, 0],
          [11, 3.6, 0],
        ],
        0.8,
        0.8,
        18,
        4,
      ).scale(1, 1, 3),
      "#d9533f",
    );
    for (const s of [-1, 1])
      a(
        "solid",
        taper(
          [
            [-11, 5.6, s * 2.2],
            [-6, 8.4, s * 2.2],
            [0, 9.6, s * 2.2],
            [6, 8.4, s * 2.2],
            [11, 5.6, s * 2.2],
          ],
          0.22,
          0.22,
          18,
          5,
        ),
        "#e8674f",
      );
  }
  {
    const a = B.on(B.frame(29, -52, 0, -0.5));
    let w = 13;
    for (let i = 0; i < 5; i++) {
      a("solid", box(w * 0.7, 5, w * 0.7), "#fbf0dc", 0, i * 6.4, 0);
      a(
        "solid",
        new THREE.ConeGeometry(w * 0.86, 2.8, 4, 1).rotateY(Math.PI / 4),
        "#46708f",
        0,
        i * 6.4 + 6,
        0,
        0,
        1,
        "#8fb7c4",
      );
      a("glow", box(w * 0.3, 2, 0.1), "#ffd48a", 0, i * 6.4 + 1.4, w * 0.35 + 0.05);
      w *= 0.86;
    }
    a("solid", cyl(0.15, 0.4, 7, 6), "#f3c060", 0, 33.6, 0);
  }
  {
    const a = B.on(B.frame(riverX(22) + 9, 22, 0, 0, 1, true));
    a("solid", ring(5.4, 0.45, 30), "#7a5138", T(0, 4, 0, Math.PI / 2));
    for (let i = 0; i < 8; i++)
      a(
        "solid",
        box(0.4, 10.6, 2.2).translate(0, -5.3, 0),
        "#a06a48",
        T(0, 4, 0, Math.PI / 2, 1, 0, (i * Math.PI) / 8),
      );
  }
  for (const [x, w, top] of [
    [riverX(-66), 6, 41],
    [-34, 2.4, 52],
    [38, 2, 50],
  ])
    fall(scene, B.frame(x, -63.5, 0, 0, 1, true), top, x === riverX(-66) ? 0 : 8, w);
  hide(scene, B.group(), B.p.up, 0.2);
}
