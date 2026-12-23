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

const WARMUP_MS = 1500; // a new GL context compiles shaders: ignore its first frames
const FIRST_CHECK_MS = 3000;
const CHECK_EVERY_MS = 10000;
const DOWN_FROM_HIGH_FPS = 50;
const DOWN_FROM_MEDIUM_FPS = 40;

/** Decisions are based on frame time actually observed (visible frames only), never on page
 * time, so a slow start, a hidden tab or a manual override can't trigger a drop. */
export class QualityController {
  private auto: Tier;
  private manual: Tier | null = null;
  private samples: number[] = [];
  private warmupLeft = WARMUP_MS;
  private collected = 0;
  private needed = FIRST_CHECK_MS;

  constructor(start: Tier = "high") {
    this.auto = start;
  }

  get tier(): Tier {
    return this.manual ?? this.auto;
  }

  /** Record one frame's duration. Frames while the page is hidden or on manual are ignored. */
  sample(frameMs: number, visible: boolean): void {
    if (!visible || frameMs <= 0 || this.manual) return;
    if (this.warmupLeft > 0) {
      this.warmupLeft -= frameMs;
      return;
    }
    this.samples.push(frameMs);
    this.collected += frameMs;
  }

  override(t: Tier | null): void {
    this.manual = t;
    this.samples = [];
    this.collected = 0;
    this.warmupLeft = WARMUP_MS;
    this.needed = FIRST_CHECK_MS;
  }

  /** Decide the tier; call once per frame. (`nowMs` is accepted for call-site symmetry.) */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  tick(_nowMs: number): Tier {
    if (this.manual || this.collected < this.needed || this.samples.length < 30) return this.tier;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const fps = 1000 / sorted[Math.floor(sorted.length / 2)]; // median: one spike can't decide
    if (this.auto === "high" && fps < DOWN_FROM_HIGH_FPS) this.auto = "medium";
    else if (this.auto === "medium" && fps < DOWN_FROM_MEDIUM_FPS) this.auto = "low";
    this.samples = [];
    this.collected = 0;
    this.needed = CHECK_EVERY_MS;
    return this.tier;
  }
}
