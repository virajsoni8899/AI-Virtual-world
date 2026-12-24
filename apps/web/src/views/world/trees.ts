/** Wild trees and the trees of each place, grouped so the far side of the planet costs nothing. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { T, cyl, hide, put, taper } from "./build";
import { PLACES, R, type Spot, canalX, dirAt, heat, height, inside, riverX, shoreZ } from "./globe";
import { toon } from "./look";
import { Rng, TAU, V, fbm } from "./maths";

type Tree = "round" | "pink" | "pine" | "palm" | "jungle";
type Add = (g: THREE.BufferGeometry, color: string, m?: THREE.Matrix4, top?: string) => void;

/** `harbourTown` says which ground of the harbour is built on or kept free for new streets. */
export function plantTrees(scene: THREE.Object3D, harbourTown: (x: number, z: number) => boolean): void {
  const rng = new Rng(1467883923);
  const GEO = (f: (a: Add) => void) => {
      const l: THREE.BufferGeometry[] = [];
      f((g, c, m, t) => put(l, g, c, m, t));
      return mergeGeometries(l);
    },
    ico = (r: number, d = 1) => new THREE.IcosahedronGeometry(r, d);
  const KIND: Record<Tree, THREE.BufferGeometry> = {
    round: GEO((a) => {
      a(cyl(0.3, 0.5, 3.4, 5), "#6e4a3c");
      a(ico(2.7), "#4f9f55", T(0, 5, 0, 0, [1, 0.85, 1]), "#b9dc70");
      a(ico(1.8), "#4f9f55", T(1.8, 4.2, 0.8), "#a5d066");
    }),
    pink: GEO((a) => {
      a(cyl(0.3, 0.5, 3.4, 5), "#6e4a3c");
      a(ico(2.8), "#ec86a8", T(0, 5, 0, 0, [1.1, 0.8, 1.1]), "#ffe0e6");
      a(ico(1.9), "#f29ab8", T(-1.9, 4.3, 0.6), "#ffd0dc");
    }),
    pine: GEO((a) => {
      a(cyl(0.3, 0.45, 2, 5), "#5e443c");
      for (let i = 0; i < 3; i++)
        a(
          new THREE.ConeGeometry(2.6 - i * 0.65, 3.4, 7),
          "#2f7560",
          T(0, 3 + i * 2, 0),
          i === 2 ? "#e8f6f6" : "#5fa57c",
        );
    }),
    palm: GEO((a) => {
      a(
        taper(
          [
            [0, 0, 0],
            [0.6, 3.4, 0],
            [1.6, 6.8, 0],
          ],
          0.42,
          0.26,
          5,
          5,
        ),
        "#a07850",
      );
      for (let i = 0; i < 7; i++)
        a(
          taper(
            [
              [0, 0, 0],
              [2, 0.8, 0],
              [4, -1, 0],
            ],
            0.5,
            (t) => 0.1 + Math.sin(t * 3) * 0.6,
            5,
            4,
          ).scale(1, 0.3, 1),
          "#4f9f4f",
          T(1.6, 6.8, 0, i * 0.9),
          "#a8d868",
        );
    }),
    jungle: GEO((a) => {
      a(cyl(0.4, 0.9, 8, 5), "#74523f");
      a(ico(4.4), "#2f8a4c", T(0, 9.4, 0, 0, [1.1, 0.55, 1.1]), "#94cf62");
      a(ico(3), "#3d9a50", T(2, 7.2, 1, 0, [1.1, 0.5, 1.1]), "#a9d968");
    }),
  };
  const bins: Record<string, { kind: Tree; d: THREE.Vector3; m: THREE.Matrix4[] }> = {};
  const add = (kind: Tree, d: THREE.Vector3, h: number, k: number) => {
    let b = -1,
      best = -2;
    const face = [d.x, d.y, d.z, -d.x, -d.y, -d.z];
    face.forEach((v, i) => {
      if (v > best) {
        best = v;
        b = i;
      }
    });
    const o = face.map((_, i) => (i === b ? 0 : _ > 0 ? 1 : 0)).join(""),
      key = `${kind}|${b}${o}`;
    (bins[key] ??= { kind, d: V(0, 0, 0), m: [] }).d.add(d);
    const e = V(d.z, 0, -d.x).normalize(),
      q = new THREE.Matrix4()
        .makeBasis(e, d, V(0, 0, 0).crossVectors(e, d))
        .setPosition(d.clone().multiplyScalar(R + h - 0.4));
    bins[key].m.push(q.multiply(T(0, 0, 0, rng.range(0, 6), k)));
  };
  for (let i = 0, n = 0; i < 14000 && n < 3000; i++) {
    const y = rng.range(-1, 1),
      a = rng.range(0, TAU),
      q = Math.sqrt(1 - y * y),
      d = V(q * Math.cos(a), y, q * Math.sin(a)),
      h = height(d);
    if (h < 3 || h > 42 || inside(d, () => 1) || fbm(d, 9, 2) < -0.02) continue;
    const dry = heat(d, PLACES.desert, 13) + fbm(d, 7, 3) * 0.35;
    if (dry > 0.44 && rng.next() < 0.93) continue;
    add(
      dry > 0.44
        ? "palm"
        : Math.abs(y) > 0.66 || h > 27
          ? "pine"
          : heat(d, PLACES.canopy, 16) > 0.35
            ? "jungle"
            : heat(d, PLACES.blossom, 30) > 0.4 && rng.next() < 0.7
              ? "pink"
              : "round",
      d,
      h,
      rng.range(1.3, 2.3),
    );
    n++;
  }
  const near = (p: Spot, n: number, kind: Tree | Tree[], ok: (x: number, z: number) => boolean) => {
    for (let i = 0, k = 0; i < n * 12 && k < n; i++) {
      const a = rng.range(0, TAU),
        r = Math.sqrt(rng.next()) * p.rad * 0.96,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (!ok(x, z)) continue;
      const d = dirAt(p, x, z),
        h = height(d);
      if (h < 2.5) continue;
      add(typeof kind === "string" ? kind : rng.pick(kind), d, h, rng.range(0.75, 1.35));
      k++;
    }
  };
  near(PLACES.blossom, 190, ["pink", "pink", "pink", "round"], (x, z) => {
    const d = Math.abs(x - riverX(z));
    return (d > 9.5 && d < 12.5) || (d > 31 && ((d - 22) / 9) % 1 > 0.55 && rng.next() < 0.5) || z < -74;
  });
  near(PLACES.desert, 60, "palm", (x, z) => {
    const o = Math.hypot(x + 8, z - 14);
    return o > 19.5 && o < 24;
  });
  near(PLACES.snow, 130, "pine", (x, z) => Math.hypot(x, z - 8) > 60);
  near(PLACES.canopy, 170, ["jungle", "jungle", "palm", "round"], (x, z) => Math.hypot(x, z) > 62);
  near(
    PLACES.harbour,
    70,
    ["round", "pink"],
    (x, z) =>
      z < 12 &&
      z > -140 &&
      Math.abs(Math.abs(x - canalX(z)) - 8) < 0.7 &&
      Math.abs(((z + 1000 - 14) % 26) - 0) > 4 &&
      (z + 1000 - 14) % 26 < 22,
  );
  near(
    PLACES.harbour,
    420,
    ["round", "round", "pink"],
    (x, z) => z < shoreZ(x) - 6 && Math.hypot(x, z) > 96 && !harbourTown(x, z),
  );
  const tm = toon({}, { sway: 0.05 });
  for (const { kind, d, m } of Object.values(bins)) {
    const o = new THREE.InstancedMesh(KIND[kind], tm, m.length);
    m.forEach((q, i) => o.setMatrixAt(i, q));
    o.castShadow = true;
    o.computeBoundingSphere();
    hide(scene, o, d, 0.65);
  }
}
