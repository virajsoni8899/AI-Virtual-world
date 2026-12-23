/** Anime character rig as plain maths: where each body part of one agent goes this frame.
 * Proportions are stylised: about four heads tall. The renderer copies these into instances. */
import type { AgentView } from "../../../store/world";
import type { Pose } from "../../scene/appearance";

export const BASE_HEIGHT_M = 1.6;
/** Characters are drawn larger than life (as in anime games) so they read well from above. */
export const DISPLAY_SCALE = 1.35;
export const HAIR_PARTS = ["hairShort", "hairLong", "hairBun", "hairTwin", "hairSpiky"] as const;
export type HairPart = (typeof HAIR_PARTS)[number];
export type HairStyle = "short" | "long" | "bun" | "twin" | "spiky";

export const BODY_PARTS = [
  "head",
  "eyes",
  "torso",
  "hips",
  "upperArmL",
  "upperArmR",
  "lowerArmL",
  "lowerArmR",
  "thighL",
  "thighR",
  "shinL",
  "shinR",
] as const;
export const PARTS = [...BODY_PARTS, ...HAIR_PARTS] as const;
export type Part = (typeof PARTS)[number];

export interface PartTransform {
  pos: [number, number, number];
  rotX: number; // tilt about the part's own x axis (applied before the heading)
  rotY: number; // heading
  scale: [number, number, number];
}

const HEAD_D = 0.4;
const HEAD_Y = 1.4;
const HIP_Y = 0.72;
const THIGH = 0.36;
const SHIN = 0.36;
const SHOULDER_Y = 1.17;
const UPPER_ARM = 0.26;
const LOWER_ARM = 0.24;
const SIT_DROP = 0.45;

const HAIR_FOR: Record<HairStyle, HairPart> = {
  short: "hairShort",
  long: "hairLong",
  bun: "hairBun",
  twin: "hairTwin",
  spiky: "hairSpiky",
};

/** Body-part transforms for one agent at world position (agent.x, agent.z). */
export function partTransforms(
  agent: Pick<AgentView, "x" | "z" | "activity">,
  pose: Pose,
  heading: number,
  height: number,
  hair: HairStyle,
): Record<Part, PartTransform | null> {
  const h = height;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const sitting = agent.activity === "sitting";
  const drop = sitting ? SIT_DROP : 0;
  const bob = sitting ? 0 : pose.bob;
  const lt = sitting ? -1.4 : pose.leftThigh;
  const rt = sitting ? -1.4 : pose.rightThigh;
  const ls = sitting ? 1.4 : pose.leftShin;
  const rs = sitting ? 1.4 : pose.rightShin;
  const la = sitting ? -0.3 : pose.leftArm;
  const ra = sitting ? -0.3 : pose.rightArm;

  // local (x, y, z) -> world, with y scaled by height, xz rotated by heading
  const place = (lx: number, ly: number, lz: number): [number, number, number] => {
    const x = lx * h;
    const z = lz * h;
    return [agent.x + x * cos + z * sin, ly * h, agent.z - x * sin + z * cos];
  };
  const part = (lx: number, ly: number, lz: number, rotX: number, sx: number, sy: number, sz: number) => ({
    pos: place(lx, ly, lz),
    rotX,
    rotY: heading,
    scale: [sx * h, sy * h, sz * h] as [number, number, number],
  });
  // a limb hanging from pivot (px, py, pz), tilted by angle a about x
  const limb = (px: number, py: number, pz: number, len: number, a: number, w: number) =>
    part(px, py - (len / 2) * Math.cos(a), pz - (len / 2) * Math.sin(a), a, w, len, w);
  const knee = (px: number, py: number, pz: number, a: number) =>
    [px, py - THIGH * Math.cos(a), pz - THIGH * Math.sin(a)] as const;
  const elbow = (px: number, py: number, pz: number, a: number) =>
    [px, py - UPPER_ARM * Math.cos(a), pz - UPPER_ARM * Math.sin(a)] as const;

  const hipY = HIP_Y - drop + bob;
  const kL = knee(-0.08, hipY, 0, lt);
  const kR = knee(0.08, hipY, 0, rt);
  const shoulderY = SHOULDER_Y - drop + bob;
  const eL = elbow(-0.21, shoulderY, 0, la);
  const eR = elbow(0.21, shoulderY, 0, ra);
  const headY = HEAD_Y - drop + bob;

  const out = {
    head: part(0, headY, 0, 0, HEAD_D, HEAD_D, HEAD_D),
    eyes: part(0, headY - 0.01, HEAD_D * 0.47, 0, 1, 1, 1),
    torso: part(0, (shoulderY + hipY) / 2 + 0.02, 0, 0, 0.3, shoulderY - hipY + 0.04, 0.2),
    hips: part(0, hipY, 0, 0, 0.3, 0.14, 0.2),
    upperArmL: limb(-0.21, shoulderY, 0, UPPER_ARM, la, 0.09),
    upperArmR: limb(0.21, shoulderY, 0, UPPER_ARM, ra, 0.09),
    lowerArmL: limb(eL[0], eL[1], eL[2], LOWER_ARM, la, 0.075),
    lowerArmR: limb(eR[0], eR[1], eR[2], LOWER_ARM, ra, 0.075),
    thighL: limb(-0.08, hipY, 0, THIGH, lt, 0.12),
    thighR: limb(0.08, hipY, 0, THIGH, rt, 0.12),
    shinL: limb(kL[0], kL[1], kL[2], SHIN, lt + ls, 0.1),
    shinR: limb(kR[0], kR[1], kR[2], SHIN, rt + rs, 0.1),
  } as Record<Part, PartTransform | null>;
  for (const p of HAIR_PARTS) out[p] = null;
  out[HAIR_FOR[hair]] = part(0, headY, 0, 0, HEAD_D, HEAD_D, HEAD_D);
  return out;
}

/** Instance buffer size for `count` agents: powers of two, never shrinking. */
export function growCapacity(count: number, current: number): number {
  let cap = Math.max(current, 32);
  while (cap < count) cap *= 2;
  return cap;
}
