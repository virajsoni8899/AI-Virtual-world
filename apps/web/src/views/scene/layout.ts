/** Pure geometry: turns city.json into streets, pavements and prop positions for the 3D scene. */
import type { CityMap } from "../../store/world";

export const ROAD_W = 7;
export const SIDEWALK_W = 3;
export const BLOCK = 40;
/** Buildings whose whole block is paved instead of lawn. */
export const PAVED = new Set(["office", "tower", "mall", "shop", "cafe", "factory", "warehouse", "police"]);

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
  front?: string;
}

export interface Junction {
  id: string;
  x: number;
  z: number;
  /** Sides with no street, where the pavement carries straight on: [dx, dz]. */
  closed: [number, number][];
}

export interface Layout {
  roads: Strip[];
  paths: Strip[];
  crossings: Strip[];
  intersections: Junction[];
  lamps: Spot[];
  trees: Spot[];
  buildings: BuildingSpec[];
}

/** The blocks that belong to the city, by the grid position of their centre (0,0 is the plaza). */
export function cityBlocks(map: CityMap): Set<string> {
  const west = 3; // grid cell 3,3 is the middle of the first city
  return new Set((map.blocks ?? []).map(([i, j]) => `${i - west},${j - west}`));
}
export const blockKey = (x: number, z: number) => `${Math.round(x / BLOCK)},${Math.round(z / BLOCK)}`;

const SIDES: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const onPavement = (id: string) => id.startsWith("node:pv_") || id.startsWith("node:gate_");

export function seeded(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

type Pt = { x: number; z: number };

function strip(id: string, a: Pt, b: Pt): Strip {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return { id, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, length: Math.hypot(dx, dz), angle: -Math.atan2(dz, dx) };
}

function toSegment(x: number, z: number, [a, b]: [Pt, Pt]): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
}

export function buildLayout(map: CityMap): Layout {
  const walk = new Map(map.nodes.map((n) => [n.id, n]));
  const streets = new Map((map.roads?.nodes ?? []).map((n) => [n.id, n]));
  const roads = (map.roads?.edges ?? []).map(([a, b]) => strip(`${a}|${b}`, streets.get(a)!, streets.get(b)!));
  const crossings = (map.roads?.crossings ?? []).map(([a, b]) => strip(`${a}|${b}`, walk.get(a)!, walk.get(b)!));

  // garden, plaza and park paths: everything people walk on that is not pavement or indoors
  const paths = map.edges
    .filter(([a, b]) => !(onPavement(a) && onPavement(b)) && !a.endsWith("_in") && !b.endsWith("_in"))
    .map(([a, b]) => strip(`${a}|${b}`, walk.get(a)!, walk.get(b)!));

  const arms = new Map<string, Set<string>>();
  for (const [a, b] of map.roads?.edges ?? []) {
    const p = streets.get(a)!;
    const q = streets.get(b)!;
    const d = [Math.sign(q.x - p.x), Math.sign(q.z - p.z)];
    arms.set(a, (arms.get(a) ?? new Set()).add(`${d[0]},${d[1]}`));
    arms.set(b, (arms.get(b) ?? new Set()).add(`${-d[0] + 0},${-d[1] + 0}`));
  }
  const intersections = [...streets.values()].map((n) => ({
    id: n.id,
    x: n.x,
    z: n.z,
    closed: SIDES.filter(([dx, dz]) => !arms.get(n.id)?.has(`${dx},${dz}`)),
  }));

  const buildings: BuildingSpec[] = map.buildings.map((b) => ({ ...b }));
  const segments = map.edges.map(([a, b]) => [walk.get(a)!, walk.get(b)!] as [Pt, Pt]);
  const features = (map.features ?? []).map((f) => ({
    ...f,
    r: f.w ? 0 : f.kind === "fountain" || f.kind === "pond" ? 2.6 * (f.scale ?? 1) : 2.4,
  }));
  const clear = (x: number, z: number, wall: number) =>
    !buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + wall && Math.abs(z - b.z) < b.d / 2 + wall) &&
    !features.some((f) =>
      f.w && f.d
        ? Math.abs(x - f.x) < f.w / 2 + 0.6 && Math.abs(z - f.z) < f.d / 2 + 0.6
        : Math.hypot(x - f.x, z - f.z) < f.r + 0.8,
    ) &&
    !segments.some((s) => toSegment(x, z, s) < 0.9);

  // Lamps and trees stand along the kerb, between the road and where people walk.
  const lamps: Spot[] = [];
  const trees: Spot[] = [];
  let seed = 0;
  for (const r of roads) {
    const along = { x: Math.cos(-r.angle), z: Math.sin(-r.angle) };
    const side = { x: -along.z, z: along.x };
    const edge = ROAD_W / 2 + 0.5;
    for (const s of [-1, 1]) {
      for (const [t, kind] of [[-10, "lamp"], [-3.5, "tree"], [3.5, "tree"], [10, "lamp"]] as const) {
        const x = r.x + along.x * t + side.x * edge * s;
        const z = r.z + along.z * t + side.z * edge * s;
        const spot = { x, z, rot: r.angle + (s > 0 ? Math.PI : 0), seed: seed++ };
        if (!clear(x, z, 0.5)) continue;
        if (kind === "lamp") lamps.push(spot);
        else if (seeded(spot.seed) < 0.6) trees.push(spot);
      }
    }
  }
  // Gardens: trees in the free corners and gaps of every block.
  const GRID = 8; // blocks either way: more than the level ground around the city can hold
  const blocks = cityBlocks(map);
  if (roads.length) {
    for (let bx = -GRID; bx <= GRID; bx++) {
      for (let bz = -GRID; bz <= GRID; bz++) {
        if (!blocks.has(`${bx},${bz}`)) continue;
        const [cx, cz] = [bx * BLOCK, bz * BLOCK];
        // numbered by position, so trees elsewhere stay as they are when the city grows
        seed = 10_000 + ((bx + GRID) * (2 * GRID + 1) + bz + GRID) * 25;
        for (const dx of [-12.3, -7, 0, 7, 12.3]) {
          for (const dz of [-12.3, -7, 0, 7, 12.3]) {
            const x = cx + dx;
            const z = cz + dz;
            const k = seed++;
            if (seeded(k) < 0.5 && !(cx === 0 && cz === 0) && clear(x, z, 1.2)) trees.push({ x, z, rot: seeded(k) * 6.28, seed: k });
          }
        }
      }
    }
  }

  return { roads, paths, crossings, intersections, lamps, trees, buildings };
}
