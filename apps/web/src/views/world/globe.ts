/** The shape of the planet: where the places are, how high the ground is and what colour it has.
 *
 * Each place has its own flat metres (x east, z south) around its middle, laid onto the round
 * world by `dirAt`. Agents only know those flat metres; the curve exists only in the browser. */
import * as THREE from "three";
import { C, V, clamp, fbm, mix, ss } from "./maths";

export const R = 1000;

export interface View {
  alt: number;
  yaw: number;
  pitch: number;
  lift: number;
  /** The hour a visitor finds here until they choose a time themselves. */
  hour: number;
}

export interface Spot {
  id: PlaceId;
  name: string;
  line: string;
  lat: number;
  lon: number;
  /** Radius in metres that belongs to the place. */
  rad: number;
  land: number;
  h: (x: number, z: number) => number;
  paint: (x: number, z: number) => string | null;
  view: View;
  up: THREE.Vector3;
  east: THREE.Vector3;
  south: THREE.Vector3;
}

export type PlaceId = "harbour" | "blossom" | "desert" | "snow" | "canopy" | "isles";

export const direction = (lat: number, lon: number) => {
  const a = (lat * Math.PI) / 180;
  const b = (lon * Math.PI) / 180;
  return V(Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b));
};

// --- Neon Harbour: the shape its map was drawn for (scripts/gen_harbour.py) --------------------------

export const HARBOUR_LAND = 5;
export const canalX = (z: number) => -4 * Math.sin(z * 0.05);
export const shoreZ = (x: number) => 30 + 9 * Math.sin(x * 0.045);
export const riverX = (z: number) => 13 * Math.sin(z * 0.035);

type Draft = Omit<Spot, "up" | "east" | "south">;
const DRAFTS: Draft[] = [
  {
    id: "harbour",
    name: "Neon Harbour",
    line: "A port city of canals and bright towers. The Tide Gate glows over the bay.",
    lat: 4,
    lon: -9,
    rad: 205,
    land: 0.34,
    h: (x, z) => mix(mix(-7, HARBOUR_LAND, ss(5, 7.5, Math.abs(x - canalX(z)))), -18, ss(-2, 5, z - shoreZ(x))),
    paint: (x, z) => {
      const d = Math.abs(x - canalX(z));
      const shore = shoreZ(x) - z;
      return z > -143 && shore > -2 && (d < 12 || (shore < 8 && Math.abs(x) < 128)) ? "#b9b2ae" : null;
    },
    view: { alt: 205, yaw: 205, pitch: 18, lift: 18, hour: 18.75 },
  },
  {
    id: "blossom",
    name: "Blossom Vale",
    line: "A quiet river village under a waterfall, with terraced fields and steep thatched roofs.",
    lat: 31,
    lon: 11,
    rad: 105,
    land: 0.4,
    h: (x, z) => {
      const d = Math.abs(x - riverX(z));
      const t = Math.max(0, d - 22) / 9;
      const step = Math.floor(t) + ss(0.72, 1, t - Math.floor(t));
      return mix(-3, 3.5 + Math.min(step, 9) * 3.1, ss(4, 8, d)) + ss(-62, -72, z) * (d < 7 ? 38 : 44);
    },
    paint: (x, z) => {
      const d = Math.abs(x - riverX(z));
      if (z < -64) return null;
      if (d > 13 && d < 16.4) return "#ecd9ae";
      if (d > 24 && d < 84) return Math.floor((d - 22) / 9) % 2 ? "#a8cf5c" : "#7fbf5a";
      return null;
    },
    view: { alt: 104, yaw: 14, pitch: 20, lift: 14, hour: 9 },
  },
  {
    id: "desert",
    name: "Saffron Sands",
    line: "A desert market around an oasis, beside the rings of an ancient sky machine.",
    lat: -13,
    lon: 27,
    rad: 110,
    land: 0.42,
    h: (x, z) =>
      mix(-4, 6, ss(12, 19, Math.hypot(x + 8, z - 14))) +
      ss(48, 90, Math.hypot(x, z)) * (5 + 6 * Math.sin(x * 0.07 + Math.sin(z * 0.05) * 2)),
    paint: (x, z) => {
      const o = Math.hypot(x + 8, z - 14);
      return o > 18 && o < 25 ? "#6fae55" : o >= 25 && o < 30 ? "#f7e0b0" : null;
    },
    view: { alt: 112, yaw: 330, pitch: 19, lift: 14, hour: 17.3 },
  },
  {
    id: "snow",
    name: "Northlight Station",
    line: "Scientists' domes and ice spires around a frozen lake, under the northern lights.",
    lat: 63,
    lon: -16,
    rad: 100,
    land: 0.42,
    h: (x, z) => {
      const r = Math.hypot(x, z - 8);
      return mix(3, 8, ss(24, 31, r)) + ss(55, 95, r) * 22 * (0.6 + 0.4 * Math.sin(x * 0.09) * Math.cos(z * 0.08));
    },
    paint: (x, z) => {
      const r = Math.hypot(x, z - 8);
      return r < 25 ? "#a9dbea" : r < 29 ? "#d8eef6" : null;
    },
    view: { alt: 96, yaw: 8, pitch: 9, lift: 30, hour: 22.8 },
  },
  {
    id: "canopy",
    name: "Canopy Town",
    line: "Homes wound around the trunk of a tree as tall as a mountain.",
    lat: -33,
    lon: -8,
    rad: 100,
    land: 0.42,
    h: (x, z) => 5 + 9 * ss(46, 4, Math.hypot(x, z)) + 2 * Math.sin(x * 0.08) * Math.cos(z * 0.07),
    paint: (x, z) => {
      const r = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      return Math.abs(r - 34) < 1.9 || (r > 34 && Math.abs(Math.sin(a * 2.5)) * r < 1.9) ? "#dcbf8a" : null;
    },
    view: { alt: 165, yaw: 140, pitch: 11, lift: 50, hour: 11.5 },
  },
  {
    id: "isles",
    name: "The Drift",
    line: "Islands that float above the open sea, joined by bridges and turned by the wind.",
    lat: -9,
    lon: -41,
    rad: 110,
    land: -0.5,
    h: (x, z) => -24 + 28 * ss(20, 6, Math.hypot(x - 14, z - 26)) + 27 * ss(14, 4, Math.hypot(x + 36, z + 8)),
    paint: () => null,
    view: { alt: 158, yaw: 35, pitch: 13, lift: 46, hour: 6.8 },
  },
];

