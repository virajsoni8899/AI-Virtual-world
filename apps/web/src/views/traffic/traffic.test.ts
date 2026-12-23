import { describe, expect, it } from "vitest";
import cityJson from "../../../../../world/city.json";
import type { CityMap } from "../../store/world";
import { Traffic } from "./traffic";

const map = cityJson as unknown as CityMap;
const roads = map.roads!;
const nodes = new Map(roads.nodes.map((n) => [n.id, n]));

/** Distance from a point to the nearest street centre line. */
function offRoad(x: number, z: number): number {
  let best = Infinity;
  for (const [a, b] of roads.edges) {
    const p = nodes.get(a)!;
    const q = nodes.get(b)!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(p.x + dx * t - x, p.z + dz * t - z));
  }
  return best;
}

describe("Traffic", () => {
  it("drives every car around, on the road, without touching another car", () => {
    const t = new Traffic(roads, 45, 1);
    const travelled = t.cars.map(() => 0);
    let closest = Infinity;
    for (let i = 0; i < 3 * 60 * 20; i++) {
      const before = t.cars.map((c) => [c.x, c.z]);
      t.step(0.05, []);
      t.cars.forEach((c, k) => {
        const d = Math.hypot(c.x - before[k][0], c.z - before[k][1]);
        travelled[k] += d;
        expect(d).toBeLessThan(1); // smooth: no jumps between lanes
      });
      if (i % 4) continue;
      for (let a = 0; a < t.cars.length; a++) {
        const c = t.cars[a];
        expect(offRoad(c.x, c.z)).toBeLessThan(roads.width / 2 - 0.7);
        for (let b = a + 1; b < t.cars.length; b++) {
          closest = Math.min(closest, Math.hypot(c.x - t.cars[b].x, c.z - t.cars[b].z));
        }
      }
    }
    expect(closest).toBeGreaterThan(2.8); // passing cars are 3.5 m apart
    expect(Math.min(...travelled)).toBeGreaterThan(300); // nobody is stuck
  }, 30_000); // three simulated minutes: slow when the whole suite shares the CPU

  it("keeps to the right-hand lane", () => {
    const t = new Traffic(roads, 20, 3);
    for (const c of t.cars) {
      const a = nodes.get(c.from)!;
      const b = nodes.get(c.to)!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const u = [(b.x - a.x) / len, (b.z - a.z) / len];
      const right = -(c.x - a.x) * u[1] + (c.z - a.z) * u[0];
      expect(right).toBeCloseTo(roads.width / 4);
    }
  });

  it("stops for someone on a crossing and drives on afterwards", () => {
    const t = new Traffic(roads, 1, 5);
    const car = t.cars[0];
    const b = nodes.get(car.to)!;
    const a = nodes.get(car.from)!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const u = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const mid = { x: b.x - u.x * 5, z: b.z - u.z * 5, walking: true };
    for (let i = 0; i < 400; i++) t.step(0.05, [mid]);
    expect(car.v).toBe(0);
    const gap = (mid.x - car.x) * u.x + (mid.z - car.z) * u.z;
    expect(gap).toBeGreaterThan(3); // its nose is short of the zebra
    expect(gap).toBeLessThan(9);
    const at = { x: car.x, z: car.z };
    for (let i = 0; i < 100; i++) t.step(0.05, []);
    expect(Math.hypot(car.x - at.x, car.z - at.z)).toBeGreaterThan(8);
  });

  it("does nothing on a map without streets", () => {
    const t = new Traffic({ width: 7, pavement: 3, nodes: [], edges: [], crossings: [] }, 10, 1);
    t.step(0.05, []);
    expect(t.cars).toHaveLength(0);
  });
});
