/** Pure geometry: turns city.json into roads, sidewalks and prop positions for the 3D scene. */
import type { CityMap } from "../../store/world";

export const ROAD_W = 5.5;
export const SIDEWALK_W = 1.6;
export const BLOCK = 20;
const MAX_FOOTPRINT = BLOCK - ROAD_W - 3; // leaves a strip of pavement around each building

export interface Strip {
  id: string;
  x: number;
  z: number;
  length: number;
  angle: number; // rotation about y; 0 = along +x
}

export interface Spot {
  x: number;
  z: number;
  rot: number;
  seed: number;
}

export interface BuildingSpec {
  id: string;
  place: string | null;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style?: string;
}

export interface Layout {
  roads: Strip[];
  paths: Strip[];
  intersections: { id: string; x: number; z: number }[];
  lamps: Spot[];
  trees: Spot[];
  cars: Spot[];
  buildings: BuildingSpec[];
}

const isStreet = (id: string) => id.startsWith("node:st_");

function seeded(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function buildLayout(map: CityMap): Layout {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const roads: Strip[] = [];
  const paths: Strip[] = [];
  const crossings = new Set<string>();

  for (const [a, b] of map.edges) {
    const na = nodes.get(a)!;
    const nb = nodes.get(b)!;
    const dx = nb.x - na.x;
    const dz = nb.z - na.z;
    const strip = {
      id: `${a}|${b}`,
      x: (na.x + nb.x) / 2,
      z: (na.z + nb.z) / 2,
      length: Math.hypot(dx, dz),
      angle: -Math.atan2(dz, dx),
    };
    if (isStreet(a) && isStreet(b)) {
      roads.push(strip);
      crossings.add(a);
      crossings.add(b);
    } else {
      paths.push(strip);
    }
  }

  const buildings: BuildingSpec[] = map.buildings.map((b) => ({
    ...b,
    w: Math.min(b.w, MAX_FOOTPRINT),
    d: Math.min(b.d, MAX_FOOTPRINT),
  }));
  const inBuilding = (x: number, z: number, pad = 1) =>
    buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad);

  // Lamps, trees and parked cars line both sides of each road.
  const lamps: Spot[] = [];
  const trees: Spot[] = [];
  const cars: Spot[] = [];
  let seed = 0;
  for (const r of roads) {
    const along = { x: Math.cos(-r.angle), z: Math.sin(-r.angle) };
    const side = { x: -along.z, z: along.x };
    const usable = r.length - ROAD_W - 2;
    for (const s of [-1, 1]) {
      const edge = ROAD_W / 2 + SIDEWALK_W * 0.55;
      for (let t = -usable / 2; t <= usable / 2 + 1e-6; t += usable / 2) {
        const x = r.x + along.x * t + side.x * edge * s;
        const z = r.z + along.z * t + side.z * edge * s;
        if (t === 0) {
          const tx = r.x + side.x * (edge + 0.2) * s + along.x * 3;
          const tz = r.z + side.z * (edge + 0.2) * s + along.z * 3;
          if (!inBuilding(tx, tz)) trees.push({ x: tx, z: tz, rot: seeded(seed) * 6.28, seed: seed++ });
          continue;
        }
        lamps.push({ x, z, rot: r.angle + (s > 0 ? Math.PI : 0), seed: seed++ });
      }
      if (seeded(seed++) > 0.55) {
        const lane = ROAD_W / 2 - 1.1;
        const t = (seeded(seed++) - 0.5) * usable * 0.6;
        cars.push({
          x: r.x + along.x * t + side.x * lane * s,
          z: r.z + along.z * t + side.z * lane * s,
          rot: r.angle,
          seed: seed++,
        });
      }
    }
  }

  return {
    roads,
    paths,
    intersections: [...crossings].sort().map((id) => ({ id, x: nodes.get(id)!.x, z: nodes.get(id)!.z })),
    lamps,
    trees,
    cars,
    buildings,
  };
}
