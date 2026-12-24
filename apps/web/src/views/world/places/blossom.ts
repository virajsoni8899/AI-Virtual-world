/** Blossom Vale: a river village under a waterfall. */
import * as THREE from "three";
import { Builder, type Halos, type Kind, T, box, cyl, fall, hide, ring, taper } from "../build";
import { chimney, doorAt, inside, pitchedRoof, windowAt } from "../homes";
import { PLACES, riverX } from "../globe";
import { Rng } from "../maths";
import type { Motes } from "../motes";

export function buildBlossom(scene: THREE.Object3D, halos: Halos, motes: Motes): void {
  const rng = new Rng(825175285);
  const fine = new Rng(77); // details, so that they never change where things stand
  const B = new Builder(PLACES.blossom, rng, halos);
  const house = (x: number, z: number, ry: number, k = 1) => {
    const a = B.on(B.frame(x, z, -0.6, ry, k)),
      w = rng.range(7, 9),
      d = rng.range(9, 12),
      thatch = rng.pick(["#b08a55", "#a07a4a", "#8f7350"]);
    const wall: [Kind, string] = ["plaster", fine.pick(["#f3e8d2", "#efe0c4", "#f6efe2"])];
    const beam = "#5c3d2c";
    const top = 4.4;
    a("brickwork", box(w + 0.7, 1.2, d + 0.7), "#a59a94");
    a(wall[0], box(w, top - 1, d), wall[1], 0, 1, 0, 0, 1, wall[1]);
    for (const face of [0, 1, 2, 3]) {
      const end = face % 2 === 1;
      const [long, deep] = end ? [d, w] : [w, d];
      const W = inside(a, T(0, 1, 0, (face * Math.PI) / 2));
      // posts and rails of the timber frame
      const n = Math.round(long / 2.3);
      for (let k = 0; k <= n; k++) W("wood", box(0.24, top - 1, 0.16), beam, (k / n - 0.5) * (long - 0.2), 0, deep / 2);
      for (const y of [0, 2.95, top - 1.22]) W("wood", box(long, 0.22, 0.18), beam, 0, y, deep / 2);
      for (let k = 0; k < n; k++) {
        const wx = ((k + 0.5) / n - 0.5) * (long - 0.2);
        if (face === 0 && Math.abs(wx) < 1.4) continue;
        if (fine.next() < 0.75)
          windowAt(W, fine, wx, 0.95, deep / 2 - 0.02, 1.15, 1.4, { trim: beam, across: 3, up: 3 });
      }
      if (!end) {
        windowAt(W, fine, 0, 4.3, deep / 2 - 0.02, 1.3, 1.2, { trim: beam, across: 3, up: 2 });
        W("wood", box(w * 0.62, 0.2, 0.18), beam, 0, 5.75, deep / 2);
        W("wood", box(0.2, 5, 0.14), beam, 0, 3.4, deep / 2 - 0.05);
      }
    }
    doorAt(inside(a, T(0, 0.86, 0)), d / 2 + 0.02, "#7a4a32", beam, { steps: 1, hood: false });
    a("stone", box(2.6, 0.5, 1), "#b3a8a0", 0, 0.36, d / 2 + 0.8);
    pitchedRoof(inside(a, T(0, top, 0, Math.PI / 2)), d, w, rng.range(5.4, 6.6), thatch, wall, {
      eaves: 1.35,
      finish: "thatch",
      thick: 0.5,
      boards: "#8a6a45",
    });
    if (rng.next() < 0.5) chimney(a, w * 0.24, 6.6, -d * 0.2, 4.6, "#8a7a74");
    B.contact(B.frame(x, z, 0.05, ry, k), w + 0.7, d + 0.7, 0.4, 1.8);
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
    fall(scene, motes, B.frame(x, -63.5, 0, 0, 1, true), top, x === riverX(-66) ? 0 : 8, w);
  for (let i = 0; i < 9; i++) motes.add("petal", B.frame(riverX(i * 15 - 55), i * 15 - 55, 1), [30, 2, 9], 70, 0.2, 13);
  motes.add("firefly", B.frame(0, 10, 2), [45, 1.6, 60], 260, 0.34, 2.2);
  motes.add("dust", B.frame(0, 0, 9), [50, 8, 60], 220, 0.1, 3);
  hide(scene, B.group(), B.p.up, 0.2);
}
