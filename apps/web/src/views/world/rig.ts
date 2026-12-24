/** The skeleton of a person as plain maths: what every joint does, and where that puts each bone.
 * The body in `body.ts` stands upright, facing +z, arms down; bones move it from there. */
import * as THREE from "three";
import type { Activity } from "../../store/world";

export const HEIGHT_M = 1.755;
/** People are drawn a little larger than life so that they read well from above. */
export const DISPLAY_SCALE = 1.14;
export const HEAD = { height: 0.243, y: 1.625 };
export const BONES = [
  "hips",
  "chest",
  "head",
  "armL",
  "armR",
  "foreL",
  "foreR",
  "thighL",
  "thighR",
  "shinL",
  "shinR",
] as const;
export type Bone = (typeof BONES)[number];

/** Angles in radians. Negative swings a limb forwards; knees bend positive, elbows negative. */
export interface Joints {
  thighL: number;
  thighR: number;
  shinL: number;
  shinR: number;
  armL: number;
  armR: number;
  foreL: number;
  foreR: number;
  /** Right forearm turned up towards the head. */
  raise: number;
  /** Arms away from the body. */
  outL: number;
  outR: number;
  lean: number;
  twist: number;
  nod: number;
  look: number;
  /** How far the hips move, in metres. */
  drop: number;
  sway: number;
}

const THIGH = 0.43;
const SHIN = 0.41;
/** How far below the hip the ankle is. */
export const footDrop = (thigh: number, shin: number) => THIGH * Math.cos(thigh) + SHIN * Math.cos(thigh + shin);

const SEATED: ReadonlySet<Activity> = new Set(["sitting", "reading", "eating", "relaxing", "sleeping"]);

/** `phase` and `amount` drive the walk (0 = standing); `t` is seconds, for small idle movements. */
export function poseFor(
  activity: Activity,
  phase: number,
  amount: number,
  t: number,
  { talking = false, emote = "" }: { talking?: boolean; emote?: string },
): Joints {
  const breath = Math.sin(t * 1.6);
  const slow = Math.sin(t * 0.37);
  const p: Joints = {
    thighL: 0,
    thighR: 0,
    shinL: 0.03,
    shinR: 0.03,
    armL: 0.03 + breath * 0.012,
    armR: 0.03 - breath * 0.012,
    foreL: -0.2,
    foreR: -0.24,
    raise: 0,
    outL: 0.07,
    outR: 0.07,
    lean: breath * 0.006,
    twist: slow * 0.05,
    nod: 0.02 + breath * 0.008,
    look: Math.sin(t * 0.29) * 0.28,
    drop: 0,
    sway: slow * 0.012,
  };
  if (activity === "playing") {
    // hopping about with loose arms
    const hop = Math.abs(Math.sin(t * 5));
    Object.assign(p, {
      thighL: -0.3 * hop,
      thighR: -0.12 * hop,
      shinL: 0.6 * hop,
      shinR: 0.3 * hop,
      armL: -0.7 - 0.5 * hop,
    });
    Object.assign(p, {
      armR: -0.4 + 0.6 * hop,
      foreL: -1,
      foreR: -0.9,
      outL: 0.45,
      outR: 0.45,
      lean: 0.12,
      drop: -hop * 0.09,
    });
  } else if (activity === "working") {
    const busy = Math.sin(t * 4.2);
    Object.assign(p, {
      armL: -0.55 + busy * 0.1,
      armR: -0.6 - busy * 0.14,
      foreL: -1,
      foreR: -1.05,
      lean: 0.1,
      nod: 0.28,
      look: slow * 0.15,
    });
  }
  if (SEATED.has(activity)) {
    Object.assign(p, {
      thighL: -1.5,
      thighR: -1.47,
      shinL: 1.46,
      shinR: 1.4,
      armL: -0.32,
      armR: -0.3,
      foreL: -0.85,
      foreR: -0.9,
    });
    p.outL = p.outR = 0.03;
    if (activity === "reading")
      Object.assign(p, { armL: -0.5, armR: -0.5, foreL: -1.35, foreR: -1.35, nod: 0.38, look: slow * 0.08 });
    if (activity === "eating")
      Object.assign(p, { armR: -0.7, foreR: -1.5 - 0.45 * Math.max(0, Math.sin(t * 1.9)), nod: 0.16 });
    if (activity === "relaxing") Object.assign(p, { lean: -0.16, thighL: -1.4, shinL: 1.1 });
    if (activity === "sleeping") Object.assign(p, { lean: 0.12, nod: 0.6, look: 0.12 });
  } else if (amount > 0) {
    // legs are straight as they take the weight and fold as they come through
    const s = Math.sin(phase);
    const fold = (a: number) => 0.06 + 0.95 * Math.pow(Math.max(0, Math.cos(a + 0.5)), 1.6);
    const on = (from: number, to: number) => from + (to - from) * amount;
    p.thighL = on(p.thighL, -0.4 * s - 0.05);
    p.thighR = on(p.thighR, 0.4 * s - 0.05);
    p.shinL = on(p.shinL, fold(phase));
    p.shinR = on(p.shinR, fold(phase + Math.PI));
    p.armL = on(p.armL, 0.42 * s);
    p.armR = on(p.armR, -0.42 * s);
    p.foreL = on(p.foreL, -0.36 - 0.18 * Math.max(0, -s));
    p.foreR = on(p.foreR, -0.36 - 0.18 * Math.max(0, s));
    p.lean = on(p.lean, 0.05);
    p.twist = on(p.twist, -0.13 * s);
    p.look = on(p.look, 0.05 * s);
    p.sway = on(p.sway, 0.018 * Math.cos(phase));
  }
  if (talking && amount < 0.4) {
    p.armR = -0.45 + 0.2 * Math.sin(t * 3.1);
    p.foreR = -1.25 + 0.35 * Math.sin(t * 4.3 + 1);
    p.outR = 0.16 + 0.1 * Math.sin(t * 2.3);
    p.foreL = Math.min(p.foreL, -0.7 + 0.25 * Math.sin(t * 2.7));
    p.nod = 0.03 + 0.07 * Math.sin(t * 3.7);
  }
  if (emote === "wave") Object.assign(p, { armR: -0.3, outR: 1.35, foreR: -0.1, raise: 1.5 + 0.35 * Math.sin(t * 8) });
  else if (emote === "cheer")
    Object.assign(p, { armL: -0.2, armR: -0.2, outL: 2.6, outR: 2.6, foreL: -0.4, foreR: -0.4, nod: -0.2 });
  else if (emote === "nod") p.nod = 0.12 + 0.2 * Math.sin(t * 8);
  else if (emote === "laugh")
    Object.assign(p, { nod: -0.18 + 0.05 * Math.sin(t * 14), lean: -0.06 + 0.03 * Math.sin(t * 14) });
  else if (emote === "shrug") Object.assign(p, { foreL: -1.5, foreR: -1.5, outL: 0.5, outR: 0.5, nod: 0.05 });

  // the hips ride at whatever height puts the lower foot on the ground
  const reach = Math.max(footDrop(p.thighL, p.shinL), footDrop(p.thighR, p.shinR));
  p.drop += SEATED.has(activity) ? 0.43 : THIGH + SHIN - reach;
  return p;
}

