/** Planet terrain as pure maths: an original layout of continents, islands, hills and mountains
 * from smooth 3D noise, with every district's ground levelled flat. No three.js rendering here. */
import * as THREE from "three";
import { PLANET_RADIUS_M, latLonToUnit } from "./sphere";

export const SEA_LEVEL_M = 0;
/** Where the City Centre district sits. */
export const CITY_CENTRE = { lat: 18, lon: 24 };
/** Half-width of a district patch (metres): the first city and two more rings of blocks around it.
 * The levelled area reaches a bit past its corners. */
export const DISTRICT_HALF_M = 235;
/** Heights and depths are tuned for a 1 km planet and scaled up with it (gently). */
const RELIEF = 2;

export interface District {
  id: string;
  name: string;
  lat: number;
  lon: number;
}
export const DISTRICTS: District[] = [{ id: "city_centre", name: "City Centre", ...CITY_CENTRE }];

// --- smooth 3D value noise (deterministic, no dependencies) -----------------------------------
function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t: number) => t * t * (3 - 2 * t);
function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  let v = 0;
  for (let dx = 0; dx <= 1; dx++)
    for (let dy = 0; dy <= 1; dy++)
      for (let dz = 0; dz <= 1; dz++) {
        const w = (dx ? xf : 1 - xf) * (dy ? yf : 1 - yf) * (dz ? zf : 1 - zf);
        v += w * hash3(xi + dx, yi + dy, zi + dz);
      }
  return v * 2 - 1; // -1..1
}
function fbm(p: THREE.Vector3, octaves: number, freq: number): number {
  let amp = 1, sum = 0, norm = 0, f = freq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(p.x * f + 11.3 * i, p.y * f - 7.1 * i, p.z * f + 3.7 * i);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

const districtNormals = DISTRICTS.map((d) => latLonToUnit(d.lat, d.lon));
export const LEVEL_ANGLE = Math.atan((DISTRICT_HALF_M * Math.SQRT2 + 50) / PLANET_RADIUS_M);
const BLEND_ANGLE = LEVEL_ANGLE * 2.2;

/** Natural ground height (metres above sea level) before district levelling. */
function natural(dir: THREE.Vector3): number {
  const continents = fbm(dir, 4, 1.6) - 0.06; // > 0 is land
  const detail = fbm(dir, 5, 6.5);
  const ridges = 1 - Math.abs(fbm(dir, 4, 3.1));
  let h = continents * 70 + detail * 8;
  if (continents > 0.18) h += Math.pow(ridges, 3) * 55 * (continents - 0.18) * 4; // mountain chains
  // keep land under every district (and a margin of countryside around it)
  for (const n of districtNormals) {
    const a = Math.acos(THREE.MathUtils.clamp(dir.dot(n), -1, 1));
    const bays = 1 + fbm(dir, 4, 4.7) * 0.9; // capes and bays instead of a round island
    const out = THREE.MathUtils.smoothstep(a * bays, BLEND_ANGLE * 1.0, BLEND_ANGLE * 2.8);
    h = Math.max(h, 8 - 200 * out); // sinks below any natural sea floor, so it ends without a step
  }
  return h * RELIEF;
}

/** Ground height in metres above the sphere radius for a unit direction from the centre. */
export function elevationAt(dir: THREE.Vector3): number {
  const h = natural(dir);
  for (const n of districtNormals) {
    const c = THREE.MathUtils.clamp(dir.dot(n), -1, 1);
    const a = Math.acos(c);
    if (a > BLEND_ANGLE) continue;
    // the flat district plane n·p = R, reached along this direction, slightly below the ground
    const plane = PLANET_RADIUS_M / Math.max(c, 1e-6) - PLANET_RADIUS_M - 0.08;
    if (a <= LEVEL_ANGLE) return plane;
    const t = (a - LEVEL_ANGLE) / (BLEND_ANGLE - LEVEL_ANGLE);
    const s = t * t * (3 - 2 * t);
    return plane * (1 - s) + h * s;
  }
  return h;
}

/** How wooded a spot is, 0..1. */
export function forestAt(dir: THREE.Vector3): number {
  const v = noise3(dir.x * 17, dir.y * 17, dir.z * 17) * 0.65 + noise3(dir.x * 41, dir.y * 41, dir.z * 41) * 0.45;
  return THREE.MathUtils.smoothstep(v, 0.02, 0.3);
}

export type Biome = "deep" | "shallow" | "sand" | "grass" | "forest" | "rock" | "snow";

export function colourAt(dir: THREE.Vector3, h: number): Biome {
  const lat = Math.abs(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1))) * (180 / Math.PI);
  if (lat > 72 + noise3(dir.x * 9, dir.y * 9, dir.z * 9) * 4) return "snow";
  if (districtNormals.some((n) => dir.dot(n) > Math.cos(LEVEL_ANGLE * 1.2))) return "grass"; // city lawns
  if (h < -3 * RELIEF) return "deep";
  if (h < 0) return "shallow";
  if (h < 1.5) return "sand";
  if (h > 34 * RELIEF) return h > 52 * RELIEF ? "snow" : "rock";
  return noise3(dir.x * 40, dir.y * 40, dir.z * 40) > 0.25 ? "forest" : "grass";
}

export const BIOME_COLOURS: Record<Biome, string> = {
  deep: "#2f7fd1",
  shallow: "#5fb6ea",
  sand: "#f0dfaa",
  grass: "#8fd17a",
  forest: "#5faf5a",
  rock: "#a89f94",
  snow: "#fbfdff",
};

/** Share of the surface above sea level (sampled on a Fibonacci sphere). */
export function landFraction(samples: number): number {
  let land = 0;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < samples; i++) {
    const y = 1 - (2 * (i + 0.5)) / samples;
    const r = Math.sqrt(1 - y * y);
    const dir = new THREE.Vector3(Math.cos(golden * i) * r, y, Math.sin(golden * i) * r);
    if (elevationAt(dir) > SEA_LEVEL_M) land++;
  }
  return land / samples;
}
