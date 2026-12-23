import { describe, expect, it } from "vitest";
import cityJson from "../../../../../world/city.json";
import type { CityMap } from "../../store/world";
import { ROAD_W, buildLayout } from "./layout";

const map = cityJson as unknown as CityMap;
const layout = buildLayout(map);

const onRoad = (x: number, z: number) =>
  layout.roads.some((r) => {
    const ax = Math.cos(-r.angle);
    const az = Math.sin(-r.angle);
    const along = (x - r.x) * ax + (z - r.z) * az;
    const across = -(x - r.x) * az + (z - r.z) * ax;
    return Math.abs(along) < r.length / 2 && Math.abs(across) < ROAD_W / 2;
  });

/** Distance from a point to the nearest line people walk along. */
function toWalkway(x: number, z: number): number {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  let best = Infinity;
  for (const [a, b] of map.edges) {
    const p = nodes.get(a)!;
    const q = nodes.get(b)!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(p.x + dx * t - x, p.z + dz * t - z));
  }
  return best;
}

describe("buildLayout", () => {
  it("draws the streets from the road network, not from where people walk", () => {
    expect(layout.roads).toHaveLength(map.roads!.edges.length);
    expect(layout.intersections).toHaveLength(map.roads!.nodes.length);
    expect(layout.crossings).toHaveLength(map.roads!.crossings.length);
  });

  it("draws a garden path to every front door, and none inside buildings", () => {
    expect(layout.paths.length).toBeGreaterThanOrEqual(map.buildings.length);
    expect(layout.paths.some((p) => p.id.includes("_in"))).toBe(false);
  });

  it("keeps lamps and trees out of roads, buildings and people's way", () => {
    expect(layout.lamps.length).toBeGreaterThan(100);
    expect(layout.trees.length).toBeGreaterThan(200);
    for (const s of [...layout.lamps, ...layout.trees]) {
      const at = `${s.x},${s.z}`;
      expect(onRoad(s.x, s.z), at).toBe(false);
      expect(toWalkway(s.x, s.z), at).toBeGreaterThan(0.85);
      const inside = layout.buildings.some((b) => Math.abs(s.x - b.x) < b.w / 2 && Math.abs(s.z - b.z) < b.d / 2);
      expect(inside, at).toBe(false);
    }
  });

  it("copes with a map that has no streets", () => {
    const bare = buildLayout({ ...map, roads: undefined });
    expect(bare.roads).toHaveLength(0);
  });

  it("leaves the trees where they are when a block is added", () => {
    const smaller = { ...map, blocks: map.blocks!.filter(([i, j]) => !(i === 6 && j === 6)) };
    const now = new Set(layout.trees.map((t) => `${t.x},${t.z},${t.seed}`));
    const before = buildLayout(smaller).trees;
    expect(before.length).toBeLessThan(layout.trees.length);
    for (const t of before) expect(now.has(`${t.x},${t.z},${t.seed}`)).toBe(true);
  });
});
