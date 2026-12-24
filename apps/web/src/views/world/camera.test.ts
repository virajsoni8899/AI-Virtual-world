import { describe, expect, it } from "vitest";
import { type Target, WorldCamera, clearPitch } from "./camera";
import { PLACES, R, dirAt } from "./globe";

const person: Target = { x: 0, z: 0, yaw: 0, inside: null };
const tower = (x: number, z: number, h = 50) => ({ id: "t", x, z, w: 10, d: 10, h });
const fly = (cam: WorldCamera, s: number, t: Target | null = null) => {
  for (let i = 0; i < s * 30; i++) cam.update(1 / 30, t, [], false);
};

describe("clearPitch", () => {
  it("looks as low as asked when nothing is in the way", () => {
    expect(clearPitch(person, 0, 22, 24, [])).toBe(24);
    expect(clearPitch(person, 0, 22, 24, [tower(0, -12)])).toBe(24); // in front, not between
  });

  it("rises over what stands behind the person", () => {
    expect(clearPitch(person, 0, 22, 24, [tower(0, 14, 9)])).toBeGreaterThan(24);
    expect(clearPitch(person, 0, 22, 24, [tower(0, 14)])).toBeGreaterThan(60);
  });

  it("does not mind the building they are in", () => {
    expect(clearPitch({ ...person, inside: "t" }, 0, 22, 24, [tower(0, 0)])).toBe(24);
  });
});

describe("WorldCamera", () => {
  it("flies from one place to another", () => {
    const cam = new WorldCamera("world");
    cam.go("snow");
    expect(cam.flying).toBe(true);
    fly(cam, 4);
    expect(cam.flying).toBe(false);
    expect(cam.pose.dir.angleTo(PLACES.snow.up)).toBeLessThan(1e-6);
    expect(cam.pose.alt).toBeCloseTo(PLACES.snow.view.alt);
  });

  it("turns the short way round", () => {
    const cam = new WorldCamera("snow"); // yaw 8
    cam.go("desert"); // yaw 330
    cam.update(1 / 30, null, [], false);
    expect(Math.abs(cam.pose.yaw - 8 - 360) < 20 || Math.abs(cam.pose.yaw - 8) < 20).toBe(true);
    fly(cam, 1.7);
    expect(((cam.pose.yaw % 360) + 360) % 360).toBeGreaterThan(300);
  });

  it("comes down to an agent from anywhere and stays with them", () => {
    const cam = new WorldCamera("isles");
    fly(cam, 12, { ...person, x: 40, z: -60 });
    expect(cam.pose.dir.angleTo(dirAt(PLACES.harbour, 40, -60)) * R).toBeLessThan(1);
    expect(cam.pose.alt).toBeCloseTo(22, 0);
    expect(cam.here).toBe("harbour");
    cam.drag(200, 0, false, 800); // looks around instead of leaving
    fly(cam, 1, { ...person, x: 40, z: -60 });
    expect(cam.pose.dir.angleTo(dirAt(PLACES.harbour, 40, -60)) * R).toBeLessThan(1);
  });

  it("keeps the distance the viewer chose, until the agent goes in or out", () => {
    const cam = new WorldCamera("harbour");
    fly(cam, 6, person);
    for (let i = 0; i < 4; i++) cam.zoom(200);
    const chosen = cam.pose.alt;
    expect(chosen).toBeGreaterThan(40);
    fly(cam, 3, { ...person, x: 5 });
    expect(cam.pose.alt).toBeCloseTo(chosen);
    fly(cam, 6, { ...person, x: 5, inside: "t" });
    expect(cam.pose.alt).toBeCloseTo(40, 0);
  });

  it("stays within reach of the planet", () => {
    const cam = new WorldCamera("harbour");
    for (let i = 0; i < 100; i++) cam.zoom(200);
    expect(cam.pose.alt).toBeLessThanOrEqual(3800);
    for (let i = 0; i < 200; i++) cam.zoom(-200);
    expect(cam.pose.alt).toBeGreaterThanOrEqual(14);
    cam.drag(0, 90000, false, 800);
    expect(cam.pose.dir.length()).toBeCloseTo(1);
  });
});
