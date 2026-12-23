import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PLANET_RADIUS_M, districtFrame, greatCircleM, latLonToUnit, localToWorld } from "./sphere";

describe("sphere maths", () => {
  it("is about 19 km around: big enough that a whole city looks flat", () => {
    expect(2 * Math.PI * PLANET_RADIUS_M).toBeGreaterThan(18000);
    expect(2 * Math.PI * PLANET_RADIUS_M).toBeLessThan(20000);
  });

  it("latLonToUnit gives unit vectors with the north pole at +y", () => {
    const n = latLonToUnit(90, 0);
    expect(n.y).toBeCloseTo(1);
    const e = latLonToUnit(0, 0);
    expect(e.length()).toBeCloseTo(1);
    expect(e.y).toBeCloseTo(0);
  });

  it("a district frame stands upright on the surface", () => {
    const f = districtFrame(20, 30);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(f.quaternion);
    expect(up.distanceTo(latLonToUnit(20, 30))).toBeLessThan(1e-6);
    expect(f.origin.length()).toBeCloseTo(PLANET_RADIUS_M);
  });

  it("local district coordinates map onto the tangent plane", () => {
    const f = districtFrame(20, 30);
    const centre = localToWorld(f, 0, 0, 0);
    expect(centre.distanceTo(f.origin)).toBeLessThan(1e-6);
    const corner = localToWorld(f, 150, 0, 150);
    // the patch is flat: a corner 212 m away sits ~7.5 m above the curved surface
    expect(corner.length() - PLANET_RADIUS_M).toBeGreaterThan(5);
    expect(corner.length() - PLANET_RADIUS_M).toBeLessThan(10);
    expect(corner.distanceTo(centre)).toBeCloseTo(Math.hypot(150, 150));
  });

  it("measures distances along the ground, not through the planet", () => {
    const a = latLonToUnit(0, 0);
    const b = latLonToUnit(0, 180);
    expect(greatCircleM(a, b)).toBeCloseTo(Math.PI * PLANET_RADIUS_M);
    expect(greatCircleM(a, a)).toBeCloseTo(0);
  });
});
