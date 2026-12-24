import { describe, expect, it } from "vitest";
import { QualityController, type Tier } from "./quality";

/** Let `s` seconds go by at the frame rate each tier would give. */
function run(q: QualityController, s: number, fps: (t: Tier) => number): Tier {
  for (let ms = 0; ms < s * 1000;) {
    const frame = 1000 / fps(q.tier);
    q.sample(frame, true);
    q.tick();
    ms += frame;
  }
  return q.tier;
}

describe("automatic quality", () => {
  it("keeps the best picture while it is smooth", () => {
    expect(run(new QualityController(), 60, () => 60)).toBe("high");
  });

  it("steps down as far as it helps", () => {
    expect(run(new QualityController(), 60, (t) => ({ high: 20, medium: 30, low: 55 })[t])).toBe("low");
    expect(run(new QualityController(), 60, (t) => ({ high: 30, medium: 58, low: 60 })[t])).toBe("medium");
  });

  it("puts the better picture back when a plainer one is no faster", () => {
    const q = new QualityController(); // a screen or browser that never shows more than 33 a second
    expect(run(q, 30, () => 33)).toBe("high");
    expect(run(q, 60, () => 33)).toBe("high");
  });

  it("tries again if it gets much slower later", () => {
    const q = new QualityController();
    run(q, 30, () => 33);
    expect(run(q, 40, (t) => (t === "high" ? 15 : 45))).toBe("medium");
  });

  it("does not judge by frames of a hidden page", () => {
    const q = new QualityController();
    for (let i = 0; i < 500; i++) q.sample(1000, false);
    expect(q.tick()).toBe("high");
  });
});
