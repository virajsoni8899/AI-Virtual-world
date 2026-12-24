/** Deterministic looks and animation maths for agent avatars. */

const SKIN = ["#f1c7a5", "#e0ac83", "#c68a5e", "#a86b43", "#7d4b2a", "#5a3520", "#f6d5bd", "#d9a07a"];
const HAIR = [
  "#2b2140",
  "#5b3a29",
  "#a0703f",
  "#f2c46d",
  "#8a4fff",
  "#ff8fb8",
  "#4fa8f5",
  "#2d6a4f",
  "#e0e0f0",
  "#ff7a59",
];
const SHIRT = [
  "#e76f51",
  "#2a9d8f",
  "#264653",
  "#e9c46a",
  "#f4a261",
  "#457b9d",
  "#8d5a97",
  "#ffffff",
  "#3a5a40",
  "#bc4749",
  "#1d3557",
  "#ff99c8",
  "#6c757d",
  "#0077b6",
];
const PANTS = ["#22223b", "#3d405b", "#4a4e69", "#2b2d42", "#6b705c", "#1b263b", "#5e503f", "#a5a58d"];
const SHOES = ["#111111", "#f8f9fa", "#6f4e37", "#343a40", "#9d0208"];
export const HAIR_STYLES = ["short", "long", "bun", "twin", "spiky"] as const;
const EYES = ["#3b2a5c", "#2b5d8c", "#3f7d4f", "#7a3e1f", "#5b2a6e", "#1f2a44"];

export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: (typeof HAIR_STYLES)[number];
  shirt: string;
  pants: string;
  shoes: string;
  eyes: string;
  height: number; // scale, 1 = 1.75 m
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
const UNIFORM: Record<string, Pick<Appearance, "shirt" | "pants" | "shoes">> = {
  police: { shirt: "#1f3f8f", pants: "#1f3f8f", shoes: "#111111" },
};

export function appearanceFor(id: string, role?: string): Appearance {
  const seed = hash(id);
  return {
    skin: pick(SKIN, seed, 1),
    hair: pick(HAIR, seed, 2),
    hairStyle: pick(HAIR_STYLES, seed, 3),
    shirt: pick(SHIRT, seed, 4),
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

export interface Pose {
  leftThigh: number;
  rightThigh: number;
  leftShin: number;
  rightShin: number;
  leftArm: number;
  rightArm: number;
  bob: number;
}

/** Walk cycle at `phase` (radians); `amount` 0 = standing, 1 = full stride. */
export function walkPose(phase: number, amount: number): Pose {
  if (amount <= 0) {
    return { leftThigh: 0, rightThigh: 0, leftShin: 0, rightShin: 0, leftArm: 0, rightArm: 0, bob: 0 };
  }
  const s = Math.sin(phase);
  const thigh = 0.55 * s * amount;
  return {
    leftThigh: thigh,
    rightThigh: -thigh,
    // knees bend on the back swing
    leftShin: Math.max(0, -Math.sin(phase - 0.6)) * 0.9 * amount,
    rightShin: Math.max(0, Math.sin(phase - 0.6)) * 0.9 * amount,
    leftArm: -thigh * 0.8,
    rightArm: thigh * 0.8,
    bob: Math.abs(Math.cos(phase)) * 0.045 * amount,
  };
}
