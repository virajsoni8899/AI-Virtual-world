/** One camera from space down to the street. Plain state and maths; the engine moves the real one. */
import type * as THREE from "three";
import { PLACES, type PlaceId, R, type Spot, type View, dirAt, direction, flatAt } from "./globe";
import { V, clamp, mix, ss } from "./maths";

export type ViewId = "world" | PlaceId;

interface Pose {
  dir: THREE.Vector3;
  alt: number;
  yaw: number;
  pitch: number;
  lift: number;
  sun: THREE.Vector3;
}

export interface Box {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}

/** Whom the camera follows: flat harbour metres and the way they face (degrees, 0 = north). */
export interface Target {
  x: number;
  z: number;
  yaw: number;
  /** The building they are in, which may not hide itself. */
  inside: string | null;
}

export const SPACE = {
  name: "One world",
  line: "Six places so far, joined by rail, sea and air. Everything else is open land for agents to settle.",
  up: direction(4, -9),
  view: { alt: 2750, yaw: 0, pitch: 90, lift: 0 },
  sun: direction(24, -42),
};
const MIN_ALT = 14;
const MAX_ALT = 3800;
const FLIGHT_S = 3.4;

const pitchFor = (alt: number) => mix(20, 90, ss(Math.log(130), Math.log(1500), Math.log(alt)));
const turnTo = (from: number, to: number) => to - from - 360 * Math.round((to - from) / 360);

export function sunFor(p: Spot, [height, side]: View["sun"]): THREE.Vector3 {
  const a = (height * Math.PI) / 180;
  const b = (side * Math.PI) / 180;
  return p.up
    .clone()
    .multiplyScalar(Math.sin(a))
    .addScaledVector(p.east, Math.cos(a) * Math.sin(b))
    .addScaledVector(p.south, -Math.cos(a) * Math.cos(b))
    .normalize();
}

/** The lowest pitch, from `want` upwards, at which no building stands between camera and target. */
export function clearPitch(
  t: Target,
  yaw: number,
  dist: number,
  want: number,
  boxes: readonly Box[],
  margin = 1.2,
): number {
  const a = (yaw * Math.PI) / 180;
  const near = boxes.filter((b) => b.id !== t.inside && Math.hypot(b.x - t.x, b.z - t.z) < dist + 16);
  for (let pitch = want; pitch < 86; pitch += 3) {
    const p = (pitch * Math.PI) / 180;
    let clear = true;
    for (let s = 1.5; s <= dist && clear; s += 1.5) {
      const x = t.x - Math.sin(a) * Math.cos(p) * s;
      const z = t.z + Math.cos(a) * Math.cos(p) * s;
      const y = 1.6 + Math.sin(p) * s;
      clear = !near.some(
        (b) => y < b.h + margin && Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin,
      );
    }
    if (clear) return pitch;
  }
  return 86;
}

export class WorldCamera {
  pose: Pose;
  here: ViewId = "world";
  private flight: { to: Pose; from: Pose; t: number } | null = null;
  private turning = 0;
  private following = false;
  /** Still closing in on the followed agent; a zoom by the viewer ends it. */
  private arriving = false;
  private inside: string | null = null;
  private aspect = 1.6;
  /** What the viewer added to the following camera by dragging. */
  private look = { yaw: 0, pitch: 0 };
  readonly forward = V();
  private readonly north = V();
  private readonly east = V();

  constructor(start: ViewId = "world") {
    this.pose = this.goal(start);
    this.here = start;
  }

  setAspect(aspect: number): void {
    this.aspect = aspect;
  }

  private goal(id: ViewId): Pose {
    if (id === "world") {
      const { view, up, sun } = SPACE;
      return { ...view, alt: view.alt * Math.max(1, 0.98 / this.aspect), dir: up.clone(), sun: sun.clone() };
    }
    const p = PLACES[id];
    const { alt, yaw, pitch, lift } = p.view;
    return { alt, yaw, pitch, lift, dir: p.up.clone(), sun: sunFor(p, p.view.sun) };
  }

  go(id: ViewId): void {
    this.following = false;
    const from = { ...this.pose, dir: this.pose.dir.clone(), sun: this.pose.sun.clone() };
    const to = this.goal(id);
    from.yaw = to.yaw - turnTo(from.yaw, to.yaw);
    this.flight = { from, to, t: 0 };
    this.here = id;
  }

