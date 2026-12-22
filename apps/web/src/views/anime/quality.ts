/** Automatic quality: start high, step down when the measured frame rate is too low. */

export type Tier = "low" | "medium" | "high";

export interface TierSettings {
  dpr: number;
  shadows: boolean;
  shadowMap: number;
  outlines: boolean; // outlines on buildings, trees, characters
  outlinesSmall: boolean; // outlines on small props (lamps, benches, signs)
  bloom: boolean;
}

export const TIERS: Record<Tier, TierSettings> = {
  low: { dpr: 1, shadows: false, shadowMap: 0, outlines: true, outlinesSmall: false, bloom: false },
  medium: { dpr: 1.25, shadows: true, shadowMap: 1024, outlines: true, outlinesSmall: true, bloom: false },
  high: { dpr: 2, shadows: true, shadowMap: 2048, outlines: true, outlinesSmall: true, bloom: true },
};

const FIRST_CHECK_MS = 3000;
const CHECK_EVERY_MS = 10000;
const DOWN_FROM_HIGH_FPS = 50;
const DOWN_FROM_MEDIUM_FPS = 40;

export class QualityController {
  private auto: Tier;
  private manual: Tier | null = null;
  private samples: number[] = [];
  private nextCheck = FIRST_CHECK_MS;

  constructor(start: Tier = "high") {
    this.auto = start;
  }

  get tier(): Tier {
    return this.manual ?? this.auto;
  }

  /** Record one frame's duration. Frames while the page is hidden are ignored. */
  sample(frameMs: number, visible: boolean): void {
    if (visible && frameMs > 0) this.samples.push(frameMs);
  }

  override(t: Tier | null): void {
    this.manual = t;
  }

  /** Decide the tier; call once per frame with the current time. */
  tick(nowMs: number): Tier {
    if (this.manual || nowMs < this.nextCheck || this.samples.length < 10) return this.tier;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const fps = 1000 / sorted[Math.floor(sorted.length / 2)]; // median: one spike can't decide
    if (this.auto === "high" && fps < DOWN_FROM_HIGH_FPS) this.auto = "medium";
    else if (this.auto === "medium" && fps < DOWN_FROM_MEDIUM_FPS) this.auto = "low";
    this.samples = [];
    this.nextCheck = nowMs + CHECK_EVERY_MS;
    return this.tier;
  }
}
