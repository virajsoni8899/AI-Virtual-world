/** The ground and the sea: a coarse globe, plus a fine piece of ground under each place. */
import * as THREE from "three";
import { hide, mesh } from "./build";
import { PLACES, R, SPOTS, biome, canalX, dirAt, height, inside, riverX } from "./globe";
import { MAT } from "./look";
import { C, V, mix, noise, ss } from "./maths";
import { seaMat, stream } from "./water";

const paint = C("#fff");
const FACES: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
  [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)],
  [V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)],
  [V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)],
  [V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)],
  [V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)],
  [V(0, 0, -1), V(0, 1, 0), V(1, 0, 0)],
];
type DirOf = (u: number, v: number) => THREE.Vector3;
type HeightOf = (d: THREE.Vector3, u: number, v: number) => number;
function surface(
  n: number,
  dirOf: DirOf,
  heightOf: HeightOf,
  colourOf?: (d: THREE.Vector3, h: number, k: THREE.Color, u: number, v: number) => void,
): THREE.BufferGeometry {
  const m = n + 1,
    pos = new Float32Array(m * m * 3),
    col = new Float32Array(m * m * 3),
    dep = new Float32Array(m * m),
    idx: number[] = [],
    k = new THREE.Color();
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const q = j * m + i,
        d = dirOf(i / n, j / n),
        h = heightOf(d, i / n, j / n);
      dep[q] = h;
      d.clone()
        .multiplyScalar(R + h)
        .toArray(pos, q * 3);
      colourOf?.(d, h, k, i / n, j / n);
      k.toArray(col, q * 3);
      if (i < n && j < n) idx.push(q, q + 1, q + m, q + 1, q + m + 1, q + m);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("depth", new THREE.BufferAttribute(dep, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Normals from the height itself, so neighbouring pieces meet without a seam. Steep ground also
 * gets the ledges and hollows of broken rock, small enough to keep its outline. */
function smooth(g: THREE.BufferGeometry, heightOf: (d: THREE.Vector3) => number): void {
  const p = g.attributes.position,
    nr = g.attributes.normal,
    a = V(0, 0, 0),
    b = V(0, 0, 0),
    c = V(0, 0, 0),
    d = V(0, 0, 0),
    rough = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const h = heightOf(d);
    a.set(d.y, d.z, d.x).cross(d).normalize();
    b.crossVectors(d, a);
    const hh = (t: THREE.Vector3) => {
        c.copy(d).addScaledVector(t, 0.005).normalize();
        return (heightOf(c) - h) / 5;
      },
      x = hh(a),
      y = hh(b);
    c.copy(d).addScaledVector(a, -x).addScaledVector(b, -y).normalize();
    nr.setXYZ(i, c.x, c.y, c.z);
    const steep = ss(0.55, 1.3, Math.hypot(x, y));
    rough[i] = steep;
    if (steep > 0) {
      c.fromBufferAttribute(p, i).multiplyScalar(0.1); // depends on height too, so ledges are not stripes
      const push = (noise(c.x, c.y, c.z) * 1.5 + noise(c.x * 2.7, c.y * 2.7, c.z * 2.7) * 0.8) * steep;
      c.fromBufferAttribute(nr, i).multiplyScalar(push);
      p.setXYZ(i, p.getX(i) + c.x, p.getY(i) + c.y, p.getZ(i) + c.z);
    }
  }
  if (!rough.some((v) => v > 0)) return;
  const fine = g.clone();
  fine.computeVertexNormals();
  for (let i = 0; i < p.count; i++)
    if (rough[i] > 0) {
      c.fromBufferAttribute(nr, i).lerp(d.fromBufferAttribute(fine.attributes.normal, i), rough[i]).normalize();
      nr.setXYZ(i, c.x, c.y, c.z);
    }
  fine.dispose();
}
/** Builds the whole ground and sea, pausing now and then so the page stays alive. */
export async function buildLand(scene: THREE.Object3D, pause: () => Promise<void>): Promise<void> {
  for (const [n, a, b] of FACES) {
    await pause();
    for (let I = 0; I < 3; I++)
      for (let J = 0; J < 3; J++) {
        const dirOf = (u: number, v: number) => {
            const x = Math.tan(((((I + u) / 3) * 2 - 1) * Math.PI) / 4),
              y = Math.tan(((((J + v) / 3) * 2 - 1) * Math.PI) / 4);
            return n.clone().addScaledVector(a, x).addScaledVector(b, y).normalize();
          },
          mid = dirOf(0.5, 0.5);
        const g = surface(
          60,
          dirOf,
          (d) => height(d) - inside(d, (q) => 9 * ss(1, 0.88, q)),
          (d, h, k) => biome(d, h, k),
        );
        smooth(g, height);
        hide(scene, mesh(g, MAT.ground), mid, 0.42);
        hide(scene, mesh(sea(dirOf), seaMat), mid, 0.42);
      }
  }
  for (const p of SPOTS) {
    await pause();
    const S = p.rad * 1.08;
    // the harbour is wide, so its grid is finest along the canal
    const wide = p.id === "harbour";
    const xOf = (u: number) => {
      const t = u * 2 - 1;
      return S * (wide ? t * (0.4 + 0.6 * t * t) : t);
    };
    // and the cliff behind the village gets a third of the rows, being mostly height
    const zOf = (v: number) => {
      if (p.id !== "blossom") return (v * 2 - 1) * S;
      if (v < 0.12) return mix(-S, -74, v / 0.12);
      return v < 0.45 ? mix(-74, -60, (v - 0.12) / 0.33) : mix(-60, S, (v - 0.45) / 0.55);
    };
    const n = wide ? 200 : 170;
    const g = surface(
      n,
      (u, v) => dirAt(p, xOf(v), zOf(u)),
      (d, u, v) => height(d) - 14 * ss(p.rad * 0.95, p.rad * 1.06, Math.hypot(xOf(v), zOf(u))),
      (d, h, k, u, v) => {
        biome(d, h, k);
        const c = p.paint(xOf(v), zOf(u));
        if (c) k.lerp(paint.set(c), 0.92);
      },
    );
    smooth(g, height);
    hide(scene, mesh(g, MAT.ground), p.up, 0.2);
  }
}
/** The coarse sea is one sheet; the canal and the river run on top of it with a current. */
export function buildStreams(scene: THREE.Object3D): void {
  hide(scene, stream("canal", PLACES.harbour, canalX, [-168, 34], 7.4), PLACES.harbour.up, 0.2);
  hide(scene, stream("river", PLACES.blossom, riverX, [-63, 104], 7.6), PLACES.blossom.up, 0.15);
}
function sea(dirOf: DirOf): THREE.BufferGeometry {
  const g = surface(34, dirOf, (d) => height(d)),
    p = g.attributes.position,
    v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).setLength(R);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeBoundingSphere();
  return g;
}
