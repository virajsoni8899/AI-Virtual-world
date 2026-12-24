/** Wild trees and the trees of each place, grouped so the far side of the planet costs nothing. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { T, cyl, hide, put, taper } from "./build";
import { PLACES, R, type Spot, canalX, dirAt, heat, height, inside, riverX, shoreZ } from "./globe";
import { FINISH, surface } from "./look";
import { Rng, TAU, V, fbm, noise } from "./maths";

type Tree = "round" | "pink" | "pine" | "palm" | "jungle";
type Add = (g: THREE.BufferGeometry, color: string, m?: THREE.Matrix4, top?: string) => void;

/** A clump of leaves: a ball pushed in and out, so that no two crowns share an outline. */
export function leafy(r: number, seed: number, detail = 2): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = r * (1 + 0.3 * noise(x * 2.3 + seed, y * 2.3, z * 2.3) + 0.12 * noise(x * 5, y * 5 + seed, z * 5));
    p.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
}

/** `harbourTown` says which ground of the harbour is built on or kept free for new streets. */
export function plantTrees(scene: THREE.Object3D, harbourTown: (x: number, z: number) => boolean): void {
  const rng = new Rng(1467883923);
  const GEO = (f: (a: Add) => void) => {
      const l: THREE.BufferGeometry[] = [];
      f((g, c, m, t) => {
        const crown = g instanceof THREE.IcosahedronGeometry || g instanceof THREE.ConeGeometry;
        put(l, g, c, m, t, undefined, 0, crown ? FINISH.leaf : FINISH.wood);
      });
      return mergeGeometries(l);
    },
    crown = (r: number, seed: number, detail = 2) => leafy(r, seed, detail);
  /** Trees in a place are seen from close by; wild ones only from afar. */
  const KIND = (fine: boolean): Record<Tree, THREE.BufferGeometry> => {
    const n = fine ? 2 : 1;
    const bark = (a: Add, h: number, r: number, color: string) => {
      a(cyl(r * 0.55, r, h, fine ? 7 : 5), color);
      if (!fine) return;
      for (const [q, y, l] of [
        [0.4, 0.62, 2.1],
        [2.6, 0.72, 1.9],
        [4.5, 0.66, 1.7],
      ])
        a(
          taper(
            [
              [0, h * y, 0],
              [Math.cos(q) * l * 0.6, h * y + l * 0.5, Math.sin(q) * l * 0.6],
              [Math.cos(q) * l, h * y + l * 1.1, Math.sin(q) * l],
            ],
            r * 0.4,
            r * 0.16,
            4,
            4,
          ),
          color,
        );
    };
    const round = (a: Add, low: string, high: string[], flat: number) => {
      bark(a, 3.6, 0.46, "#6b4a3a");
      const parts = fine
        ? [
            [0, 5.6, 0, 2.2],
            [1.9, 4.5, 0.7, 1.6],
            [-1.6, 4.4, 1.1, 1.7],
            [-0.3, 4.3, -1.9, 1.6],
          ]
        : [
            [0, 5, 0, 2.7],
            [1.8, 4.2, 0.8, 1.8],
          ];
      parts.forEach(([x, y, z, r], i) =>
        a(crown(r, i * 7 + 1, i ? 1 : n), low, T(x, y, z, 0, [1.1, flat, 1.1]), high[i % high.length]),
      );
    };
    return {
      round: GEO((a) => round(a, "#3f8443", ["#a9cf62", "#8fbf52"], 0.86)),
      pink: GEO((a) => round(a, "#dd7898", ["#ffd9e2", "#ffc4d4"], 0.8)),
      pine: GEO((a) => {
        a(cyl(0.24, 0.42, 2.2, fine ? 7 : 5), "#5e443c");
        const layers = fine ? 5 : 3;
        for (let i = 0; i < layers; i++) {
          const t = i / (layers - 1);
          const g = new THREE.ConeGeometry(2.7 - t * 1.9, fine ? 2.5 : 3.4, fine ? 11 : 7, 1);
          const p = g.attributes.position;
          for (let q = 0; q < p.count; q++) if (p.getY(q) < 0) p.setY(q, p.getY(q) + (q % 2 ? 0.34 : -0.12)); // drooping tips
          a(g, "#24604c", T(0, 2.7 + t * 4.3, 0, i * 1.3), i >= layers - 1 ? "#e4f2f2" : "#5c9f76");
        }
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
            fine ? 9 : 5,
            fine ? 7 : 5,
          ),
          "#94714c",
        );
        for (let i = 0; i < (fine ? 11 : 7); i++)
          a(
            taper(
              [
                [0, 0, 0],
                [2, 0.9 - (i % 3) * 0.3, 0],
                [4.1, -1 - (i % 2) * 0.6, 0],
              ],
              0.5,
              (t) => 0.06 + Math.sin(t * 3) * 0.55,
              fine ? 7 : 5,
              4,
            ).scale(1, 0.3, 1),
            "#458f45",
            T(1.6, 6.8, 0, i * (fine ? 0.5712 : 0.9)),
            "#a3d062",
          );
      }),
      jungle: GEO((a) => {
        bark(a, 8.4, 0.85, "#6d4e3c");
        a(crown(4.4, 3, n), "#25743f", T(0, 9.4, 0, 0, [1.1, 0.55, 1.1]), "#8cc65a");
        a(crown(3, 9, 1), "#318845", T(2, 7.2, 1, 0, [1.1, 0.5, 1.1]), "#a2d25e");
        if (fine) a(crown(2.6, 5, 1), "#2c7d42", T(-2.4, 7.8, -1.4, 0, [1.1, 0.55, 1.1]), "#93c95c");
      }),
    };
  };
  const shapes = [KIND(false), KIND(true)];
  const bins: Record<string, { kind: Tree; fine: boolean; d: THREE.Vector3; m: THREE.Matrix4[] }> = {};
  const add = (kind: Tree, d: THREE.Vector3, h: number, k: number, fine = false) => {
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
      key = `${kind}|${fine}|${b}${o}`;
    (bins[key] ??= { kind, fine, d: V(0, 0, 0), m: [] }).d.add(d);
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
  const near = (p: Spot, n: number, kind: Tree | Tree[], ok: (x: number, z: number) => boolean, fine = true) => {
    for (let i = 0, k = 0; i < n * 12 && k < n; i++) {
      const a = rng.range(0, TAU),
        r = Math.sqrt(rng.next()) * p.rad * 0.96,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (!ok(x, z)) continue;
      const d = dirAt(p, x, z),
        h = height(d);
      if (h < 2.5) continue;
      add(typeof kind === "string" ? kind : rng.pick(kind), d, h, rng.range(0.75, 1.35), fine);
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
    false, // outside the town, where nobody walks
  );
  const tm = surface({}, { body: "leafy", wind: 0.2 });
  const tone = new THREE.Color();
  for (const { kind, fine, d, m } of Object.values(bins)) {
    const o = new THREE.InstancedMesh(shapes[Number(fine)][kind], tm, m.length);
    m.forEach((q, i) => {
      o.setMatrixAt(i, q);
      const k = rng.range(0.82, 1.12);
      o.setColorAt(i, tone.setRGB(k * rng.range(0.92, 1.1), k, k * rng.range(0.88, 1.06)));
    });
    o.castShadow = true;
    o.computeBoundingSphere();
    hide(scene, o, d, 0.65);
  }
}