  /** Arrive at once, without flying. */
  jump(id: ViewId): void {
    this.flight = null;
    this.pose = this.goal(id);
    this.here = id;
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  turn(degrees: number): void {
    if (this.following) this.look.yaw += degrees;
    else this.turning += degrees;
  }

  drag(dx: number, dy: number, rotate: boolean, screenHeight: number): void {
    this.flight = null;
    if (this.following) {
      this.look.yaw += dx * 0.3;
      this.look.pitch = clamp(this.look.pitch + dy * 0.2, -30, 60);
      return;
    }
    const s = this.pose;
    if (rotate) {
      s.yaw += dx * 0.3;
      s.pitch = clamp(s.pitch + dy * 0.2, 6, 90);
      return;
    }
    this.basis();
    const k = (0.77 * Math.min(s.alt, 1500)) / screenHeight / R;
    const side = V().crossVectors(this.forward, s.dir);
    s.dir
      .addScaledVector(side, -dx * k)
      .addScaledVector(this.forward, dy * k)
      .normalize();
    s.dir.y = clamp(s.dir.y, -0.985, 0.985);
    s.dir.normalize();
  }

  zoom(deltaY: number): void {
    this.flight = null;
    this.arriving = false;
    const s = this.pose;
    s.alt = clamp(s.alt * Math.exp(clamp(deltaY, -200, 200) * 0.0014), MIN_ALT, this.following ? 90 : MAX_ALT);
    if (this.following) return;
    s.pitch += (pitchFor(s.alt) - s.pitch) * 0.18;
    s.lift += ((s.alt > 400 ? 0 : 10) - s.lift) * 0.1;
  }

  /** Move on by `dt` seconds; `target` is the agent to stay with, if any. */
  update(dt: number, target: Target | null, boxes: readonly Box[], idle: boolean): void {
    const s = this.pose;
    if (target) this.follow(dt, target, boxes);
    else if (this.following) {
      this.following = false;
      s.lift = 4;
    }
    const f = this.flight;
    if (f) {
      f.t = Math.min(1, f.t + dt / FLIGHT_S);
      const k = ss(0, 1, f.t);
      const arc = Math.sin(k * Math.PI);
      s.dir.copy(f.from.dir).lerp(f.to.dir, k).normalize();
      s.alt = Math.exp(mix(Math.log(f.from.alt), Math.log(f.to.alt), k)) + arc * f.from.dir.angleTo(f.to.dir) * 700;
      s.yaw = mix(f.from.yaw, f.to.yaw, k);
      s.pitch = mix(f.from.pitch, f.to.pitch, k);
      s.lift = mix(f.from.lift, f.to.lift, k);
      if (f.to.pitch < 90 && f.from.pitch < 90) s.pitch = mix(s.pitch, 55, arc * 0.7);
      s.sun.copy(f.from.sun).lerp(f.to.sun, k).normalize();
      if (f.t === 1) this.flight = null;
    } else if (!target && idle && this.here === "world" && s.alt > 2000) s.dir.applyAxisAngle(UP, dt * 0.006);
    if (this.turning) {
      const d = this.turning * Math.min(1, dt * 6);
      s.yaw += d;
      this.turning = Math.abs(this.turning) < 0.1 ? 0 : this.turning - d;
    }
    this.basis();
  }

  private follow(dt: number, t: Target, boxes: readonly Box[]): void {
    const s = this.pose;
    const p = PLACES.harbour;
    const dir = dirAt(p, t.x, t.z);
    if (!this.following) {
      this.following = true;
      this.flight = null;
      this.turning = 0;
      this.look = { yaw: 0, pitch: 0 };
      this.here = "harbour";
      this.arriving = true;
    }
    if (t.inside !== this.inside) this.arriving = true;
    this.inside = t.inside;
    const dist = t.inside ? 40 : 22;
    const far = s.dir.angleTo(dir) * R;
    const ease = 1 - Math.exp(-dt * (far > 40 || s.alt > 95 ? 2.4 : 5));
    s.dir.lerp(dir, ease).normalize();
    if (this.arriving) {
      s.alt += (dist - s.alt) * (1 - Math.exp(-dt * 2.4));
      this.arriving = Math.abs(s.alt - dist) > 0.2;
    }
    const yaw = t.yaw + this.look.yaw;
    s.yaw += turnTo(s.yaw, yaw) * (1 - Math.exp(-dt * 1.8));
    const want = clamp((t.inside ? 34 : 24) + this.look.pitch, 8, 85);
    s.pitch += (clearPitch(t, s.yaw, Math.min(s.alt, 95), want, boxes) - s.pitch) * (1 - Math.exp(-dt * 3));
    s.lift += ((t.inside ? 4 : 1.8) - s.lift) * ease;
    s.sun.lerp(sunFor(p, p.view.sun), ease).normalize();
  }

  /** Flat harbour metres under the middle of the view, or null when looking elsewhere. */
  overHarbour(): { x: number; z: number } | null {
    const at = flatAt(PLACES.harbour, this.pose.dir);
    return at && Math.hypot(at.x, at.z) < PLACES.harbour.rad * 1.4 ? at : null;
  }

  private basis(): void {
    const { dir, yaw } = this.pose;
    this.north.set(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    this.east.crossVectors(this.north, dir);
    const a = (yaw * Math.PI) / 180;
    this.forward.copy(this.north).multiplyScalar(Math.cos(a)).addScaledVector(this.east, Math.sin(a));
  }
}
const UP = V(0, 1, 0);
