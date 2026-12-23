import { describe, expect, it } from "vitest";
import type { AgentView, CityMap } from "../../store/world";
import { fadeTarget, labelLevel, visibleTags } from "./labels";

const agent = (id: string, x: number, z: number, over: Partial<AgentView> = {}): AgentView => ({
  id, name: id, x, z, place: null, activity: "idle", path: [], startedAt: 0, etaS: 0,
  speech: null, emote: null, lastSaid: [], ...over,
});

describe("visibleTags", () => {
  const crowd = Array.from({ length: 30 }, (_, i) => agent(`a${i}`, i * 2, 0));
  const centre = { x: 0, z: 0 };

  it("always shows the selected and the talking agents", () => {
    const talking = agent("talker", 50, 50, { speech: { text: "hi", to: null, until: 5000 } });
    const tags = visibleTags([...crowd, talking], { selected: "a29", nowMs: 1000, viewWidthM: 120, center: centre });
    expect(tags).toContain("a29");
    expect(tags).toContain("talker");
    expect(tags).toHaveLength(2); // zoomed out: nobody else
  });

  it("shows nearby name tags only when zoomed in, capped at 15 nearest the centre", () => {
    const tags = visibleTags(crowd, { selected: null, nowMs: 0, viewWidthM: 40, center: centre });
    expect(tags).toHaveLength(15);
    expect(tags).toContain("a0");
    expect(tags).not.toContain("a29");
  });

  it("stops showing expired speech", () => {
    const done = agent("done", 0, 0, { speech: { text: "bye", to: null, until: 500 } });
    expect(visibleTags([done], { selected: null, nowMs: 1000, viewWidthM: 120, center: centre })).toEqual([]);
  });
});

describe("labelLevel", () => {
  it("names people, places, areas, then cities as you rise", () => {
    expect(labelLevel(40)).toBe("street");
    expect(labelLevel(210)).toBe("places");
    expect(labelLevel(500)).toBe("zones");
    expect(labelLevel(5000)).toBe("planet");
  });
});

describe("fadeTarget", () => {
  const map = {
    version: 1, size_m: 120, nodes: [], edges: [], objects: [],
    places: [{ id: "loc:cafe", name: "Café", description: "", anchor: "n", indoor: true }],
    buildings: [{ id: "bld:cafe", place: "loc:cafe", x: 0, z: 0, w: 10, d: 10, h: 6 }],
  } as CityMap;

  it("is the building the selected agent is inside", () => {
    const agents = { a: agent("a", 0, 0, { place: "loc:cafe" }) };
    expect(fadeTarget(map, agents, "a")).toBe("bld:cafe");
  });

  it("fade target clears when selection disappears", () => {
    const agents = { a: agent("a", 0, 0, { place: "loc:cafe" }) };
    expect(fadeTarget(map, agents, null)).toBeNull();
    expect(fadeTarget(map, {}, "a")).toBeNull(); // selected agent left the world
    expect(fadeTarget(map, { a: agent("a", 0, 0, { place: null }) }, "a")).toBeNull();
  });
});
