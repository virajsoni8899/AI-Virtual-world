/** What joins the places: the railway, airships and boats. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { T, ball, box, cyl, mesh, put, sail, taper } from "./build";
import { PLACES, type PlaceId, R, SPOTS, type Spot, dirAt, height } from "./globe";
import { MAT } from "./look";
import { Rng, V } from "./maths";

/** Builds everything that moves between places and returns the function that moves it. */
export function buildTravel(scene: THREE.Object3D): { rail: THREE.CatmullRomCurve3; move: (t: number) => void } {
  const rng = new Rng(1324695961);
  const stops = (
      [
        ["harbour", -182, -20],
        ["harbour", -150, -170],
        ["blossom", -104, 70],
        ["blossom", 0, 122],
        ["blossom", 108, 60],
        ["desert", 112, -80],
        ["desert", 118, 20],
        ["desert", 80, 108],
        ["canopy", 112, 20],
        ["canopy", 50, 98],
        ["canopy", -60, 96],
        ["canopy", -112, 0],
        ["harbour", -186, 90],
      ] as [PlaceId, number, number][]
    ).map(([k, x, z]) => dirAt(PLACES[k], x, z)),
    way: THREE.Vector3[] = [];
  stops.forEach((a, i) => {
    const b = stops[(i + 1) % stops.length],
      w = a.angleTo(b),
      n = Math.ceil(w * 60);
    for (let j = 0; j < n; j++) {
      const t = j / n;
      way.push(
        a
          .clone()
          .multiplyScalar(Math.sin((1 - t) * w))
          .addScaledVector(b, Math.sin(t * w))
          .normalize(),
      );
    }
  });
  const lift = way.map((d) => Math.max(0, height(d)) + 9),
    N = way.length,
    softly = (l: number[], w: number, f: (a: number[]) => number) =>
      l.map((_, i) => f(Array.from({ length: w * 2 + 1 }, (__, j) => l[(i + j - w + N) % N])));
  const rail = new THREE.CatmullRomCurve3(
    softly(
      softly(lift, 3, (a) => Math.max(...a)),
      3,
      (a) => a.reduce((x, y) => x + y) / a.length,
    ).map((h, i) => way[i].clone().multiplyScalar(R + h)),
    true,
  );
  rail.arcLengthDivisions = 900;
  {
    const l: THREE.BufferGeometry[] = [];
    put(l, new THREE.TubeGeometry(rail, 700, 0.75, 6, true), "#f3ece2");
    for (let i = 0; i < 190; i++) {
      const p = rail.getPointAt(i / 190),
        d = p.clone().normalize(),
        h = height(d);
      put(l, taper([p, d.clone().multiplyScalar(R + h - 2)], 0.6, 1.2, 2, 6), "#d8cfd8");
    }
    const o = mesh(mergeGeometries(l), MAT.solid, true);
    scene.add(o);
  }
  const mover = (f: (s: THREE.BufferGeometry[], g: THREE.BufferGeometry[]) => void) => {
    const s: THREE.BufferGeometry[] = [],
      g: THREE.BufferGeometry[] = [];
    f(s, g);
    const G = new THREE.Group();
    G.add(mesh(mergeGeometries(s), MAT.solid, true));
    if (g.length) G.add(mesh(mergeGeometries(g), MAT.glow));
    G.matrixAutoUpdate = false;
    scene.add(G);
    return G;
  };
  const trains: [THREE.Object3D, number][] = [];
  for (let t = 0; t < 4; t++)
    for (let i = 0; i < 6; i++)
      trains.push([
        mover((s, g) => {
          put(
            s,
            new THREE.CapsuleGeometry(1.7, 5, 5, 12).rotateX(Math.PI / 2),
            i ? "#fbf6ee" : rng.pick(["#ef6a55", "#2f9e9a", "#f2a93b"]),
            T(0, 2.4, 0),
            "#fff",
          );
          put(g, box(3.5, 0.9, 5), "#ffe3a0", T(0, 2.4, 0));
        }),
        t / 4 - i * 0.0036,
      ]);
  const ship = (c: string) =>
    mover((s, g) => {
      put(
        s,
        taper(
          [
            [0, 0, 14],
            [0, 1, 7],
            [0, 1, -3],
            [0, 0, -11],
            [0, 1.5, -17],
          ],
          1,
          (t) => 0.4 + 5 * Math.pow(Math.sin(Math.pow(1 - t, 0.75) * Math.PI), 0.8),
          30,
          16,
        ),
        c,
        null,
        "#fff6e4",
      );
      for (const x of [-1, 1]) {
        put(
          s,
          taper(
            [
              [x * 3.5, 0, 4],
              [x * 10, -1.5, 1],
              [x * 14, 1, -4],
            ],
            1,
            (t) => 2.4 * (1 - t) + 0.2,
            10,
            6,
          ).scale(1, 0.3, 1),
          c,
        );
        put(
          s,
          taper(
            [
              [0, 1.5, -16],
              [x * 4, 2, -19],
              [x * 7, 3, -22],
            ],
            1.6,
            0.2,
            8,
            6,
          ).scale(1, 0.4, 1),
          c,
        );
      }
      put(s, box(3, 2.2, 9), "#a8623f", T(0, -7.4, 1));
      put(g, box(3.1, 0.8, 7.6), "#ffd98a", T(0, -6.6, 1));
    });
  const ships = ["#5fa3c4", "#ef8468", "#f0c25e", "#8f7fc4", "#5fb39a", "#e58fa8", "#5fa3c4"].map(
    (c, i): [THREE.Object3D, THREE.Vector3, THREE.Vector3, number, number] => {
      const p = SPOTS[i % 6].up,
        ax = V(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).cross(p).normalize();
      return [
        ship(c),
        p.clone().applyAxisAngle(V(0, 0, 0).crossVectors(ax, p).normalize(), 0.07),
        ax,
        rng.range(76, 110),
        rng.range(0.006, 0.012),
      ];
    },
  );
  const boat = (c: string) =>
    mover((s, g) => {
      put(
        s,
        taper(
          [
            [0, 1.4, -5],
            [0, 0.3, -2],
            [0, 0.3, 2],
            [0, 1.8, 6],
          ],
          1,
          (t) => 0.3 + 1.6 * Math.sin(Math.min(1, t * 1.05) * Math.PI),
          16,
          8,
        ),
        "#8a4f3a",
        null,
        "#f0d0a0",
      );
      put(s, cyl(0.12, 0.16, 9, 5), "#6a4a3a");
      put(s, sail(V(0, 8.6, 0.2), V(0, 8, 0.4), V(0, 1.8, -4.4), V(0, 1.8, 3.6), 0).translate(0.1, 0, 0), c);
      put(g, ball(0.4, 6), "#ffc878", T(0, 2.8, 4));
    });
  const boats: [THREE.Object3D, Spot, number, number, number, number][] = [];
  for (let i = 0; i < 12; i++) {
    const p = i < 6 ? PLACES.harbour : PLACES.isles,
      r = i < 6 ? 16 : rng.range(24, 80),
      [x, z] = i < 6 ? [rng.range(-30, 30), rng.range(104, 150)] : [0, 0];
    boats.push([boat(rng.pick(["#fff4e0", "#ef7a5a", "#5fb8c4", "#f2b84a"])), p, x, z, r, rng.next() * 6]);
  }
  const focus = V();
  const v = V();
  const w = V();
  const face = (o: THREE.Object3D, p: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3) => {
    v.crossVectors(up, dir).normalize();
    w.crossVectors(v, up);
    o.matrix.makeBasis(v, up, w).setPosition(p);
  };
  const move = (t: number) => {
    trains.forEach(([o, u]) => {
      const q = (((t * 0.0065 + u) % 1) + 1) % 1;
      rail.getPointAt(q, focus);
      face(o, focus, rail.getTangentAt(q), focus.clone().normalize());
    });
    ships.forEach(([o, d, ax, y, s], i) => {
      const q = d.clone().applyAxisAngle(ax, t * s),
        f = V(0, 0, 0).crossVectors(ax, q);
      face(o, q.clone().multiplyScalar(R + y + Math.sin(t * 0.6 + i) * 2), f, q);
    });
    boats.forEach(([o, p2, x, z, r, a0]) => {
      const a = a0 + t * 0.05,
        d = dirAt(p2, x + Math.cos(a) * r, z + Math.sin(a) * r),
        f = dirAt(p2, x + Math.cos(a + 0.1) * r, z + Math.sin(a + 0.1) * r).sub(d);
      face(o, d.clone().multiplyScalar(R + 0.2 + Math.sin(t * 1.4 + a0) * 0.25), f, d);
    });
  };
  return { rail, move };
}
