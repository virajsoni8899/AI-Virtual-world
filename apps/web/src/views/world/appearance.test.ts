import { describe, expect, it } from "vitest";
import { appearanceFor, facing } from "./appearance";

describe("appearanceFor", () => {
  it("is stable for the same agent id", () => {
    expect(appearanceFor("agt_01ABC")).toEqual(appearanceFor("agt_01ABC"));
  });

  it("puts police in uniform but keeps their face", () => {
    const [plain, police] = [appearanceFor("agt_1"), appearanceFor("agt_1", "police")];
    expect(police.shirt).toBe(police.pants);
    expect(police.shirt).not.toBe(plain.shirt);
    expect(police.top).toBe("uniform");
    const clothes = { shirt: "", pants: "", shoes: "", top: "", bottom: "" };
    expect({ ...police, ...clothes }).toEqual({ ...plain, ...clothes });
  });

  it("varies across agents", () => {
    const looks = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(appearanceFor(`agt_${i}`))));
    expect(looks.size).toBeGreaterThan(30);
  });

  it("keeps heights human", () => {
    for (let i = 0; i < 100; i++) {
      const h = appearanceFor(`agt_${i}`).height;
      expect(h).toBeGreaterThanOrEqual(0.92);
      expect(h).toBeLessThanOrEqual(1.08);
    }
  });
});

describe("facing", () => {
  it("points along the direction of travel", () => {
    expect(facing(0, 1)).toBeCloseTo(0); // +z
    expect(facing(1, 0)).toBeCloseTo(Math.PI / 2); // +x
    expect(facing(0, -1)).toBeCloseTo(Math.PI);
  });
});
