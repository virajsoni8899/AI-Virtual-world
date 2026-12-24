import * as THREE from "three";
import { describe, expect, it } from "vitest";
import cityJson from "../../../../../world/city.json";
import type { CityMap, Site } from "../../store/world";
import { Halos } from "./build";
import { PLACES, R, SPOTS, canalX, dirAt, flatAt, height, shoreZ } from "./globe";
import { groundHeight, townGround } from "./harbourMap";
import { STYLES, buildSite, buildTown } from "./places/harbour";
import { buildTravel } from "./travel";

const map = cityJson as unknown as CityMap & {
  expansions: { id: string; x: number; z: number; nodes: { x: number; z: number }[] }[];
};
const harbour = PLACES.harbour;

describe("the harbour under the agents' feet", () => {
  const ground = groundHeight(map);
  const walks = map.edges.flatMap(([a, b]) => {
    const [p, q] = [a, b].map((id) => map.nodes.find((n) => n.id === id)!);
    return [0, 0.25, 0.5, 0.75, 1].map((t) => ({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }));
  });

  it("is never under the ground, and never far above it except on a bridge", () => {
    for (const { x, z } of walks) {
      const land = height(dirAt(harbour, x, z));
      const feet = ground(x, z);
      expect(feet, `${x},${z}`).toBeGreaterThanOrEqual(land - 0.01);
      if (Math.abs(x - canalX(z)) >= 9.5) expect(feet - land, `${x},${z}`).toBeLessThan(0.3);
      expect(feet).toBeGreaterThanOrEqual(5); // nobody wades
    }
  });

  it("rises smoothly over a bridge", () => {
    const { z } = map.land!.bridges[1];
    const x0 = canalX(z);
    const deck = Array.from({ length: 45 }, (_, i) => ground(x0 - 11 + i * 0.5, z));
    expect(deck[22]).toBeGreaterThan(8);
    for (let i = 1; i < deck.length; i++) expect(Math.abs(deck[i] - deck[i - 1])).toBeLessThan(0.55);
  });

  it("is level where new streets can open", () => {
    for (const e of map.expansions)
      for (const n of [e, ...e.nodes]) expect(height(dirAt(harbour, n.x, n.z)), e.id).toBeCloseTo(5, 1);
  });
});

describe("the town", () => {
  it("draws every kind of building the map or an agent can ask for", () => {
    const used = new Set(map.buildings.map((b) => b.style));
    for (const style of [...used, "house", "shop", "cafe", "library"]) expect(STYLES).toContain(style);
    const town = buildTown(map, new Halos());
    const box = new THREE.Box3().setFromObject(town);
    expect(Number.isFinite(box.min.x + box.max.y)).toBe(true);
    expect(town.children.length).toBeLessThanOrEqual(8); // one mesh per material, not per building
  });

  it("draws the same town again for the same map", () => {
    const corners = () =>
      (buildTown(map, new Halos()).children[0] as THREE.Mesh).geometry.attributes.position.array.slice(0, 900);
    expect(corners()).toEqual(corners());
  });

  it("draws a building site at any stage", () => {
    const site = {
      id: "site:x",
      kind: "cafe",
      place: "loc:x",
      name: "",
      owner: "",
      work_s: 60,
      done_s: 0,
      x: 35,
      z: -77,
    };
    for (const s of [site, { ...site, kind: "street" }, { ...site, w: 16, d: 13, h: 7 }] as Site[])
      for (const done of [0, 0.5, 1]) expect(buildSite(s, done, new Halos()).children.length).toBeGreaterThan(0);
  });

  it("keeps trees off streets and off land for new streets", () => {
    const town = townGround(map);
    for (const n of map.nodes) expect(town(n.x, n.z)).toBe(true);
    for (const e of map.expansions) expect(town(e.x, e.z)).toBe(true);
    expect(town(-60, -165)).toBe(false);
  });
});

describe("the planet", () => {
  it("keeps the places apart, so none reshapes another's ground", () => {
    for (const a of SPOTS)
      for (const b of SPOTS)
        if (a !== b) expect(a.up.angleTo(b.up) * R, `${a.id} ${b.id}`).toBeGreaterThan(a.rad * 1.5 + b.rad);
  });

  it("finds its way back from the globe to flat metres", () => {
    const at = flatAt(harbour, dirAt(harbour, 120, -90))!;
    expect(at.x).toBeCloseTo(120);
    expect(at.z).toBeCloseTo(-90);
    expect(flatAt(harbour, harbour.up.clone().negate())).toBeNull();
  });

  it("leads the railway around the harbour, not through it", () => {
    const { rail } = buildTravel(new THREE.Scene());
    const town = townGround(map);
    for (const p of rail.getPoints(1200)) {
      const at = flatAt(harbour, p.clone().normalize());
      if (at && Math.hypot(at.x, at.z) < 230 && at.z < shoreZ(at.x))
        expect(town(at.x, at.z), `${at.x},${at.z}`).toBe(false);
    }
  });
});
