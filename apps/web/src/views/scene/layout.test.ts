import { describe, expect, it } from "vitest";
import type { CityMap } from "../../store/world";
import { ROAD_W, buildLayout } from "./layout";

const map: CityMap = {
  version: 1,
  size_m: 120,
  nodes: [
    { id: "node:st_0_0", x: 0, z: 0 },
    { id: "node:st_20_0", x: 20, z: 0 },
    { id: "node:st_20_20", x: 20, z: 20 },
    { id: "node:cafe_in", x: 30, z: 30 },
  ],
  edges: [
    ["node:st_0_0", "node:st_20_0"],
    ["node:st_20_0", "node:st_20_20"],
    ["node:st_20_20", "node:cafe_in"],
  ],
  places: [],
  buildings: [{ id: "bld:cafe", place: null, x: 30, z: 10, w: 16, d: 16, h: 6 }],
  objects: [],
};

describe("buildLayout", () => {
  const layout = buildLayout(map);

  it("turns street-to-street edges into roads and the rest into footpaths", () => {
    expect(layout.roads).toHaveLength(2);
    expect(layout.paths).toHaveLength(1);
  });

  it("adds an intersection square at every street node", () => {
    expect(layout.intersections.map((i) => i.id).sort()).toEqual([
      "node:st_0_0",
      "node:st_20_0",
      "node:st_20_20",
    ]);
  });

  it("keeps lamps on the sidewalk, never in the road", () => {
    expect(layout.lamps.length).toBeGreaterThan(0);
    for (const l of layout.lamps) {
      const onHorizontalRoad = Math.abs(l.z) < ROAD_W / 2 && l.x > 0 && l.x < 20;
      const onVerticalRoad = Math.abs(l.x - 20) < ROAD_W / 2 && l.z > 0 && l.z < 20;
      expect(onHorizontalRoad || onVerticalRoad).toBe(false);
    }
  });

  it("clamps building footprints to fit inside a block", () => {
    const b = layout.buildings[0];
    expect(b.w).toBeLessThanOrEqual(20 - ROAD_W - 3);
    expect(b.d).toBeLessThanOrEqual(20 - ROAD_W - 3);
  });

  it("places street trees away from buildings", () => {
    for (const t of layout.trees) {
      const b = layout.buildings[0];
      const inside = Math.abs(t.x - b.x) < b.w / 2 && Math.abs(t.z - b.z) < b.d / 2;
      expect(inside).toBe(false);
    }
  });
});
