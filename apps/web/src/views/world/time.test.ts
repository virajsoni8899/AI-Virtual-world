import { describe, expect, it } from "vitest";
import { direction } from "./globe";
import { Clock, PRESETS, clockText, hoursTo, moodAt, moonAt, periodOf, skyward, sunAt } from "./time";

const brightness = (h: number) => {
  const m = moodAt(h);
  return m.light.r + m.light.g + m.light.b + m.sky.r + m.sky.g + m.sky.b;
};

describe("the sky", () => {
  it("raises the sun in the east, carries it over the south and sets it in the west", () => {
    const up = direction(4, -9);
    const east = skyward([0, 90], up);
    expect(skyward(sunAt(7), up).dot(east)).toBeGreaterThan(0.7);
    expect(skyward(sunAt(17.5), up).dot(east)).toBeLessThan(-0.7);
    expect(sunAt(12.3)[0]).toBeGreaterThan(45);
    expect(sunAt(0)[0]).toBeLessThan(-40);
    expect(moonAt(0)[0]).toBeGreaterThan(40);
    expect(moonAt(12)[0]).toBeLessThan(0);
  });

  it("never jumps, midnight included", () => {
    const step = 1 / 60;
    for (let h = 0; h < 24; h += step) {
      const [a, b] = [moodAt(h), moodAt(h + step)];
      for (const key of ["zenith", "horizon", "glow", "light", "sky", "ground", "cloud"] as const) {
        const [p, q] = [a[key], b[key]];
        expect(Math.abs(p.r - q.r) + Math.abs(p.g - q.g) + Math.abs(p.b - q.b), `${key} ${h}`).toBeLessThan(0.2);
      }
      for (const key of ["fog", "mist", "exposure", "lamps", "windows", "stars", "fireflies", "rays"] as const)
        expect(Math.abs(a[key] - b[key]), `${key} ${h}`).toBeLessThan(0.05);
      const up = direction(31, 11);
      expect(skyward(sunAt(h), up).angleTo(skyward(sunAt(h + step), up))).toBeLessThan(0.02);
    }
  });

  it("lights lamps in the dark only, and shows fireflies and stars at night", () => {
    for (const h of [9, 12, 15]) {
      const m = moodAt(h);
      expect(m.lamps).toBe(0);
      expect(m.stars + m.fireflies).toBe(0);
    }
    for (const h of [21, 0, 3]) {
      const m = moodAt(h);
      expect(m.lamps).toBe(1);
      expect(m.stars).toBeGreaterThan(0.9);
      expect(m.fireflies).toBeGreaterThan(0.9);
    }
    const dusk = moodAt(18.3).lamps;
    expect(dusk).toBeGreaterThan(0.3);
    expect(dusk).toBeLessThan(1);
  });

  it("is brightest at noon but never black at midnight", () => {
    expect(brightness(12)).toBeGreaterThan(brightness(18.3));
    expect(brightness(18.3)).toBeGreaterThan(brightness(0));
    expect(brightness(0)).toBeGreaterThan(1.5);
  });

  it("gives warm light at golden hour and sunrise, cool light at night", () => {
    for (const h of [6.6, 17.4]) expect(moodAt(h).light.r).toBeGreaterThan(moodAt(h).light.b * 2);
    expect(moodAt(0).light.b).toBeGreaterThan(moodAt(0).light.r);
  });
});

describe("the clock", () => {
  it("names the time and the part of the day", () => {
    expect(clockText(6.5)).toBe("06:30");
    expect(clockText(23 + 59 / 60)).toBe("23:59");
    expect(clockText(24)).toBe("00:00");
    const names = [6.6, 9, 13, 17.4, 18.3, 19.5, 21, 0].map(periodOf);
    expect(new Set(names).size).toBe(8);
    expect(PRESETS.map((p) => periodOf(p.hour))).toEqual([
      "Sunrise",
      "Morning",
      "Daytime",
      "Golden Hour",
      "Sunset",
      "Midnight",
    ]);
  });

  it("goes the short way round to a chosen time, without jumping", () => {
    expect(hoursTo(23, 1)).toBeCloseTo(2);
    expect(hoursTo(1, 23)).toBeCloseTo(-2);
    const c = new Clock(22);
    c.set(1);
    expect(c.shown).toBeCloseTo(1);
    let before = c.hour;
    for (let i = 0; i < 300; i++) {
      c.update(1 / 60);
      expect(Math.abs(c.hour - before)).toBeLessThan(0.2);
      before = c.hour;
    }
    expect(hoursTo(c.hour, 1)).toBeCloseTo(0, 2);
  });

  it("runs a day in the time set, holds when paused, and still takes a chosen time", () => {
    const c = new Clock(12);
    c.dayMinutes = 1;
    c.play(true);
    for (let i = 0; i < 60 * 30; i++) c.update(1 / 60);
    expect(Math.abs(hoursTo(c.hour, 0))).toBeLessThan(0.1);
    c.play(false);
    const held = c.hour;
    for (let i = 0; i < 100; i++) c.update(1 / 60);
    expect(c.hour).toBeCloseTo(held);
    c.set(9);
    for (let i = 0; i < 600; i++) c.update(1 / 60);
    expect(hoursTo(c.hour, 9)).toBeCloseTo(0, 2);
  });
});
