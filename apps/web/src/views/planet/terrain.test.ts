import { describe, expect, it } from "vitest";
import { PLANET_RADIUS_M, districtFrame, latLonToUnit, localToWorld } from "./sphere";
import { CITY_CENTRE, colourAt, elevationAt, landFraction } from "./terrain";

describe("terrain", () => {
  it("has real oceans and real land", () => {
    const f = landFraction(4000);
    expect(f).toBeGreaterThan(0.3);
    expect(f).toBeLessThan(0.6);
  });

  it("puts the City Centre on dry, levelled ground", () => {
    const frame = districtFrame(CITY_CENTRE.lat, CITY_CENTRE.lon);
    for (const [x, z] of [[0, 0], [150, 150], [-150, 140], [140, -150]]) {
      const p = localToWorld(frame, x, 0, z);
      const dir = p.clone().normalize();
      // terrain under the district reaches just below the flat district ground (no gaps)
      const surface = PLANET_RADIUS_M + elevationAt(dir);
      expect(p.length() - surface).toBeGreaterThan(0.05);
      expect(p.length() - surface).toBeLessThan(1.0);
    }
  });

  it("grows grass, not beach, on the levelled ground around a city", () => {
    const frame = districtFrame(CITY_CENTRE.lat, CITY_CENTRE.lon);
    for (const [x, z] of [[0, 0], [30, -40], [150, 150]]) {
      const dir = localToWorld(frame, x, 0, z).normalize();
      expect(colourAt(dir, elevationAt(dir))).toBe("grass");
    }
  });

  it("has no sudden steps: the land around a city slopes into its surroundings", () => {
    const frame = districtFrame(CITY_CENTRE.lat, CITY_CENTRE.lon);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      let before = NaN;
      for (let m = 0; m < 3000; m += 5) {
        const h = elevationAt(localToWorld(frame, Math.cos(a) * m, 0, Math.sin(a) * m).normalize());
        if (m) expect(Math.abs(h - before)).toBeLessThan(6);
        before = h;
      }
    }
  });

  it("has snowy poles and mountains somewhere", () => {
    expect(colourAt(latLonToUnit(88, 0), 10)).toBe("snow");
    let highest = 0;
    for (let lat = -70; lat <= 70; lat += 4) {
      for (let lon = -180; lon < 180; lon += 4) highest = Math.max(highest, elevationAt(latLonToUnit(lat, lon)));
    }
    expect(highest).toBeGreaterThan(60);
  });

  it("colours by height: water, sand, grass, rock", () => {
    const dir = latLonToUnit(0, 0);
    expect(colourAt(dir, -9)).toBe("deep");
    expect(colourAt(dir, 0.5)).toBe("sand");
    expect(colourAt(dir, 8)).toBe("grass");
    expect(colourAt(dir, 80)).toBe("rock");
  });
});
