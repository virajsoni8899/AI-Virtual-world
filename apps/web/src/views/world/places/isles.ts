/** The Drift: islands that float above the open sea. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Builder, type Halos, type Kind, T, blob, box, cyl, dome, fall, hide, lathe, put, ring, taper } from "../build";
import { PLACES } from "../globe";
import { doorAt, inside, windowAt } from "../homes";
import { MAT } from "../look";
import { Rng, V, noise } from "../maths";
import type { Motes } from "../motes";

/** Turning sails, with the way they face when still. */
export type Mill = [THREE.Object3D, THREE.Quaternion];

export function buildIsles(scene: THREE.Object3D, halos: Halos, motes: Motes): Mill[] {
  const rng = new Rng(958392107);
  const fine = new Rng(80); // details, so that they never change where things stand
  const I = new Builder(PLACES.isles, rng, halos),
    IS = [
      [0, 0, 62, 24],
      [46, 10, 50, 14],
      [-42, -14, 74, 16],
      [-20, 44, 44, 13],
      [28, -44, 82, 15],
      [70, -30, 66, 9],
      [-74, 24, 56, 10],
      [8, 76, 60, 8],
    ],
    mid: THREE.Vector3[] = [];
  const mills: Mill[] = [];
  for (const [x, z, y, r] of IS) {
    const m = I.frame(x, z, y, 0, 1, true),
      a = I.on(m),
      g = new THREE.IcosahedronGeometry(1, 5),
      p = g.attributes.position;
    mid.push(V(0, 0, 0).setFromMatrixPosition(m));
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i),
        Z = p.getZ(i);
      let Y = p.getY(i);
      const n = 1 + 0.16 * noise(X * 2.4 + x, Y * 2, Z * 2.4 + z);
      Y = Y > 0 ? Y * 0.08 : -Math.pow(-Y, 0.75) * (0.95 + 0.55 * noise(X * 3 + x, 4, Z * 3));
      p.setXYZ(i, X * n * r, Y * r, Z * n * r);
    }
    g.computeVertexNormals();
    a("solid", g, "#8f6a78", 0, 0, 0, 0, 1, "#b79a86");
    a("leaf", cyl(r * 0.93, r * 0.97, 1.3, 40), "#6fba58", 0, r * 0.02, 0, 0, 1, "#b9de74");
    const top = r * 0.05 + 0.9;
    if (r === 24) {
      a(
        "solid",
        lathe(
          [
            [7, 0],
            [5.4, 9],
            [4.2, 22],
            [3.8, 32],
            [6, 33.5],
            [6, 34.6],
            [0.1, 34.8],
          ],
          26,
        ),
        "#fbf6ec",
        0,
        top,
        0,
        0,
        1,
        "#ffffff",
      );
      for (let i = 0; i < 3; i++)
        a("solid", ring(5.6 - i * 0.7, 0.5).rotateX(Math.PI / 2), "#e2604f", 0, top + 7 + i * 9, 0);
      a("glow", cyl(3, 3, 4.4, 16), "#ffe39a", 0, top + 34.6, 0);
      a("solid", dome(4.6), "#e2604f", 0, top + 39, 0, 0, 1, "#ff9f7f");
      halos.add(V().setFromMatrixPosition(m.clone().multiply(T(0, top + 37, 0))), "#ffe39a", 40);
    }
    for (let i = 0; i < r / 3.4; i++) {
      const q = i * 2.4 + x,
        d = r * (r === 24 ? rng.range(0.5, 0.78) : rng.range(0.3, 0.7)),
        k = rng.range(0.7, 1),
        b = (
          kind: Kind,
          g2: THREE.BufferGeometry,
          c: string,
          X = 0,
          Y = 0,
          Z = 0,
          ry = 0,
          s: number | [number, number, number] = 1,
          tp?: string,
        ) =>
          a(kind, g2, c, T(Math.cos(q) * d, top, Math.sin(q) * d, -q, k).multiply(T(X, Y, Z, ry, s)), 0, 0, 0, 1, tp);
      if (i % 2) {
        b("solid", box(5, 4, 5), "#fbf6ec");
        b("solid", dome(3.6), rng.pick(["#3f8fc0", "#4fb3b0", "#f0a94a"]), 0, 4, 0, 0, 1, "#bfeaf0");
        const home = inside(a, T(Math.cos(q) * d, top, Math.sin(q) * d, -q, k));
        doorAt(home, 2.45, "#2f7f8a", "#f4efe6", { steps: 1, hood: false });
        windowAt(home, fine, 1.7, 1.3, 2.42, 0.9, 1.3);
        windowAt(home, fine, -1.7, 1.3, 2.42, 0.9, 1.3);
      } else {
        b("solid", cyl(0.3, 0.5, 4, 6), "#7a5a4a");
        b("leaf", blob(2.8), rng.pick(["#f29ab0", "#5fae62", "#f2c25a"]), 0, 5.4, 0, 0, [1, 0.8, 1], "#fff0c0");
      }
    }
    if (r > 11 && r !== 24) {
      const o = T(-r * 0.2, top, r * 0.1);
      a(
        "solid",
        lathe(
          [
            [2.6, 0],
            [1.5, 15],
            [0.1, 16],
          ],
          12,
        ),
        "#f4ead8",
        o,
      );
      const w = new THREE.Group(),
        l: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++)
        put(
          l,
          taper(
            [
              [0, 0, 0],
              [0.8, 5, 0.3],
              [0.2, 11, 0.6],
            ],
            1,
            (t) => 0.25 + Math.sin(t * Math.PI) * 1.3,
            10,
            6,
          ).scale(1, 1, 0.25),
          rng.pick(["#f7e3c0", "#ef7f63"]),
          T(0, 0, 0, 0, 1, 0, i * 1.2566),
        );
      w.add(new THREE.Mesh(mergeGeometries(l), MAT.solid));
      w.applyMatrix4(
        m
          .clone()
          .multiply(o)
          .multiply(T(0, 15, 2.2)),
      );
      hide(scene, w, I.p.up, 0.2);
      mills.push([w, w.quaternion.clone()]);
    }
    if (r > 9) {
      const q = 0.6 + x;
      fall(
        scene,
        motes,
        m.clone().multiply(T(Math.sin(q) * r * 0.95, 0, Math.cos(q) * r * 0.95, q)),
        r * 0.05,
        -y,
        1.4 + r * 0.06,
      );
    }
  }
  for (const [i, j] of [
    [0, 1],
    [0, 2],
    [0, 3],
    [2, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ]) {
    const A = mid[i],
      B = mid[j],
      d = B.clone().sub(A),
      l = d.length();
    d.normalize();
    const p0 = A.clone().addScaledVector(d, IS[i][3] * 0.9),
      p1 = B.clone().addScaledVector(d, -IS[j][3] * 0.9),
      up = I.p.up,
      c = p0
        .clone()
        .lerp(p1, 0.5)
        .addScaledVector(up, -l * 0.07),
      side = V(0, 0, 0).crossVectors(d, up).normalize();
    p0.addScaledVector(up, 1.8);
    p1.addScaledVector(up, 1.8);
    const cv = new THREE.QuadraticBezierCurve3(p0, c, p1),
      n = Math.floor(l / 2);
    for (let k = 0; k <= n; k++) {
      const p = cv.getPoint(k / n),
        t = cv.getTangent(k / n),
        nn = V(0, 0, 0).crossVectors(side, t);
      put(
        I.parts.solid,
        box(1.3, 0.3, 3),
        "#c08a5a",
        new THREE.Matrix4().makeBasis(t, nn, V(0, 0, 0).crossVectors(t, nn)).setPosition(p),
      );
    }
    for (const s of [-1.6, 1.6])
      put(
        I.parts.solid,
        taper(
          [p0, cv.getPoint(0.5), p1].map((p) => p.clone().addScaledVector(side, s).addScaledVector(up, 1.5)),
          0.14,
          0.14,
          14,
          5,
        ),
        "#f4ead8",
      );
  }
  motes.add("dust", I.frame(0, 0, 66, 0, 1, true), [60, 18, 50], 200, 0.12, 4);
  hide(scene, I.group(), I.p.up, 0.2);
  return mills;
}