export const SPOTS: Spot[] = DRAFTS.map((p) => {
  const up = direction(p.lat, p.lon);
  const south = V(0, -1, 0).addScaledVector(up, up.y).normalize();
  return { ...p, up, south, east: V().crossVectors(up, south).normalize() };
});
export const PLACES = Object.fromEntries(SPOTS.map((p) => [p.id, p])) as Record<PlaceId, Spot>;

/** Direction from the planet's middle to a point of a place. */
export const dirAt = (p: Spot, x: number, z: number) =>
  V().copy(p.up).multiplyScalar(R).addScaledVector(p.east, x).addScaledVector(p.south, z).normalize();

/** The reverse of `dirAt`: flat metres of a direction, or null on the far side of the planet. */
export function flatAt(p: Spot, d: THREE.Vector3): { x: number; z: number } | null {
  const c = d.dot(p.up);
  return c < 0.2 ? null : { x: (d.dot(p.east) / c) * R, z: (d.dot(p.south) / c) * R };
}

/** Upright standing frame at a point of a place: x east, y up, z south. */
export function frameAt(p: Spot, x: number, z: number, h: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const d = dirAt(p, x, z);
  const e = p.east.clone().addScaledVector(d, -p.east.dot(d)).normalize();
  return out.makeBasis(e, d, V().crossVectors(e, d)).setPosition(d.multiplyScalar(R + h));
}

function natural(d: THREE.Vector3): number {
  let c = fbm(d, 1.9, 5) * 0.9 - 0.02;
  for (const p of SPOTS) c += p.land * Math.exp(-(1 - d.dot(p.up)) * 26);
  if (c < 0) return Math.max(-45, c * 170);
  const ridge = Math.pow(1 - Math.abs(fbm(d, 4.2, 4)) * 1.9, 4);
  const m = ss(0.12, 0.42, c + fbm(d, 3, 2) * 0.3);
  return ss(0, 0.03, c) * 3.5 + c * 16 + ridge * m * 85 + (fbm(d, 22, 2) + 0.4) * 5 * ss(0.02, 0.1, c);
}

/** Height of the ground (or sea bed) above sea level. */
export function height(d: THREE.Vector3): number {
  let g: number | null = null;
  for (const p of SPOTS) {
    const c = d.dot(p.up);
    if (c < 0.94) continue;
    const x = (d.dot(p.east) / c) * R;
    const z = (d.dot(p.south) / c) * R;
    const w = 1 - ss(p.rad * 0.82, p.rad * 1.5, Math.hypot(x, z));
    if (w >= 1) return p.h(x, z);
    if (w > 0) g = mix(g ?? natural(d), p.h(x, z), w);
  }
  return g ?? natural(d);
}

/** How close a direction is to a place, 1 at its middle; `k` sets how fast it falls off. */
export const heat = (d: THREE.Vector3, p: Spot, k: number) => Math.exp(-(1 - d.dot(p.up)) * k);

/** Runs `f` with the distance from the middle (0..1) if the direction belongs to a place, else 0. */
export function inside(d: THREE.Vector3, f: (q: number) => number): number {
  for (const p of SPOTS) {
    const c = d.dot(p.up);
    if (c < 0.94) continue;
    const q = (Math.hypot(d.dot(p.east), d.dot(p.south)) / c) * R;
    if (q < p.rad) return f(q / p.rad);
  }
  return 0;
}

const GROUND = {
  grass: C("#5d9f4a"),
  light: C("#9cc45c"),
  deep: C("#2f7d43"),
  sand: C("#edbe74"),
  dune: C("#dd9350"),
  rock: C("#a98f7c"),
  slate: C("#7d6f7f"),
  snow: C("#f6fbff"),
};
const tint = C("#fff");

export function biome(d: THREE.Vector3, h: number, out: THREE.Color): void {
  const n = fbm(d, 7, 3);
  const n2 = fbm(d, 45, 2);
  out.copy(GROUND.grass).lerp(GROUND.light, clamp(0.5 + n * 1.3 + n2 * 0.5, 0, 1));
  out.lerp(GROUND.deep, clamp(heat(d, PLACES.canopy, 16) * 1.6 + n * 0.8, 0, 1) * 0.85);
  out.lerp(tint.copy(GROUND.sand).lerp(GROUND.dune, 0.5 + n2), ss(0.42, 0.56, heat(d, PLACES.desert, 13) + n * 0.35));
  out.lerp(tint.copy(GROUND.rock).lerp(GROUND.slate, 0.5 + n2), ss(24, 40, h + n * 14));
  out.lerp(GROUND.snow, Math.max(ss(0.76, 0.83, Math.abs(d.y) + n * 0.1), ss(46, 58, h + n * 18)));
}
