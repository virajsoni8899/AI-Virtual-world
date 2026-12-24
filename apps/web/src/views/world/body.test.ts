import { describe, expect, it } from "vitest";
import { personGeometry } from "./body";
import { BONES, HEIGHT_M } from "./rig";

describe("the body mesh", () => {
  const [near, far] = [personGeometry(true), personGeometry(false)];

  it("is as tall as a person, stands on the ground and is the same on both sides", () => {
    for (const g of [near, far]) {
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(min.y).toBeCloseTo(0, 2);
      expect(max.y).toBeGreaterThan(HEIGHT_M - 0.02);
      expect(max.y).toBeLessThan(HEIGHT_M + 0.07); // hair and cap
      expect(max.x).toBeCloseTo(-min.x, 1);
    }
  });

  it("is light enough for a crowd, and much lighter far away", () => {
    const size = (g: typeof near) => g.index!.count / 3;
    expect(size(near)).toBeLessThan(6000);
    expect(size(far)).toBeLessThan(size(near) / 2.5);
  });

  it("holds every point by real bones, with sound numbers", () => {
    const skin = near.attributes.skin;
    for (let i = 0; i < skin.count; i++) {
      expect(BONES[skin.getX(i)]).toBeDefined();
      expect(BONES[skin.getY(i)]).toBeDefined();
      expect(skin.getZ(i)).toBeGreaterThanOrEqual(0);
      expect(skin.getZ(i)).toBeLessThanOrEqual(1);
    }
    for (const name of ["position", "normal"])
      expect([...near.attributes[name].array].every(Number.isFinite)).toBe(true);
  });
});
