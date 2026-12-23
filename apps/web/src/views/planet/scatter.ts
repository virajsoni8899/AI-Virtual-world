/** Where grass blades and wild trees grow. Pure placement: no rendering here. */
import * as THREE from "three";
import type { CityMap } from "../../store/world";
import { BLOCK, PAVED, ROAD_W, SIDEWALK_W, seeded, type Layout } from "../scene/layout";
import { PLANET_RADIUS_M, localToWorld, type DistrictFrame } from "./sphere";
import { elevationAt, forestAt } from "./terrain";

export interface Tuft {
  x: number;
  z: number;
  seed: number;
}

const PAVED_PLACES = new Set(["loc:plaza", "loc:square"]);

/** Grass tufts on every lawn of the city, about `perM2` for each square metre. */
export function grassTufts(map: CityMap, layout: Layout, perM2: number): Tuft[] {
  const out: Tuft[] = [];
  const inner = BLOCK / 2 - ROAD_W / 2 - SIDEWALK_W - 0.4;
  const step = 1 / Math.sqrt(perM2);
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const key = (x: number, z: number) => `${Math.round(x / BLOCK)},${Math.round(z / BLOCK)}`;
  const paved = new Set<string>();
  for (const b of layout.buildings) if (b.style && PAVED.has(b.style)) paved.add(key(b.x, b.z));
  for (const p of map.places) {
    const n = nodes.get(p.anchor);
    if (n && PAVED_PLACES.has(p.id)) paved.add(key(n.x, n.z));
  }
  const junctions = new Map((map.roads?.nodes ?? []).map((n) => [key(n.x + BLOCK / 2, n.z + BLOCK / 2), n]));
  let k = 0;
  for (const [id, j] of junctions) {
    if (paved.has(id)) continue;
    const cx = j.x + BLOCK / 2;
    const cz = j.z + BLOCK / 2;
    // a block needs a street on all four corners: the outermost junctions start no block
    if (!junctions.has(key(cx + BLOCK, cz)) || !junctions.has(key(cx, cz + BLOCK))) continue;
    const near = <T extends { x: number; z: number }>(items: T[]) => items.filter((i) => key(i.x, i.z) === id);
    const buildings = near(layout.buildings);
    const features = near(map.features ?? []);
    const paths = near(layout.paths);
    for (let gx = -inner; gx < inner; gx += step) {
      for (let gz = -inner; gz < inner; gz += step) {
        const seed = k++;
        const x = cx + Math.min(inner, gx + seeded(seed) * step);
        const z = cz + Math.min(inner, gz + seeded(seed + 0.5) * step);
        if (buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.5 && Math.abs(z - b.z) < b.d / 2 + 0.5)) continue;
        if (features.some((f) => (f.w && f.d ? Math.abs(x - f.x) < f.w / 2 + 0.2 && Math.abs(z - f.z) < f.d / 2 + 0.2 : Math.hypot(x - f.x, z - f.z) < 2.7 * (f.scale ?? 1)))) continue;
        if (
          paths.some((p) => {
            const c = Math.cos(p.angle), s = Math.sin(p.angle);
            const dx = x - p.x, dz = z - p.z;
            return Math.abs(dx * c - dz * s) < p.length / 2 + 0.9 && Math.abs(dx * s + dz * c) < 1.1;
          })
        )
          continue;
        out.push({ x, z, seed });
      }
    }
  }
  return out;
}

export interface WildTree {
  pos: THREE.Vector3; // on the planet, world coordinates
  up: THREE.Vector3;
  size: number;
  seed: number;
}

const SPACING_M = 11;

/** Trees in the countryside around a city `sizeM` wide, out to `reachM` from its centre. */
export function woodland(frame: DistrictFrame, sizeM: number, reachM: number): WildTree[] {
  const out: WildTree[] = [];
  const n = Math.ceil(reachM / SPACING_M);
  const clear = sizeM / 2 + 6;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const seed = (i + 500) * 1009 + (j + 500);
      const x = (i + seeded(seed) - 0.5) * SPACING_M;
      const z = (j + seeded(seed + 0.3) - 0.5) * SPACING_M;
      const d = Math.hypot(x, z);
      if (d > reachM || Math.max(Math.abs(x), Math.abs(z)) < clear) continue;
      const dir = localToWorld(frame, x, 0, z).normalize();
      const wood = forestAt(dir);
      if (seeded(seed + 0.7) > 0.03 + wood * 0.85) continue; // dense woods, a few lone trees between
      const h = elevationAt(dir);
      if (h < 3 || h > 75) continue; // no trees on the beach or up in the rocks
      out.push({ pos: dir.clone().multiplyScalar(PLANET_RADIUS_M + h - 0.3), up: dir, size: 0.75 + seeded(seed + 0.9) * 0.7, seed });
    }
  }
  return out;
}
