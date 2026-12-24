import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BONES, HEAD, HEIGHT_M, type Joints, footDrop, growCapacity, poseFor, setBones } from "./rig";

/** Where a point of the standing body ends up in a pose. */
function moved(pose: Joints, bone: (typeof BONES)[number], at: [number, number, number]): THREE.Vector3 {
  const rows = new Float32Array(BONES.length * 12);
  setBones(pose, rows, 0);
  const o = BONES.indexOf(bone) * 12;
  const [x, y, z] = at;
  const row = (k: number) => rows[o + k] * x + rows[o + k + 1] * y + rows[o + k + 2] * z + rows[o + k + 3];
  return new THREE.Vector3(row(0), row(4), row(8));
}
const stand = poseFor("idle", 0, 0, 0, {});
const ANKLE: [number, number, number] = [0.09, 0.09, 0];
const HAND: [number, number, number] = [0.235, 0.82, 0];

describe("the body", () => {
  it("has natural proportions: seven to eight heads tall", () => {
    const heads = HEIGHT_M / HEAD.height;
    expect(heads).toBeGreaterThan(6.8);
    expect(heads).toBeLessThan(8);
  });

  it("stands upright with both feet on the ground", () => {
    expect(moved(stand, "shinR", ANKLE).y).toBeCloseTo(0.09, 1);
    expect(moved(stand, "head", [0, HEIGHT_M, 0]).y).toBeCloseTo(HEIGHT_M, 1);
  });

  it("swings the legs in opposition while walking", () => {
    const p = poseFor("walking", Math.PI / 2, 1, 0, {});
    expect(Math.sign(p.thighL)).toBe(-Math.sign(p.thighR));
    expect(Math.abs(p.thighL - p.thighR)).toBeGreaterThan(0.6);
  });

  it("never bends a knee or an elbow the wrong way", () => {
    for (let i = 0; i < 60; i++)
      for (const a of ["walking", "idle", "sitting", "playing", "reading", "eating", "working"] as const) {
        const p = poseFor(a, i * 0.21, 1, i * 0.37, { talking: i % 2 === 0 });
        expect(Math.min(p.shinL, p.shinR)).toBeGreaterThanOrEqual(0);
        expect(Math.max(p.foreL, p.foreR)).toBeLessThanOrEqual(0);
      }
  });

  it("keeps a foot on the ground through the whole step, and none below it", () => {
    for (let i = 0; i < 40; i++) {
      const p = poseFor("walking", (i / 40) * Math.PI * 2, 1, 0, {});
      const low = Math.min(moved(p, "shinL", [-0.09, 0.09, 0]).y, moved(p, "shinR", ANKLE).y);
      expect(low).toBeGreaterThan(0.05);
      expect(low).toBeLessThan(0.13);
    }
  });

  it("sits with level thighs and feet at the ground", () => {
    const p = poseFor("sitting", 0, 0, 0, {});
    expect(moved(p, "hips", [0, 0.93, 0]).y).toBeLessThan(0.6);
    expect(moved(p, "shinR", [0.09, 0.5, 0]).z).toBeGreaterThan(0.3); // knees in front
    expect(moved(p, "shinR", ANKLE).y).toBeLessThan(0.16);
  });

  it("waves with a hand above the shoulder", () => {
    const p = poseFor("idle", 0, 0, 0.4, { emote: "wave" });
    expect(moved(p, "foreR", HAND).y).toBeGreaterThan(1.5);
  });

  it("moves the hands while talking", () => {
    const [a, b] = [0, 0.9].map((t) => moved(poseFor("idle", 0, 0, t, { talking: true }), "foreR", HAND));
    expect(a.distanceTo(b)).toBeGreaterThan(0.02);
  });

  it("measures how far a bent leg reaches", () => {
    expect(footDrop(0, 0)).toBeGreaterThan(footDrop(-0.5, 0.6));
  });
});

describe("growCapacity", () => {
  it("grows in powers of two and never shrinks", () => {
    expect(growCapacity(0, 32)).toBe(32);
    expect(growCapacity(50, 32)).toBe(64);
    expect(growCapacity(3, 64)).toBe(64);
  });
});
