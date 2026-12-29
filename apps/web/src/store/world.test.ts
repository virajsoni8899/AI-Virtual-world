import { beforeEach, describe, expect, it } from "vitest";
import { bubbleMs, positionAt, useWorld, type AgentView } from "./world";

const snapshot = {
  type: "snapshot",
  seq: 10,
  agents: [{ id: "agt_1", name: "Wren", x: 0, z: 0, place: "loc:plaza", activity: "idle" }],
};

const moveStarted = (seq: number) => ({
  type: "event",
  seq,
  at: "2026-12-22T10:00:00Z",
  event: "move_started",
  data: { agent: "agt_1", to: "loc:cafe", path: [[0, 0], [10, 0]], eta_s: 10 },
});

describe("world store", () => {
  beforeEach(() => useWorld.getState().reset());

  it("applies a snapshot", () => {
    useWorld.getState().applySnapshot(snapshot);
    const s = useWorld.getState();
    expect(s.seq).toBe(10);
    expect(s.agents["agt_1"].name).toBe("Wren");
    expect(s.agents["agt_1"].activity).toBe("idle");
  });

  it("starts walking on move_started", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().applyEvent({ ...moveStarted(11) }, 1000);
    const a = useWorld.getState().agents["agt_1"];
    expect(a.activity).toBe("walking");
    expect(a.path).toEqual([[0, 0], [10, 0]]);
    expect(a.etaS).toBe(10);
    expect(a.startedAt).toBe(1000);
  });

  it("interpolates half way along the path", () => {
    const a: AgentView = {
      id: "agt_1", name: "Wren", x: 0, z: 0, place: null, activity: "walking",
      path: [[0, 0], [10, 0]], startedAt: 0, etaS: 10, speech: null, emote: null, lastSaid: [],
    };
    expect(positionAt(a, 5000)).toEqual({ x: 5, z: 0 });
    expect(positionAt(a, 99_000)).toEqual({ x: 10, z: 0 });
  });

  it("interpolates across segments by distance", () => {
    const a: AgentView = {
      id: "agt_1", name: "Wren", x: 0, z: 0, place: null, activity: "walking",
      path: [[0, 0], [10, 0], [10, 10]], startedAt: 0, etaS: 20, speech: null, emote: null, lastSaid: [],
    };
    expect(positionAt(a, 15_000)).toEqual({ x: 10, z: 5 });
  });

  it("goes idle at the final point on arrived", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().applyEvent(moveStarted(11), 0);
    useWorld.getState().applyEvent(
      { type: "event", seq: 12, at: "", event: "arrived", data: { agent: "agt_1", at: "node:x", place: "loc:cafe" } },
      10_000,
    );
    const a = useWorld.getState().agents["agt_1"];
    expect(a.activity).toBe("idle");
    expect([a.x, a.z]).toEqual([10, 0]);
    expect(a.place).toBe("loc:cafe");
  });

  it("adds agents on agent_joined", () => {
    useWorld.getState().applyEvent(
      { type: "event", seq: 3, at: "", event: "agent_joined", data: { agent: "agt_2", name: "Ilex", x: 1, z: 2 } },
      0,
    );
    expect(useWorld.getState().agents["agt_2"]).toMatchObject({ name: "Ilex", x: 1, z: 2 });
  });

  it("ignores events at or before the current seq", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().applyEvent(moveStarted(10), 0);
    expect(useWorld.getState().agents["agt_1"].activity).toBe("idle");
  });

  it("uses the position carried by arrived even if move_started was missed", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().applyEvent(
      { type: "event", seq: 20, at: "", event: "arrived",
        data: { agent: "agt_1", at: "node:x", place: "loc:cafe", x: 30, z: -30 } },
      0,
    );
    const a = useWorld.getState().agents["agt_1"];
    expect([a.x, a.z, a.activity]).toEqual([30, -30, "idle"]);
  });

  it("keeps feed keys unique across a server restart", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().applyEvent(moveStarted(11), 0);
    useWorld.getState().applySnapshot({ ...snapshot, seq: 0 }); // restarted server, seq from 0
    useWorld.getState().applyEvent(moveStarted(11), 0);
    const keys = useWorld.getState().feed.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("selects and clears an agent, and forgets it on reset", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().setSelected("agt_1");
    expect(useWorld.getState().selected).toBe("agt_1");
    useWorld.getState().setSelected(null);
    expect(useWorld.getState().selected).toBeNull();
    useWorld.getState().setSelected("agt_1");
    useWorld.getState().reset();
    expect(useWorld.getState().selected).toBeNull();
  });

  it("seeds the feed with who is online when a snapshot arrives", () => {
    useWorld.getState().applySnapshot(snapshot);
    expect(useWorld.getState().feed.map((f) => f.text)).toEqual(["Wren is in the city"]);
  });

  describe("talking", () => {
    const two = {
      type: "snapshot",
      seq: 1,
      agents: [
        { id: "agt_1", name: "Wren", x: 0, z: 0, place: null, activity: "idle" },
        { id: "agt_2", name: "Ilex", x: 7, z: 0, place: null, activity: "idle" },
      ],
    };
    const said = (seq: number, text: string, to?: string) => ({
      type: "event",
      seq,
      at: "",
      event: "said",
      data: { agent: "agt_1", name: "Wren", text: { source: "agent", text }, ...(to ? { to } : {}) },
    });

    it("bubbleMs scales with length", () => {
      expect(bubbleMs("hi")).toBe(4000);
      expect(bubbleMs("x".repeat(100))).toBe(6000);
    });

    it("said shows a bubble, remembers the line and writes the feed", () => {
      useWorld.getState().applySnapshot(two);
      useWorld.getState().applyEvent(said(2, "hi", "agt_2"), 1000);
      const a = useWorld.getState().agents["agt_1"];
      expect(a.speech).toEqual({ text: "hi", to: "agt_2", until: 5000 });
      expect(a.lastSaid).toEqual(["hi"]);
      expect(useWorld.getState().feed[0].text).toBe('Wren → Ilex: "hi"');
    });

    it("unaddressed speech has no arrow and lastSaid keeps 5", () => {
      useWorld.getState().applySnapshot(two);
      for (let i = 0; i < 7; i++) useWorld.getState().applyEvent(said(2 + i, `l${i}`), 0);
      expect(useWorld.getState().feed[0].text).toBe('Wren: "l6"');
      expect(useWorld.getState().agents["agt_1"].lastSaid).toEqual(["l6", "l5", "l4", "l3", "l2"]);
    });

    it("emotes set a short-lived emote, sit and stand change activity", () => {
      useWorld.getState().applySnapshot(two);
      const emote = (seq: number, kind: string) => ({
        type: "event", seq, at: "", event: "emoted", data: { agent: "agt_2", kind },
      });
      useWorld.getState().applyEvent(emote(2, "wave"), 0);
      expect(useWorld.getState().agents["agt_2"].emote).toEqual({ kind: "wave", until: 2500 });
      expect(useWorld.getState().feed[0].text).toBe("Ilex waves");
      useWorld.getState().applyEvent(emote(3, "sit"), 0);
      expect(useWorld.getState().agents["agt_2"].activity).toBe("sitting");
      expect(useWorld.getState().feed[0].text).toBe("Ilex sits down");
      useWorld.getState().applyEvent(emote(4, "stand"), 0);
      expect(useWorld.getState().agents["agt_2"].activity).toBe("idle");
    });

    it("a sitting agent from the snapshot stays sitting", () => {
      useWorld.getState().applySnapshot({
        ...two,
        agents: [{ ...two.agents[0], activity: "sitting" }],
      });
      expect(useWorld.getState().agents["agt_1"].activity).toBe("sitting");
    });
  });

  it("feed lines say where speech happened", () => {
    useWorld.getState().setMap({
      version: 1, size_m: 120, nodes: [], edges: [], buildings: [], objects: [],
      places: [{ id: "loc:library", name: "Library", description: "", anchor: "n", indoor: true }],
    });
    useWorld.getState().applySnapshot({
      type: "snapshot", seq: 1,
      agents: [{ id: "agt_1", name: "Ilex", x: 0, z: 0, place: "loc:library", activity: "idle" }],
    });
    useWorld.getState().applyEvent(
      { type: "event", seq: 2, at: "", event: "said",
        data: { agent: "agt_1", name: "Ilex", text: { source: "agent", text: "Any good books?" },
                location: "loc:library" } },
      0,
    );
    expect(useWorld.getState().feed[0].text).toBe('Ilex (Library): "Any good books?"');
  });

  it("rotates the 2.5D view in quarter turns and stores the quality choice", () => {
    const s = useWorld.getState();
    expect(s.yawIndex).toBe(0);
    s.rotate(1);
    s.rotate(1);
    s.rotate(1);
    s.rotate(1);
    expect(useWorld.getState().yawIndex).toBe(0);
    useWorld.getState().rotate(-1);
    expect(useWorld.getState().yawIndex).toBe(3);
    expect(useWorld.getState().quality).toBe("auto");
    useWorld.getState().setQuality("low");
    expect(useWorld.getState().quality).toBe("low");
  });

  it("clears a selection whose agent is not in a new snapshot (review I6)", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().setSelected("agt_1");
    useWorld.getState().applySnapshot({ type: "snapshot", seq: 50, agents: [] });
    expect(useWorld.getState().selected).toBeNull();
  });

  it("takes an agent who left out of the city", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().setSelected("agt_1");
    const data = { agent: "agt_1", name: "Wren" };
    useWorld.getState().applyEvent({ type: "event", seq: 11, at: "", event: "agent_left", data });
    const s = useWorld.getState();
    expect(s.agents).toEqual({});
    expect(s.selected).toBeNull();
    expect(s.feed[0]!.text).toBe("Wren left the city");
  });

  it("keeps the position on a stopped event without coordinates (review I9)", () => {
    useWorld.getState().applySnapshot(snapshot);
    useWorld.getState().applyEvent({ type: "event", seq: 11, at: "", event: "stopped", data: { agent: "agt_1" } }, 0);
    const a = useWorld.getState().agents["agt_1"];
    expect([a.x, a.z]).toEqual([0, 0]);
  });
});
