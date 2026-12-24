/** Small growth: grass, flowers, shrubs, bamboo, hanging vines and mossy stones. Only drawn close by. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Colour, T, cyl, put } from "./build";
import { PLACES, type PlaceId, type Spot, biome, dirAt, frameAt, height, riverX } from "./globe";
import { FINISH, surface } from "./look";
import { C, Rng, TAU, V, noise } from "./maths";
import type { Bough } from "./places/canopy";
import { leafy } from "./trees";

type Plant = "grass" | "flower" | "shrub" | "bamboo" | "vine" | "stone";
/** How far away each kind is still drawn, in metres. */
const REACH: Record<Plant, number> = { grass: 115, flower: 115, shrub: 190, bamboo: 190, vine: 260, stone: 190 };
export const PLANT_REACH = Math.max(...Object.values(REACH));

function shape(f: (l: THREE.BufferGeometry[]) => void): THREE.BufferGeometry {
  const l: THREE.BufferGeometry[] = [];
  f(l);
  return mergeGeometries(l);
}
/** One bent blade, wide at the root, lit like the ground it grows from. */
function blade(
  l: THREE.BufferGeometry[],
  h: number,
  w: number,
  lean: number,
  at: THREE.Matrix4,
  low: Colour,
  top: Colour,
) {
  const g = new THREE.BufferGeometry();
  const [m, b] = [h * 0.55, lean * 0.35];
  const v = [-w, 0, 0, w, 0, 0, -w * 0.7, m, b, w, 0, 0, w * 0.7, m, b, -w * 0.7, m, b, -w * 0.7, m, b, w * 0.7, m, b];
  g.setAttribute("position", new THREE.Float32BufferAttribute([...v, 0, h, lean], 3));
  g.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      Array.from({ length: 27 }, (_, i) => Number(i % 3 === 1)),
      3,
    ),
  );
  put(l, g, low, at, top, undefined, 0, FINISH.paint);
}

