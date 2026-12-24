import { describe, expect, it } from "vitest";
import type { AgentView } from "../../store/world";
import { walkPose } from "./appearance";
import { BASE_HEIGHT_M, HAIR_PARTS, growCapacity, partTransforms } from "./rig";

const agent = (over: Partial<AgentView> = {}): AgentView => ({
  id: "agt_1",
  name: "Wren",
  x: 10,
  z: -5,
  place: null,
  activity: "idle",
  path: [],
  startedAt: 0,
  etaS: 0,
  speech: null,
  emote: null,
  lastSaid: [],
  ...over,
});

describe("partTransforms", () => {
  const still = walkPose(0, 0);

  it("has anime proportions: about four heads tall", () => {
    const t = partTransforms(agent(), still, 0, 1, "short");
    const head = t.head!;
    const headDiameter = head.scale[1];
    expect(BASE_HEIGHT_M / headDiameter).toBeGreaterThan(3.6);
    expect(BASE_HEIGHT_M / headDiameter).toBeLessThan(4.4);
    expect(head.pos[1] + headDiameter / 2).toBeCloseTo(BASE_HEIGHT_M, 1);
  });

  it("stands where the agent is", () => {
    const t = partTransforms(agent(), still, 0, 1, "short");
    expect(t.torso!.pos[0]).toBeCloseTo(10);
    expect(t.torso!.pos[2]).toBeCloseTo(-5);
  });

  it("swings the legs in opposition while walking", () => {
    const t = partTransforms(agent({ activity: "walking" }), walkPose(Math.PI / 2, 1), 0, 1, "short");
    expect(t.thighL!.rotX).toBeCloseTo(-t.thighR!.rotX);
    expect(Math.abs(t.thighL!.rotX)).toBeGreaterThan(0.3);
  });

  it("sitting lowers the hips by about 0.45 m", () => {
    const standing = partTransforms(agent(), still, 0, 1, "short");
    const sitting = partTransforms(agent({ activity: "sitting" }), still, 0, 1, "short");
    expect(standing.hips!.pos[1] - sitting.hips!.pos[1]).toBeCloseTo(0.45, 1);
  });

  it("shows exactly one hairstyle", () => {
    const t = partTransforms(agent(), still, 0, 1, "twin");
    const shown = HAIR_PARTS.filter((p) => t[p] !== null);
    expect(shown).toEqual(["hairTwin"]);
  });

  it("turns with the heading", () => {
    const a = partTransforms(agent({ x: 0, z: 0 }), still, 0, 1, "short");
    const b = partTransforms(agent({ x: 0, z: 0 }), still, Math.PI / 2, 1, "short");
    // the eyes sit in front of the face: +z at heading 0, +x at heading 90°
    expect(a.eyes!.pos[2]).toBeGreaterThan(0.05);
    expect(b.eyes!.pos[0]).toBeGreaterThan(0.05);
  });

  it("scales with the agent's height", () => {
    const tall = partTransforms(agent(), still, 0, 1.08, "short");
    expect(tall.head!.pos[1]).toBeGreaterThan(partTransforms(agent(), still, 0, 1, "short").head!.pos[1]);
  });
});

describe("growCapacity", () => {
  it("packCrowd hides unused instances", () => {
    expect(growCapacity(0, 32)).toBe(32);
    expect(growCapacity(50, 32)).toBe(64); // grows in powers of two
    expect(growCapacity(3, 64)).toBe(64); // never shrinks: unused slots are hidden, not removed
  });
});
