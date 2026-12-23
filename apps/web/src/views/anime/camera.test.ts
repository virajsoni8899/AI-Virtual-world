import { describe, expect, it } from "vitest";
import { PITCH_DEG, YAWS_DEG, clampViewWidth, frustumFor, isoOffset } from "./camera";
import { QualityController, TIERS } from "./quality";

describe("camera", () => {
  it("uses four diagonal views", () => {
    expect(YAWS_DEG).toEqual([45, 135, 225, 315]);
  });

  it("isoOffset sits on the diagonal at the fixed pitch", () => {
    const [x, y, z] = isoOffset(0, 200);
    expect(x).toBeCloseTo(z);
    expect(y).toBeGreaterThan(0);
    const pitch = (Math.atan(y / Math.hypot(x, z)) * 180) / Math.PI;
    expect(pitch).toBeCloseTo(PITCH_DEG);
    expect(Math.hypot(x, y, z)).toBeCloseTo(200);
  });

  it("each view is a quarter turn from the previous", () => {
    const [x0, , z0] = isoOffset(0);
    const [x1, , z1] = isoOffset(1);
    expect(x0 * x1 + z0 * z1).toBeCloseTo(0); // perpendicular in plan view
    expect(isoOffset(4)).toEqual(isoOffset(0)); // wraps
  });

  it("frustumFor gives the requested width", () => {
    const f = frustumFor(100, 2);
    expect(f.right - f.left).toBeCloseTo(100);
    expect(f.top - f.bottom).toBeCloseTo(50);
  });

  it("frustumFor keeps world scale on resize", () => {
    const f = frustumFor(100, 0.5); // tall, narrow pane
    expect(f.right - f.left).toBeCloseTo(100);
    expect(f.top - f.bottom).toBeCloseTo(200);
  });

  it("clamps the zoom range", () => {
    expect(clampViewWidth(10)).toBe(25);
    expect(clampViewWidth(999)).toBe(140);
    expect(clampViewWidth(60)).toBe(60);
  });
});

describe("quality controller", () => {
  const feed = (q: QualityController, fps: number, seconds: number, startMs: number) => {
    const frame = 1000 / fps;
    let t = startMs;
    for (let i = 0; i < seconds * fps; i++) {
      q.sample(frame, true);
      t += frame;
    }
    return t;
  };

  it("has the three tiers from the design", () => {
    expect(TIERS.low).toMatchObject({ dpr: 1, shadows: false, bloom: false, outlinesSmall: false });
    expect(TIERS.medium).toMatchObject({ dpr: 1.25, shadows: true, bloom: false, outlines: true });
    expect(TIERS.high).toMatchObject({ dpr: 2, shadows: true, bloom: true });
  });

  it("steps down when slow, and never back up on its own", () => {
    const q = new QualityController("high");
    let t = feed(q, 30, 5, 0); // 1.5 s warm-up + >3 s measured
    expect(q.tick(t)).toBe("medium");
    t = feed(q, 35, 10.5, t);
    expect(q.tick(t)).toBe("low");
    t = feed(q, 60, 20, t);
    expect(q.tick(t)).toBe("low");
  });

  it("keeps high when fast enough", () => {
    const q = new QualityController("high");
    const t = feed(q, 58, 4.5, 0);
    expect(q.tick(t)).toBe("high");
  });

  it("ignores samples while the page is hidden / single spikes", () => {
    const q = new QualityController("high");
    for (let i = 0; i < 200; i++) q.sample(16.7, true);
    q.sample(500, true); // one long frame (tab switch, GC)
    for (let i = 0; i < 50; i++) q.sample(400, false); // hidden page
    expect(q.tick(3500)).toBe("high");
  });

  it("manual override wins and can be cleared", () => {
    const q = new QualityController("high");
    q.override("low");
    expect(q.tick(10)).toBe("low");
    q.override(null);
    const t = feed(q, 60, 4.5, 10);
    expect(q.tick(t)).toBe("high");
  });
});

describe("quality controller warm-up (review I1)", () => {
  it("ignores the slow first frames of a new GL context", () => {
    const q = new QualityController("high");
    for (let i = 0; i < 25; i++) q.sample(100, true); // 2.5 s of shader-compile frames
    for (let i = 0; i < 5; i++) q.sample(16.7, true);
    expect(q.tick(10_000_000)).toBe("high"); // warm-up is discarded; not enough frames yet
  });

  it("waits for 3 s of frames, not 3 s of page time", () => {
    const q = new QualityController("high");
    for (let i = 0; i < 20; i++) q.sample(33, true); // under a second of frames
    expect(q.tick(10_000_000)).toBe("high");
  });

  it("clears its samples when the user overrides", () => {
    const q = new QualityController("high");
    q.override("low");
    for (let i = 0; i < 1000; i++) q.sample(40, true); // slow frames while on manual Low
    q.override(null);
    for (let i = 0; i < 300; i++) q.sample(16.7, true); // 5 s at 60 fps after going back to Auto
    expect(q.tick(10_000_000)).toBe("high");
  });
});
