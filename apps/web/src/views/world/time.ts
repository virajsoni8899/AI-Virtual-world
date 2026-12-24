/** The time of day: where the sun and moon stand, and what light, sky and air look like then.
 * Pure maths; every value is blended between neighbouring hours, so nothing ever jumps. */
import * as THREE from "three";
import { C, V, clamp, mix, ss } from "./maths";

export const SUNRISE = 6.1;
export const SUNSET = 18.5;

export type Period = "Midnight" | "Twilight" | "Sunrise" | "Morning" | "Daytime" | "Golden Hour" | "Sunset" | "Night";
const PERIODS: [number, Period][] = [
  [0, "Midnight"],
  [2, "Night"],
  [4.75, "Twilight"],
  [5.75, "Sunrise"],
  [7.5, "Morning"],
  [11, "Daytime"],
  [16.5, "Golden Hour"],
  [18, "Sunset"],
  [19, "Twilight"],
  [20.25, "Night"],
  [23, "Midnight"],
];
export const PRESETS: { name: string; hour: number }[] = [
  { name: "Sunrise", hour: 6.6 },
  { name: "Morning", hour: 9 },
  { name: "Noon", hour: 12 },
  { name: "Golden Hour", hour: 17.4 },
  { name: "Sunset", hour: 18.3 },
  { name: "Midnight", hour: 0 },
];

