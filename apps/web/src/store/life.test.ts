import { beforeEach, describe, expect, it } from "vitest";
import { useWorld, type CityMap } from "./world";

const NEEDS = { food: 40, energy: 70, fun: 60, social: 80 };
const agent = { id: "agt_1", name: "Sam", x: 0, z: 0, place: "loc:cafe", activity: "idle", needs: NEEDS, home: "home:1", role: "police" };
const map = {
  version: 1, size_m: 100, nodes: [], edges: [], buildings: [], objects: [],
  places: [{ id: "loc:cafe", name: "Café", description: "", anchor: "n", indoor: true }],
  homes: [{ id: "home:1", name: "House 1", anchor: "n" }],
} as CityMap;
const event = (seq: number, name: string, data: Record<string, unknown>) => ({
  type: "event", seq, at: "", event: name, data: { agent: "agt_1", ...data },
});
const sam = () => useWorld.getState().agents["agt_1"];
const newest = () => useWorld.getState().feed[0].text;

describe("residents' daily life in the viewer", () => {
  beforeEach(() => {
    useWorld.getState().reset();
    useWorld.getState().setMap(map);
    useWorld.getState().applySnapshot({ type: "snapshot", seq: 1, agents: [agent] });
  });

  it("shows needs, home and role from the snapshot, and an activity in progress", () => {
    expect(sam()).toMatchObject({ needs: NEEDS, home: "home:1", role: "police" });
    useWorld.getState().applySnapshot({ type: "snapshot", seq: 1, agents: [{ ...agent, activity: "eating" }] });
    expect(sam().activity).toBe("eating");
  });

  it("follows an activity from start to end", () => {
    useWorld.getState().applyEvent(event(2, "activity_started", { verb: "eat", place: "loc:cafe", eta_s: 20 }));
    expect(sam().activity).toBe("eating");
    expect(newest()).toBe("Sam is eating at Café");
    useWorld.getState().applyEvent(event(3, "activity_ended", { verb: "eat", place: "loc:cafe", reason: "done" }));
    expect(sam().activity).toBe("idle");
    expect(newest()).toBe("Sam finished eating");
  });

  it("names the person or thing someone walks to, never an id", () => {
    const s = useWorld.getState();
    s.setMap({ ...map, objects: [{ id: "obj:bench", kind: "bench", name: "Bench", node: "n", verbs: [] }] });
    s.applySnapshot({ type: "snapshot", seq: 1, agents: [agent, { ...agent, id: "agt_2", name: "Maya" }] });
    s.applyEvent(event(2, "move_started", { to: "agt_2" }));
    expect(newest()).toBe("Sam is walking to Maya");
    s.applyEvent(event(3, "move_started", { to: "obj:bench" }));
    expect(newest()).toBe("Sam is walking to Bench");
  });

  it("updates needs without touching the rest, and ignores agents it does not know", () => {
    useWorld.getState().applyNeeds({ agt_1: { ...NEEDS, food: 12 }, agt_unknown: NEEDS });
    expect(sam().needs?.food).toBe(12);
    expect(sam().name).toBe("Sam");
    expect(Object.keys(useWorld.getState().agents)).toEqual(["agt_1"]);
  });

  it("keeps the purse and the job board up to date", () => {
    useWorld.getState().applySnapshot({ type: "snapshot", seq: 1, agents: [{ ...agent, money: 20 }], jobs: { "job:cafe": 1 } });
    expect(sam().money).toBe(20);
    expect(useWorld.getState().openJobs).toEqual({ "job:cafe": 1 });
    useWorld.getState().applyEvent(event(2, "activity_started", { verb: "work", place: "loc:cafe", eta_s: 60, job: "job:cafe" }));
    expect(sam().activity).toBe("working");
    expect(newest()).toBe("Sam is working at Café");
    useWorld.getState().applyEvent(event(3, "money", { amount: 10, reason: "work", place: "loc:cafe" }));
    expect(sam().money).toBe(30);
    expect(newest()).toBe("Sam earned 10 coins at Café");
    useWorld.getState().applyEvent(event(4, "money", { amount: -8, reason: "meal", place: "loc:cafe" }));
    expect(sam().money).toBe(22);
    expect(newest()).toBe("Sam earned 10 coins at Café"); // the meal itself is already in the feed
    useWorld.getState().applyNeeds({}, { agt_1: 5 }, { "job:cafe": 0 });
    expect(sam().money).toBe(5);
    expect(useWorld.getState().openJobs).toEqual({ "job:cafe": 0 });
  });

  it("tells the story of a building, and follows how far it is", () => {
    const s = useWorld.getState();
    s.applyEvent(event(2, "build_started", { kind: "cafe", name: "Sam's Corner", place: "loc:plot_a" }));
    expect(newest()).toBe("Sam is having Sam's Corner built");
    s.applyNeeds({}, {}, undefined, { "site:plot_a": 0.4 });
    expect(useWorld.getState().sites).toEqual({ "site:plot_a": 0.4 });
    s.applyEvent(event(3, "built", { kind: "cafe", name: "Sam's Corner", place: "loc:plot_a" }));
    expect(newest()).toBe("Sam's Corner is finished!");
    s.applyEvent(event(4, "build_started", { kind: "street", name: "New street", place: "loc:plot_7_3" }));
    expect(newest()).toBe("Sam is having a new street built: the city is growing");
    s.applyEvent(event(5, "built", { kind: "street", name: "Empty Plot D", place: "loc:plot_7_3" }));
    expect(newest()).toBe("A new street has opened, with room to build at Empty Plot D");
    s.applyEvent(event(6, "money", { amount: 7, reason: "sale", place: "loc:plot_a" }));
    expect(newest()).toMatch(/^Sam's place .* took in 7 coins$/);
  });

  it("reports patrol stops, and going home by name", () => {
    useWorld.getState().applyEvent(event(2, "patrolled", { place: "loc:cafe", next: "home:1" }));
    expect(newest()).toBe("Sam checked on Café");
    useWorld.getState().applyEvent(event(3, "move_started", { to: "home:1", path: [[0, 0], [1, 0]], eta_s: 1 }));
    expect(newest()).toBe("Sam is walking to House 1");
  });
});
