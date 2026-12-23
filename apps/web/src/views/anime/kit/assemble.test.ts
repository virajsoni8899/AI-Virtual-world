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
    expect(byBuilding("glassFloor", "bld:cafe").length).toBe(1); // agents inside stay visible
  });

  it("gives the tower glass-blue colours and windows on every floor", () => {
    const body = byBuilding("block", "bld:tower_east")[0];
    expect(body.color.toLowerCase()).toBe("#9ec9f0");
    expect(byBuilding("windowBand", "bld:tower_east").length).toBeGreaterThanOrEqual(5 * 4);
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
    expect(PIECE_KINDS.length).toBeLessThanOrEqual(16);
  });
});