const SHAPES: Record<Plant, THREE.BufferGeometry> = {
  grass: shape((l) => {
    const rng = new Rng(5);
    for (let i = 0; i < 5; i++) {
      const at = T(rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3), rng.range(0, 6));
      blade(l, rng.range(0.45, 0.95), 0.065, rng.range(0.1, 0.45), at, "#4f7f36", "#c3dd78");
    }
  }),
  flower: shape((l) => {
    const rng = new Rng(9);
    for (let i = 0; i < 4; i++) {
      const [x, z, h] = [rng.range(-0.35, 0.35), rng.range(-0.35, 0.35), rng.range(0.4, 0.75)];
      blade(l, h, 0.025, 0, T(x, 0, z, rng.range(0, 6)), "#4c7f3c", "#74a850");
      blade(l, h * 0.6, 0.06, 0.25, T(x, 0, z, rng.range(0, 6)), "#4c7f3c", "#8fbf5a");
      // the head is white; each clump's own colour tints it
      put(l, new THREE.ConeGeometry(0.13, 0.09, 6).rotateX(Math.PI), "#ffffff", T(x, h, z, 0, 1, 0.3), "#ffffff");
    }
  }),
  shrub: shape((l) => {
    for (const [x, z, r] of [
      [0, 0, 0.75],
      [0.6, 0.2, 0.5],
      [-0.45, 0.45, 0.55],
    ])
      put(
        l,
        leafy(r, x * 9 + 2, 1),
        "#3c7a3e",
        T(x, r * 0.55, z, 0, [1, 0.8, 1]),
        "#93c257",
        undefined,
        0,
        FINISH.leaf,
      );
  }),
  bamboo: shape((l) => {
    const rng = new Rng(21);
    for (let i = 0; i < 5; i++) {
      const [x, z, h] = [rng.range(-0.8, 0.8), rng.range(-0.8, 0.8), rng.range(5.5, 9)];
      put(
        l,
        cyl(0.05, 0.085, h, 5),
        "#6f9a45",
        T(x, 0, z, 0, 1, rng.range(-0.06, 0.06), rng.range(-0.06, 0.06)),
        "#a9c763",
      );
      for (let k = 0; k < 9; k++) {
        const y = h * rng.range(0.4, 1);
        const at = T(x, y, z, rng.range(0, 6), 1, rng.range(1.2, 2.1));
        blade(l, rng.range(0.9, 1.5), 0.13, 0.35, at, "#6fae4c", "#bfe07c");
      }
    }
  }),
  vine: shape((l) => {
    const rng = new Rng(33);
    for (let i = 0; i < 4; i++) {
      const [x, z, h] = [rng.range(-0.5, 0.5), rng.range(-0.5, 0.5), rng.range(6, 13)];
      put(l, cyl(0.035, 0.05, h, 4).translate(0, -h, 0), "#4c6e34", T(x, 0, z), "#5f7f3c");
      for (let k = 0; k < 12; k++)
        blade(l, 0.55, 0.13, 0.2, T(x, -h * rng.next(), z, rng.range(0, 6), 1, 1.9), "#3f7f3c", "#8fc256");
    }
  }),
  stone: shape((l) => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = V().fromBufferAttribute(p, i);
      const k = 1 + 0.34 * noise(v.x * 1.7, v.y * 1.7 + 4, v.z * 1.7) + 0.1 * noise(v.x * 5, v.y * 5, v.z * 5);
      p.setXYZ(i, v.x * k, v.y * k * 0.72, v.z * k);
    }
    g.computeVertexNormals();
    put(l, g, "#8d8078", null, "#a99a8c", undefined, 0, FINISH.rock);
  }),
};
const shrink = (k: Plant) => ({
  head: "",
  begin: `transformed*=smoothstep(${REACH[k].toFixed(1)},${(REACH[k] * 0.6).toFixed(1)},distance(instanceMatrix[3].xyz,cameraPosition));`,
});
const both = { side: THREE.DoubleSide };
const LOOKS: Record<Plant, THREE.Material> = {
  grass: surface(both, { wind: 0.34, bend: [0, 0.9], vertex: shrink("grass") }),
  flower: surface(both, { wind: 0.24, bend: [0, 0.8], vertex: shrink("flower") }),
  shrub: surface({}, { body: "leafy", wind: 0.1, bend: [0.1, 1.4], vertex: shrink("shrub") }),
  bamboo: surface(both, { wind: 0.75, bend: [0.5, 9], vertex: shrink("bamboo") }),
  vine: surface(both, { wind: 1.1, bend: [0.5, 14], vertex: shrink("vine") }),
  stone: surface({}, { body: "finish", vertex: shrink("stone") }),
};
const BLOOMS = ["#ffffff", "#ffd84f", "#ff9ec2", "#c79bff", "#ff8a5c", "#8fc7ff"].map(C);