const JOINT: Record<Bone, { parent: Bone | null; at: [number, number, number] }> = {
  hips: { parent: null, at: [0, 0.93, 0] },
  chest: { parent: "hips", at: [0, 1.04, 0] },
  head: { parent: "chest", at: [0, 1.5, 0] },
  armL: { parent: "chest", at: [-0.19, 1.42, 0] },
  armR: { parent: "chest", at: [0.19, 1.42, 0] },
  foreL: { parent: "armL", at: [-0.222, 1.15, 0] },
  foreR: { parent: "armR", at: [0.222, 1.15, 0] },
  thighL: { parent: "hips", at: [-0.09, 0.93, 0] },
  thighR: { parent: "hips", at: [0.09, 0.93, 0] },
  shinL: { parent: "thighL", at: [-0.09, 0.5, 0] },
  shinR: { parent: "thighR", at: [0.09, 0.5, 0] },
};
const world = Object.fromEntries(BONES.map((b) => [b, new THREE.Matrix4()])) as Record<Bone, THREE.Matrix4>;
const euler = new THREE.Euler();
const step = new THREE.Matrix4();

/** Writes every bone as three rows of four numbers into `out`, starting at `from`. */
export function setBones(p: Joints, out: Float32Array, from: number): void {
  const turn: Record<Bone, [number, number, number]> = {
    hips: [0, -p.twist * 0.6, 0],
    chest: [p.lean, p.twist * 1.6, 0],
    head: [p.nod - p.lean, p.look - p.twist, 0],
    armL: [p.armL, 0, -p.outL],
    armR: [p.armR, 0, p.outR],
    foreL: [p.foreL, 0, 0],
    foreR: [p.foreR, 0, p.raise],
    thighL: [p.thighL, 0, 0],
    thighR: [p.thighR, 0, 0],
    shinL: [p.shinL, 0, 0],
    shinR: [p.shinR, 0, 0],
  };
  BONES.forEach((b, i) => {
    const { parent, at } = JOINT[b];
    const [x, y, z] = at;
    const m = world[b].makeRotationFromEuler(euler.set(...turn[b], "ZXY"));
    m.setPosition(x, y, z);
    m.multiply(step.makeTranslation(-x, -y, -z));
    if (parent) m.premultiply(world[parent]);
    else m.premultiply(step.makeTranslation(p.sway, -p.drop, 0));
    const e = m.elements;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[from + i * 12 + r * 4 + c] = e[c * 4 + r];
  });
}

/** Room for `count` people: powers of two, never shrinking. */
export function growCapacity(count: number, current: number): number {
  let cap = Math.max(current, 32);
  while (cap < count) cap *= 2;
  return cap;
}
