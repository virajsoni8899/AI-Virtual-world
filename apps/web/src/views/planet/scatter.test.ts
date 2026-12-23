import { describe, expect, it } from "vitest";
import cityJson from "../../../../../world/city.json";
import type { CityMap } from "../../store/world";
import { BLOCK, ROAD_W, SIDEWALK_W, buildLayout, cityBlocks } from "../scene/layout";
import { NOISE_N, noiseVolume } from "./noise";
import { grassTufts, woodland } from "./scatter";
import { districtFrame } from "./sphere";
import { CITY_CENTRE } from "./terrain";

const map = cityJson as unknown as CityMap;
const layout = buildLayout(map);

describe("grass blades", () => {
  const tufts = grassTufts(map, layout, 0.3);
  it("grow on lawns, never on streets, paving, buildings or bare plots", () => {
    expect(tufts.length).toBeGreaterThan(1000);
    const inner = BLOCK / 2 - ROAD_W / 2 - SIDEWALK_W;
    for (const t of tufts) {
      const cx = Math.round(t.x / BLOCK) * BLOCK;
      const cz = Math.round(t.z / BLOCK) * BLOCK;
      expect(Math.max(Math.abs(t.x - cx), Math.abs(t.z - cz))).toBeLessThan(inner);
      expect(cx === 0 && cz === 0).toBe(false); // the plaza is paved
      for (const b of layout.buildings) expect(Math.abs(t.x - b.x) < b.w / 2 && Math.abs(t.z - b.z) < b.d / 2).toBe(false);
      for (const f of map.features ?? []) if (f.w && f.d) expect(Math.abs(t.x - f.x) < f.w / 2 && Math.abs(t.z - f.z) < f.d / 2).toBe(false);
    }
  });
});

describe("woodland", () => {
  const frame = districtFrame(CITY_CENTRE.lat, CITY_CENTRE.lon);
  const local = (blocks: ReadonlySet<string>) =>
    woodland(frame, blocks, 600).map((t) => t.pos.clone().sub(frame.origin).applyQuaternion(frame.quaternion.clone().invert()));
  it("surrounds the city and is cleared as the city grows", () => {
    const blocks = cityBlocks(map);
    expect(blocks.size).toBe(49);
    const before = local(blocks);
    expect(before.length).toBeGreaterThan(200);
    for (const p of before) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeGreaterThan(145);
    const grown = new Set(blocks);
    for (let b = -3; b <= 3; b++) grown.add(`4,${b}`);
    const after = local(grown);
    expect(after.length).toBeLessThan(before.length);
    for (const p of after) expect(p.x > 140 && p.x < 185 && Math.abs(p.z) < 145).toBe(false);
  });
});

describe("noise volume", () => {
  it("varies, and wraps around without a seam", () => {
    const v = noiseVolume();
    const at = (x: number, y: number, z: number) => v[4 * (x + NOISE_N * (y + NOISE_N * z))];
    let step = 0;
    let seam = 0;
    let lo = 255;
    let hi = 0;
    for (let a = 0; a < NOISE_N; a++) {
      for (let b = 0; b < NOISE_N; b++) {
        step = Math.max(step, Math.abs(at(30, a, b) - at(31, a, b)));
        seam = Math.max(seam, Math.abs(at(NOISE_N - 1, a, b) - at(0, a, b)));
        lo = Math.min(lo, at(5, a, b));
        hi = Math.max(hi, at(5, a, b));
      }
    }
    expect(hi - lo).toBeGreaterThan(100);
    expect(seam).toBeLessThan(step * 1.6);
  });
});
