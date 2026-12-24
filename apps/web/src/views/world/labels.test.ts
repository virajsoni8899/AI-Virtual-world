import { describe, expect, it } from "vitest";
import type { AgentView, CityMap } from "../../store/world";
import { labelLevel, nearestPlaces, spread, visibleTags } from "./labels";

const agent = (id: string, x: number, z: number, over: Partial<AgentView> = {}): AgentView => ({
  id,
  name: id,
  x,
  z,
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

describe("visibleTags", () => {
  const crowd = Array.from({ length: 30 }, (_, i) => agent(`a${i}`, i * 2, 0));
  const center = { x: 0, z: 0 };

  it("always shows the selected and the talking agents, then those nearest, 15 at most", () => {
    const talking = agent("talker", 500, 50, { speech: { text: "hi", to: null, until: 5000 } });
    const tags = visibleTags([...crowd, talking], { selected: "a29", nowMs: 1000, center });
    expect(tags).toHaveLength(15);
    expect(tags).toEqual(expect.arrayContaining(["a29", "talker", "a0", "a12"]));
    expect(tags).not.toContain("a13");
  });

  it("does not favour an agent whose speech has ended", () => {
    const done = agent("done", 900, 0, { speech: { text: "bye", to: null, until: 500 } });
    expect(visibleTags([...crowd, done], { selected: null, nowMs: 1000, center })).not.toContain("done");
  });
});

describe("nearestPlaces", () => {
  it("names the places closest to the middle of the view", () => {
    const map = {
      nodes: Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, x: i * 10, z: 0 })),
      places: Array.from({ length: 20 }, (_, i) => ({
        id: `p${i}`,
        name: "",
        description: "",
        anchor: `n${i}`,
        indoor: false,
      })),
    } as unknown as CityMap;
    expect(nearestPlaces(map, { x: 100, z: 0 }, 3)).toEqual(["p10", "p11", "p9"]);
  });
});

describe("labelLevel", () => {
  it("names places close by, areas from higher up, then the places of the planet", () => {
    expect([30, 100, 200, 300, 2000].map(labelLevel)).toEqual(["street", "places", "city", "zones", "planet"]);
  });
});

describe("spread", () => {
  const box = (x: number, y: number, w = 80, h = 24) => ({ x, y, w, h });

  it("moves tags up until none covers another", () => {
    const boxes = [box(100, 200), box(104, 198, 220, 110), box(96, 201), box(400, 200)];
    const ys = spread(boxes);
    expect(ys[3]).toBe(200); // nobody near: stays
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < i; j++) {
        const [top, low] = ys[i] < ys[j] ? [i, j] : [j, i];
        expect(ys[top]).toBeLessThanOrEqual(ys[low] - boxes[low].h);
      }
  });

  it("never moves a tag down", () => {
    const boxes = [box(0, 50), box(10, 60), box(20, 55)];
    spread(boxes).forEach((y, i) => expect(y).toBeLessThanOrEqual(boxes[i].y));
  });
});
