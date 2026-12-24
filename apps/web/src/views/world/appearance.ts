/** Deterministic looks and animation maths for agent avatars. */

const SKIN = ["#f1c7a5", "#e0ac83", "#c68a5e", "#a86b43", "#7d4b2a", "#5a3520", "#f6d5bd", "#d9a07a"];
const HAIR = [
  "#1c1715",
  "#2e211b",
  "#4a3022",
  "#6b4429",
  "#8f5f35",
  "#7a3420",
  "#c39a5e",
  "#dcc08a",
  "#8d8a88",
  "#24242e",
];
const SHIRT = [
  "#b5533c",
  "#2f7f78",
  "#2b4456",
  "#d1a94e",
  "#c9835a",
  "#4a7597",
  "#76507f",
  "#ece8e0",
  "#4a6446",
  "#9c3f41",
  "#24364f",
  "#c98a9c",
  "#6c757d",
  "#33689a",
];
const PANTS = ["#26293a", "#2f3f5c", "#4a4e60", "#2b2d3a", "#6d6a55", "#3b4f6d", "#5e503f", "#a39a85"];
const SHOES = ["#1a1a1c", "#e9e6e0", "#6f4e37", "#3a3d42", "#8a2f2a"];
export const HAIR_STYLES = ["short", "long", "bun", "twin", "spiky"] as const;
/** What people wear, in the order the shader knows them. */
export const TOPS = ["tee", "sweater", "jacket", "uniform"] as const;
export const BOTTOMS = ["trousers", "shorts", "skirt"] as const;
const EYES = ["#3a2417", "#3f6485", "#4c6b45", "#5e3a1e", "#6b5a35", "#2a1c14"];

export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: (typeof HAIR_STYLES)[number];
  shirt: string;
  top: (typeof TOPS)[number];
  bottom: (typeof BOTTOMS)[number];
  /** A light shirt under an open jacket, rather than a dark one. */
  lightInner: boolean;
  pants: string;
  shoes: string;
  eyes: string;
  height: number; // scale, 1 = 1.76 m
  build: number; // shoulder width scale
}

function hash(s: string): number {
  // FNV-1a, then a xorshift mix so neighbouring ids look different
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

function pick<T>(list: readonly T[], seed: number, salt: number): T {
  return list[hash(`${seed}:${salt}`) % list.length];
}

/** What a role wears instead of everyday clothes. */
const UNIFORM: Record<string, Pick<Appearance, "shirt" | "pants" | "shoes" | "top" | "bottom">> = {
  police: { shirt: "#1f3566", pants: "#1f3566", shoes: "#111111", top: "uniform", bottom: "trousers" },
};

const known = new Map<string, Appearance>();

export function appearanceFor(id: string, role?: string): Appearance {
  const key = `${id} ${role ?? ""}`;
  let look = known.get(key);
  if (!look) known.set(key, (look = choose(id, role)));
  return look;
}

function choose(id: string, role?: string): Appearance {
  const seed = hash(id);
  return {
    skin: pick(SKIN, seed, 1),
    hair: pick(HAIR, seed, 2),
    hairStyle: pick(HAIR_STYLES, seed, 3),
    shirt: pick(SHIRT, seed, 4),
    top: pick(["tee", "sweater", "jacket"], seed, 10),
    bottom: pick(["trousers", "trousers", "trousers", "shorts", "skirt"], seed, 11),
    lightInner: hash(`${seed}:12`) % 2 === 0,
    pants: pick(PANTS, seed, 5),
    shoes: pick(SHOES, seed, 6),
    eyes: pick(EYES, seed, 9),
    height: 0.92 + ((hash(`${seed}:7`) % 1000) / 1000) * 0.16,
    build: 0.92 + ((hash(`${seed}:8`) % 1000) / 1000) * 0.16,
    ...(role ? UNIFORM[role] : undefined),
  };
}

/** Y rotation that makes a model facing +z look along (dx, dz). */
export function facing(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}
