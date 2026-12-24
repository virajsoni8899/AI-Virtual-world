/** Automatic quality: start high, step down when the measured frame rate is too low. */

export type Tier = "low" | "medium" | "high";

export interface TierSettings {
  dpr: number;
  shadows: boolean;
  shadowMap: number;
  /** Grass, flowers and other small growth. */
  plants: boolean;
  /** Window frames, sills, railings and other small parts. */
  trim: boolean;
}

export const TIERS: Record<Tier, TierSettings> = {
  low: { dpr: 0.8, shadows: false, shadowMap: 0, plants: false, trim: false },
  medium: { dpr: 1.25, shadows: true, shadowMap: 1024, plants: true, trim: true },
  high: { dpr: 2, shadows: true, shadowMap: 2048, plants: true, trim: true },
};

const WARMUP_MS = 1500; // a new GL context compiles shaders: ignore its first frames
const FIRST_CHECK_MS = 3000;
const CHECK_EVERY_MS = 10000;
const DOWN_FROM_HIGH_FPS = 50;
const DOWN_FROM_MEDIUM_FPS = 40;

const WORTH_IT = 1.15; // a plainer picture must be at least this much faster to be kept

/** Decisions are based on frame time actually observed (visible frames only), never on page
 * time, so a slow start or a hidden tab can't trigger a drop. */
export class QualityController {
  private auto: Tier = "high";
  private samples: number[] = [];
  private warmupLeft = WARMUP_MS;
  private collected = 0;
  private needed = FIRST_CHECK_MS;
  /** The step down being tried out. */
  private trial: { from: Tier; fps: number } | null = null;
  /** Set when a step down did not help: something else sets the pace. Only try again well below it. */
  private pace = Infinity;

  get tier(): Tier {
    return this.auto;
  }

  /** Record one frame's duration. Frames while the page is hidden are ignored. */
  sample(frameMs: number, visible: boolean): void {
    if (!visible || frameMs <= 0) return;
    if (this.warmupLeft > 0) {
      this.warmupLeft -= frameMs;
      return;
    }
    this.samples.push(frameMs);
    this.collected += frameMs;
  }

  /** Decide the tier; call once per frame. */
  tick(): Tier {
    if (this.collected < this.needed || this.samples.length < 30) return this.auto;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const fps = 1000 / sorted[Math.floor(sorted.length / 2)]; // median: one spike can't decide
    this.samples = [];
    this.collected = 0;
    this.needed = CHECK_EVERY_MS;
    if (this.trial && fps < this.trial.fps * WORTH_IT) {
      this.auto = this.trial.from;
      this.pace = this.trial.fps;
      this.trial = null;
      return this.auto;
    }
    this.trial = null;
    const enough = Math.min(this.auto === "high" ? DOWN_FROM_HIGH_FPS : DOWN_FROM_MEDIUM_FPS, this.pace * 0.75);
    if (this.auto !== "low" && fps < enough) {
      this.trial = { from: this.auto, fps };
      this.auto = this.auto === "high" ? "medium" : "low";
      this.needed = FIRST_CHECK_MS;
    }
    return this.auto;
  }
}