/** Any number of hours brought into one day, 0 up to 24. */
export const wrap = (h: number) => ((h % 24) + 24) % 24;
/** The short way round the clock from one time to another, in hours. */
export const hoursTo = (from: number, to: number) => wrap(to - from + 12) - 12;
export const periodOf = (h: number): Period => PERIODS.filter(([from]) => wrap(h) >= from).at(-1)![1];
export function clockText(h: number): string {
  const m = Math.floor(wrap(h) * 60 + 1e-6) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Height above the horizon and compass direction, in degrees. */
export function sunAt(h: number): [number, number] {
  const day = SUNSET - SUNRISE;
  const t = wrap(h - SUNRISE);
  return t < day
    ? [50 * Math.sin((t / day) * Math.PI), mix(112, 248, t / day)]
    : [-46 * Math.sin(((t - day) / (24 - day)) * Math.PI), mix(248, 472, (t - day) / (24 - day))];
}
export function moonAt(h: number): [number, number] {
  const up = 13.4;
  const t = wrap(h - 17.6);
  return t < up
    ? [44 * Math.sin((t / up) * Math.PI), mix(100, 262, t / up)]
    : [-40 * Math.sin(((t - up) / (24 - up)) * Math.PI), mix(262, 460, (t - up) / (24 - up))];
}
/** A direction in the sky as seen by someone standing at `up`, whose north lies towards the pole. */
export function skyward([height, compass]: [number, number], up: THREE.Vector3, out = V()): THREE.Vector3 {
  const a = (height * Math.PI) / 180;
  const b = (compass * Math.PI) / 180;
  const north = V(0, 1, 0).addScaledVector(up, -up.y).normalize();
  const east = V().crossVectors(north, up);
  return out
    .copy(up)
    .multiplyScalar(Math.sin(a))
    .addScaledVector(east, Math.cos(a) * Math.sin(b))
    .addScaledVector(north, Math.cos(a) * Math.cos(b))
    .normalize();
}

/** Everything that depends on the hour. Colours are linear and already carry their strength. */
export interface Mood {
  zenith: THREE.Color;
  horizon: THREE.Color;
  /** Colour of the horizon on the side of the sun. */
  glow: THREE.Color;
  /** Light of the sun, or of the moon once the sun is down. */
  light: THREE.Color;
  /** Light from the open sky, and light thrown back by the ground. */
  sky: THREE.Color;
  ground: THREE.Color;
  cloud: THREE.Color;
  cloudShade: THREE.Color;
  /** Haze with distance, and mist lying low. */
  fog: number;
  mist: number;
  exposure: number;
  /** How far lamps, signs and lanterns are on. */
  lamps: number;
  /** Share of windows with somebody up behind them. */
  windows: number;
  stars: number;
  fireflies: number;
  rays: number;
}

type Row = [
  hour: number,
  colours: [zenith: string, horizon: string, glow: string, sky: string, ground: string, cloud: string, shade: string],
  sun: [string, number],
  numbers: [skyPower: number, fog: number, mist: number, exposure: number, windows: number, rays: number],
];
const NIGHT_CLOUD: [string, string] = ["#5a6a9c", "#1c2650"];
// prettier-ignore
const HOURS: Row[] = [
  [0,    ["#081130", "#223258", "#2b3b64", "#8794c0", "#34364f", ...NIGHT_CLOUD], ["#ff8a50", 0],   [1.35, 1.0, 0.34, 1.12, 0.26, 0]],
  [4.3,  ["#0a1540", "#26386e", "#4a4a80", "#8794c0", "#34364f", ...NIGHT_CLOUD], ["#ff8a50", 0],   [1.30, 1.1, 0.42, 1.12, 0.10, 0]],
  [5.5,  ["#2b3f82", "#a98bb4", "#f2a08c", "#93a0dc", "#5a4d78", "#e8b0b8", "#5c5a94"], ["#ff9a70", 0.7], [1.35, 1.3, 0.44, 1.08, 0.30, 0.2]],
  [6.6,  ["#5688cc", "#f4c4b2", "#ffac72", "#b5c2ec", "#a08494", "#ffd9c8", "#a896c0"], ["#ffb27c", 2.5], [1.40, 1.2, 0.26, 1.04, 0.24, 0.85]],
  [8.2,  ["#4390dc", "#dbe6ea", "#ffe0b4", "#c4dcf6", "#a89a88", "#fff6ea", "#b8c4de"], ["#ffdcae", 3.3], [1.45, 0.9, 0.08, 1.0, 0.05, 0.35]],
  [10,   ["#2f82da", "#cbe5f3", "#eaf0ea", "#cbe4ff", "#a8a08c", "#ffffff", "#bccbe2"], ["#fff0d6", 3.7], [1.45, 0.7, 0.02, 0.98, 0.02, 0.08]],
  [14,   ["#2476d4", "#c0e0f2", "#dcecf0", "#cbe4ff", "#a8a08c", "#ffffff", "#bccbe2"], ["#fff6e6", 3.8], [1.45, 0.7, 0.02, 0.98, 0.02, 0.05]],
  [16.3, ["#3482d2", "#dfe0d4", "#ffe0a4", "#c8daf0", "#a8967c", "#fff4e0", "#b8bcd2"], ["#ffe0aa", 3.6], [1.40, 0.8, 0.04, 1.0, 0.05, 0.35]],
  [17.4, ["#4682c6", "#f3d2a4", "#ffbc5e", "#bcc6e6", "#a88468", "#ffe0b0", "#a890b0"], ["#ffbe68", 3.6], [1.30, 1.0, 0.08, 1.02, 0.22, 1.0]],
  [18.3, ["#465aa6", "#dc9c92", "#ff8648", "#949ada", "#7c5a70", "#ffb090", "#6e5a94"], ["#ff8c50", 2.6], [1.40, 0.8, 0.05, 1.08, 0.55, 0.6]],
  [19.2, ["#263478", "#6a68a4", "#d8848a", "#8a92d6", "#4c4470", "#b080a8", "#40407c"], ["#ff8a50", 0.3], [1.55, 0.85, 0.14, 1.14, 0.72, 0.1]],
  [20.4, ["#0e1b46", "#30416e", "#454a76", "#8794c0", "#34364f", ...NIGHT_CLOUD], ["#ff8a50", 0],   [1.40, 1.1, 0.34, 1.14, 0.66, 0]],
  [22.5, ["#091336", "#25365e", "#2e4068", "#8794c0", "#34364f", ...NIGHT_CLOUD], ["#ff8a50", 0],   [1.35, 1.0, 0.32, 1.13, 0.48, 0]],
];
const TABLE = HOURS.map(([hour, colours, [sun, power], numbers]) => ({
  hour,
  colours: colours.map(C),
  sun: C(sun).multiplyScalar(power),
  numbers,
}));
const MOONLIGHT = C("#bccbee").multiplyScalar(1.2);

export const newMood = (): Mood => ({
  zenith: C("#000"),
  horizon: C("#000"),
  glow: C("#000"),
  light: C("#000"),
  sky: C("#000"),
  ground: C("#000"),
  cloud: C("#000"),
  cloudShade: C("#000"),
  fog: 1,
  mist: 0,
  exposure: 1,
  lamps: 0,
  windows: 0,
  stars: 0,
  fireflies: 0,
  rays: 0,
});

/** Fills `out` with the light and air of an hour. */
export function moodAt(hour: number, out = newMood()): Mood {
  const h = wrap(hour);
  const i = TABLE.filter((r) => r.hour <= h).length - 1;
  const a = TABLE[i];
  const b = TABLE[(i + 1) % TABLE.length];
  const span = wrap(b.hour - a.hour);
  const k = ss(0, 1, (h - a.hour) / span);
  const into = [out.zenith, out.horizon, out.glow, out.sky, out.ground, out.cloud, out.cloudShade];
  into.forEach((c, j) => c.lerpColors(a.colours[j], b.colours[j], k));
  const n = a.numbers.map((v, j) => mix(v, b.numbers[j], k));
  out.sky.multiplyScalar(n[0]);
  out.ground.multiplyScalar(n[0]);
  [, out.fog, out.mist, out.exposure, out.windows, out.rays] = n;
  const up = sunAt(h)[0];
  // the sun hands over to the moon just after it has set, when neither throws a shadow
  if (up > DARK) out.light.lerpColors(a.sun, b.sun, k).multiplyScalar(ss(DARK, 4, up));
  else out.light.copy(MOONLIGHT).multiplyScalar(ss(DARK, DARK - 7, up));
  out.lamps = 1 - ss(-3, 7, up);
  out.stars = ss(-4, -14, up);
  out.fireflies = ss(-3, -11, up);
  return out;
}
/** Sun height at which its light has gone and the moon's begins, in degrees. */
const DARK = -4;
export const lightAt = (hour: number) => (sunAt(hour)[0] > DARK ? sunAt(hour) : moonAt(hour));

/** The hour now, the hour it is moving to, and the running day. */
export class Clock {
  hour: number;
  private goal: number;
  /** Set once somebody has chosen a time; until then each place shows its own. */
  chosen = false;
  playing = false;
  /** Real minutes one whole day takes while it is running. */
  dayMinutes = 5;

  constructor(hour: number) {
    this.hour = this.goal = hour;
  }
  /** Move to a time. The light travels there instead of jumping. */
  set(hour: number, chosen = true): void {
    this.goal = this.hour + hoursTo(this.hour, hour);
    this.chosen = chosen;
  }
  /** The time shown to people: where the clock is going, not the blend on the way there. */
  get shown(): number {
    return wrap(this.goal);
  }
  play(on: boolean): void {
    this.playing = on;
    if (on) this.chosen = true;
    else this.goal = this.hour;
  }
  update(dt: number): void {
    if (this.playing) this.goal += (dt * 24) / (this.dayMinutes * 60);
    const left = this.goal - this.hour;
    const step = this.playing && Math.abs(left) < 0.05 ? left : left * (1 - Math.exp(-dt * 2.6));
    this.hour += Math.abs(left) < 1e-4 ? left : clamp(step, -9 * dt, 9 * dt);
    if (this.hour >= 48 || this.hour < -24) {
      const w = wrap(this.hour) - this.hour;
      this.hour += w;
      this.goal += w;
    }
  }
}
