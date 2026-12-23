import { describe, expect, it } from "vitest";
import cityJson from "../../../../../../world/city.json";
import type { CityMap } from "../../../store/world";
import { ROAD_W, buildLayout } from "../../scene/layout";
import { PIECE_KINDS, assembleCity, styleOf } from "./assemble";

const map = cityJson as unknown as CityMap;
const layout = buildLayout(map);
const kit = assembleCity(map, layout);
const byBuilding = (kind: keyof typeof kit, id: string) => kit[kind].filter((p) => p.building === id);

describe("assembleCity", () => {
  it("gives every building a body and a roof", () => {
    for (const b of layout.buildings) {
      expect(byBuilding("block", b.id).length, b.id).toBeGreaterThanOrEqual(1);
      const roofs = byBuilding("roofFlat", b.id).length + byBuilding("roofGable", b.id).length;
      expect(roofs, b.id).toBe(1);
    }
  });

  it("dresses the café and the library", () => {
    expect(byBuilding("awning", "bld:cafe").length).toBe(1);
    expect(byBuilding("sign", "bld:cafe").length).toBe(1);
    expect(byBuilding("column", "bld:library").length).toBeGreaterThanOrEqual(4);
    expect(byBuilding("pediment", "bld:library").length).toBe(1);
    expect(byBuilding("steps", "bld:library").length).toBe(1);
    expect(byBuilding("glassFloor", "bld:cafe").length).toBe(1); // agents inside stay visible
  });

  it("gives the hospital a red cross, framed windows and a door", () => {
    expect(byBuilding("cross", "bld:hospital").length).toBe(1);
    expect(byBuilding("windowFrame", "bld:hospital").length).toBeGreaterThanOrEqual(12);
    expect(byBuilding("windowGlass", "bld:hospital").length).toBe(byBuilding("windowFrame", "bld:hospital").length);
    expect(byBuilding("door", "bld:hospital").length).toBe(1);
  });

  it("gives the office tower a blue glass curtain wall with floor bands and roof units", () => {
    const body = byBuilding("block", "bld:office")[0];
    expect(body.color.toLowerCase()).toBe("#5d97dc");
    expect(byBuilding("windowBand", "bld:office").length).toBeGreaterThanOrEqual(8 * 4);
    expect(byBuilding("roofUnit", "bld:office").length).toBeGreaterThanOrEqual(1);
  });

  it("gives the mall a glass storefront and a striped awning", () => {
    expect(byBuilding("storefront", "bld:mall").length).toBe(1);
    expect(byBuilding("awning", "bld:mall").length).toBe(1);
  });

  it("gives houses coloured gable roofs and garden hedges", () => {
    const houses = layout.buildings.filter((b) => b.style === "house");
    expect(houses.length).toBeGreaterThanOrEqual(6);
    const roofColours = new Set(houses.map((h) => byBuilding("roofGable", h.id)[0].color));
    expect(roofColours.size).toBeGreaterThanOrEqual(3); // red, blue and orange roofs
    expect(kit.hedge.length).toBeGreaterThanOrEqual(houses.length);
  });

  it("dresses the police station, school and factory", () => {
    expect(byBuilding("sign", "bld:police").length).toBe(1);
    expect(byBuilding("column", "bld:factory").length).toBe(2); // chimneys
    expect(byBuilding("roofGable", "bld:warehouse").length).toBe(1);
    expect(styleOf(layout.buildings.find((b) => b.id === "bld:school")!)).toBe("school");
  });

  it("puts every door on the side its path arrives at", () => {
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    for (const b of layout.buildings) {
      const [door] = byBuilding("door", b.id);
      const step = nodes.get(b.id.replace("bld:", "node:") + "_door")!;
      expect(Math.hypot(door.x - step.x, door.z - step.z), b.id).toBeLessThan(1);
    }
  });

  it("leaves the doorway clear of columns and hedges", () => {
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    for (const b of layout.buildings) {
      const d = nodes.get(b.id.replace("bld:", "node:") + "_door")!;
      for (const p of byBuilding("column", b.id)) {
        if (p.y - p.sy / 2 > 1) continue; // chimneys stand on the roof
        expect(Math.hypot(p.x - d.x, p.z - d.z), b.id).toBeGreaterThan(1);
      }
      for (const h of byBuilding("hedge", b.id)) {
        const acrossX = Math.abs(Math.cos(h.rotY)) > 0.5;
        const gap = acrossX ? Math.abs(h.x - d.x) - h.sx / 2 : Math.abs(h.z - d.z) - h.sx / 2;
        expect(gap, b.id).toBeGreaterThan(0.8);
      }
    }
  });

  it("parks patrol cars and ambulances, and plants flower beds", () => {
    expect(kit.car.length).toBeGreaterThanOrEqual(4);
    expect(kit.flowerBed.length).toBeGreaterThanOrEqual(4);
  });

  it("uses an explicit style when city.json has one", () => {
    const b = { ...layout.buildings[0], style: "house" };
    expect(styleOf(b)).toBe("house");
  });

  it("unknown style falls back", () => {
    expect(styleOf({ ...layout.buildings[0], id: "bld:tower_x", place: null, style: "spaceship" })).toBe(
      "tower",
    );
    expect(styleOf({ ...layout.buildings[0], id: "bld:mystery", place: null, style: undefined })).toBe(
      "shop",
    );
  });

  it("keeps trees and lamps out of buildings and roads", () => {
    const inBuilding = (x: number, z: number) =>
      layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
    const onRoad = (x: number, z: number) =>
      layout.roads.some((r) => {
        const ax = Math.cos(-r.angle);
        const az = Math.sin(-r.angle);
        const dx = x - r.x;
        const dz = z - r.z;
        const along = dx * ax + dz * az;
        const across = -dx * az + dz * ax;
        return Math.abs(along) < r.length / 2 && Math.abs(across) < ROAD_W / 2;
      });
    for (const p of [...kit.canopy, ...kit.lamp]) {
      expect(inBuilding(p.x, p.z), `${p.x},${p.z}`).toBe(false);
      expect(onRoad(p.x, p.z), `${p.x},${p.z}`).toBe(false);
    }
  });

  it("mixes cherry blossoms with green trees", () => {
    const colours = new Set(kit.canopy.map((p) => p.color));
    expect(colours.size).toBeGreaterThanOrEqual(2);
    expect(kit.trunk.length).toBe(kit.canopy.length);
  });

  it("puts furniture at the objects", () => {
    expect(kit.bench.length).toBe(map.objects.filter((o) => o.kind === "bench").length);
    expect(kit.fountain.length).toBe(1);
    expect(kit.boardStand.length).toBe(2); // notice board + whiteboard
  });

  it("stays within the draw-call budget of kinds", () => {
    expect(PIECE_KINDS.length).toBeLessThanOrEqual(28); // one draw call per kind (+ outlines)
  });
});
