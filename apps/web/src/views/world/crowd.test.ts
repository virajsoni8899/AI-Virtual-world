import { describe, expect, it } from "vitest";
import type { AgentView, CityMap } from "../../store/world";
import { atTheDoor } from "./crowd";

const hall = {
  id: "b",
  place: "loc:hall",
  x: 60,
  z: 0,
  w: 18,
  d: 14,
  h: 8,
  front: "s",
} as CityMap["buildings"][number];
const agent = (id: string, more: Partial<AgentView> = {}) =>
  ({ id, name: id, x: 60, z: 0, place: "loc:hall", activity: "idle", path: [], ...more }) as AgentView;
const inHall = (a: AgentView) => (a.place === "loc:hall" ? hall : undefined);

describe("people who are inside a building", () => {
  it("are shown outside its front, apart from each other", () => {
    const spots = [...atTheDoor([agent("a"), agent("b"), agent("c")], inHall).values()];
    expect(spots).toHaveLength(3);
    for (const s of spots) {
      expect(s.z).toBeGreaterThan(hall.z + hall.d / 2 + 0.5);
      expect(Math.abs(s.x - hall.x)).toBeLessThan(hall.w / 2);
      for (const o of spots) if (o !== s) expect(Math.hypot(o.x - s.x, o.z - s.z)).toBeGreaterThan(1);
    }
  });

  it("face each other in company, and the street when alone", () => {
    const [a, b] = [...atTheDoor([agent("a"), agent("b")], inHall).values()];
    const ahead = { x: a.x + Math.sin(a.heading) * 0.5, z: a.z + Math.cos(a.heading) * 0.5 };
    expect(Math.hypot(ahead.x - b.x, ahead.z - b.z)).toBeLessThan(Math.hypot(a.x - b.x, a.z - b.z));
    expect(atTheDoor([agent("a")], inHall).get("a")!.heading).toBeCloseTo(0);
  });

  it("stay out of sight only while asleep; people outdoors are left alone", () => {
    const spots = atTheDoor([agent("a", { activity: "sleeping" }), agent("b", { place: null })], inHall);
    expect(spots.size).toBe(0);
  });
});