export function buildPlants(
  scene: THREE.Object3D,
  harbourTown: (x: number, z: number) => boolean,
  boughs: Bough[],
): THREE.InstancedMesh[] {
  const rng = new Rng(420691);
  const all: THREE.InstancedMesh[] = [];
  const tone = C("#fff");
  const plant = (id: PlaceId, reach: number, counts: Partial<Record<Plant, number>>, ok: Ok = () => true) => {
    const p = PLACES[id];
    const beds = new Map<string, { kind: Plant; at: THREE.Matrix4[]; tint: THREE.Color[] }>();
    for (const [kind, n] of Object.entries(counts) as [Plant, number][])
      for (let i = 0, k = 0; k < n && i < n * 8; i++) {
        const a = rng.range(0, TAU);
        const r = Math.sqrt(rng.next()) * reach;
        const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
        const spot = ground(p, x, z);
        if (!spot || !ok(x, z, kind)) continue;
        const stone = kind === "stone";
        if (stone ? spot.slope > 1.4 : spot.slope > 0.75 || !spot.green) continue;
        // growth comes in patches, not evenly spread
        if (!stone && noise(x * 0.09, z * 0.09, kind.length) < (kind === "grass" ? -0.35 : 0.12)) continue;
        k++;
        const s = stone ? rng.range(0.25, 1.1) ** 2 * 1.6 + 0.2 : rng.range(0.7, 1.45);
        const cell = kind === "grass" ? 34 : 70; // small beds, so that only the near ones are drawn
        const key = [kind, Math.round(x / cell), Math.round(z / cell)].join();
        let bed = beds.get(key);
        if (!bed) beds.set(key, (bed = { kind, at: [], tint: [] }));
        bed.at.push(frameAt(p, x, z, spot.h - 0.05).multiply(T(0, 0, 0, rng.range(0, TAU), s)));
        const b = rng.range(0.78, 1.15);
        bed.tint.push(
          kind === "flower" ? rng.pick(BLOOMS).clone() : tone.clone().setRGB(b * rng.range(0.9, 1.15), b, b * 0.92),
        );
      }
    for (const bed of beds.values()) all.push(instanced(bed.kind, bed.at, bed.tint));
  };
  const clear = (x: number, z: number) => !harbourTown(x, z);
  plant("harbour", 190, { grass: 6500, flower: 700, shrub: 420, stone: 90 }, clear);
  plant(
    "blossom",
    100,
    { grass: 6000, flower: 1500, shrub: 260, stone: 130 },
    (x, z) => PLACES.blossom.paint(x, z) !== "#ecd9ae",
  );
  plant("blossom", 92, { bamboo: 90 }, (x, z) => Math.abs(x - riverX(z)) > 34);
  plant("canopy", 96, { grass: 4800, flower: 900, shrub: 520, stone: 110, bamboo: 60 });
  plant("desert", 40, { grass: 900, shrub: 60 });
  plant("desert", 100, { stone: 110 });
  plant("snow", 92, { stone: 70 });

  const vines: THREE.Matrix4[] = [];
  const base = height(PLACES.canopy.up);
  for (const [x, y, z, r] of boughs) {
    // from inside the underside of the leaves, which are wide and flat
    const a = rng.range(0, TAU);
    const q = rng.range(0.2, 0.8);
    const under = y - 0.62 * r * Math.sqrt(1 - q * q) + 1.4;
    const at = T(x + Math.cos(a) * q * r * 1.25, under, z + Math.sin(a) * q * r * 1.25, a, rng.range(0.8, 1.5));
    vines.push(frameAt(PLACES.canopy, 0, 0, base).multiply(at));
  }
  all.push(instanced("vine", vines));
  scene.add(...all);
  return all;
}
type Ok = (x: number, z: number, kind: Plant) => boolean;

const paint = C("#fff");
function ground(p: Spot, x: number, z: number): { h: number; slope: number; green: boolean } | null {
  const d = dirAt(p, x, z);
  const h = height(d);
  if (h < 1.6) return null;
  const slope = Math.hypot(height(dirAt(p, x + 1, z)) - h, height(dirAt(p, x, z + 1)) - h);
  biome(d, h, paint);
  const c = p.paint(x, z);
  if (c) paint.set(c);
  return { h, slope, green: paint.g > paint.r * 1.02 && paint.g > paint.b * 1.5 };
}

function instanced(kind: Plant, at: THREE.Matrix4[], tint?: THREE.Color[]): THREE.InstancedMesh {
  const o = new THREE.InstancedMesh(SHAPES[kind], LOOKS[kind], at.length);
  at.forEach((m, i) => o.setMatrixAt(i, m));
  tint?.forEach((c, i) => o.setColorAt(i, c));
  o.receiveShadow = true;
  o.castShadow = kind === "stone" || kind === "shrub" || kind === "bamboo";
  o.computeBoundingSphere();
  o.userData.reach = REACH[kind];
  return o;
}
