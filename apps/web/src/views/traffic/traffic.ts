/** City traffic as pure maths (no three.js): cars drive on the right, keep their distance, take
 * turns at junctions and stop for people on zebra crossings.
 *
 * It runs in the viewer, not in the world server: cars are scenery that reacts to agents. */
import type { RoadMap } from "../../store/world";

const CAR_HALF = 1.8;
const GAP = CAR_HALF * 2 + 1.6; // centre to centre when queueing
const V_LANE = 7.5; // m/s
const V_TURN = 4;
const ACCEL = 3;
const BRAKE = 4.5;

export interface Walker {
  x: number;
  z: number;
  walking: boolean;
}

export interface Car {
  id: number;
  from: string;
  to: string;
  next: string;
  s: number; // metres along the lane, or along the turn
  turning: boolean;
  v: number;
  x: number;
  z: number;
  rot: number; // rotation about y; the car model points along +x
}

interface Pt {
  x: number;
  z: number;
}
interface Lane {
  start: Pt;
  end: Pt;
  dir: Pt;
  len: number;
}

export class Traffic {
  readonly cars: Car[] = [];
  private nodes = new Map<string, Pt>();
  private out = new Map<string, string[]>();
  private lanes = new Map<string, Lane>();
  private held = new Map<string, number>(); // junction -> car crossing it
  private half: number;
  private seed: number;

  constructor(private roads: RoadMap, count: number, seed = 1) {
    this.half = roads.width / 2;
    this.seed = seed * 7919 + 13;
    for (const n of roads.nodes) {
      this.nodes.set(n.id, n);
      this.out.set(n.id, []);
    }
    for (const [a, b] of roads.edges) {
      this.addLane(a, b);
      this.addLane(b, a);
    }
    const keys = [...this.lanes.keys()];
    while (this.cars.length < count && keys.length) {
      const [key] = keys.splice(Math.floor(this.random() * keys.length), 1);
      const [from, to] = key.split(">");
      const c: Car = { id: this.cars.length, from, to, next: "", s: 0, turning: false, v: 0, x: 0, z: 0, rot: 0 };
      c.s = this.lane(from, to).len / 2;
      c.next = this.pickNext(from, to);
      this.place(c);
      this.cars.push(c);
    }
  }

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private addLane(a: string, b: string) {
    const p = this.nodes.get(a)!;
    const q = this.nodes.get(b)!;
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const dir = { x: (q.x - p.x) / len, z: (q.z - p.z) / len };
    const off = this.roads.width / 4;
    const right = { x: -dir.z * off, z: dir.x * off };
    this.out.get(a)!.push(b);
    this.lanes.set(`${a}>${b}`, {
      start: { x: p.x + dir.x * this.half + right.x, z: p.z + dir.z * this.half + right.z },
      end: { x: q.x - dir.x * this.half + right.x, z: q.z - dir.z * this.half + right.z },
      dir,
      len: len - this.half * 2,
    });
  }

  private lane(a: string, b: string): Lane {
    return this.lanes.get(`${a}>${b}`)!;
  }

  private pickNext(from: string, to: string): string {
    const all = this.out.get(to)!;
    const options = all.length > 1 ? all.filter((n) => n !== from) : all;
    return options[Math.floor(this.random() * options.length)];
  }

  /** The curve through a junction: a quadratic Bézier between the two lanes. */
  private turn(c: Car): { p0: Pt; p1: Pt; p2: Pt; len: number } {
    const a = this.lane(c.from, c.to);
    const b = this.lane(c.to, c.next);
    const ahead = (b.start.x - a.end.x) * a.dir.x + (b.start.z - a.end.z) * a.dir.z;
    const straight = a.dir.x * b.dir.x + a.dir.z * b.dir.z > 0.9;
    const k = straight ? ahead / 2 : ahead;
    const p1 = { x: a.end.x + a.dir.x * k, z: a.end.z + a.dir.z * k };
    const chord = Math.hypot(b.start.x - a.end.x, b.start.z - a.end.z);
    const legs = Math.hypot(p1.x - a.end.x, p1.z - a.end.z) + Math.hypot(b.start.x - p1.x, b.start.z - p1.z);
    return { p0: a.end, p1, p2: b.start, len: (2 * chord + legs) / 3 };
  }

  private place(c: Car) {
    let dx: number, dz: number;
    if (c.turning) {
      const { p0, p1, p2, len } = this.turn(c);
      const t = Math.min(1, c.s / len);
      const u = 1 - t;
      c.x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
      c.z = u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z;
      dx = u * (p1.x - p0.x) + t * (p2.x - p1.x);
      dz = u * (p1.z - p0.z) + t * (p2.z - p1.z);
    } else {
      const l = this.lane(c.from, c.to);
      c.x = l.start.x + l.dir.x * c.s;
      c.z = l.start.z + l.dir.z * c.s;
      dx = l.dir.x;
      dz = l.dir.z;
    }
    c.rot = Math.atan2(-dz, dx);
  }

  /** Is someone on the zebra where the street `node`-`arm` meets `node` (or stepping onto it)? */
  private crossingBusy(node: string, arm: string, walkers: readonly Walker[]): boolean {
    const l = this.lane(node, arm);
    const n = this.nodes.get(node)!;
    const mid = this.half + this.roads.pavement / 2;
    return walkers.some((w) => {
      const along = (w.x - n.x) * l.dir.x + (w.z - n.z) * l.dir.z;
      const across = Math.abs(-(w.x - n.x) * l.dir.z + (w.z - n.z) * l.dir.x);
      const reach = this.half + (w.walking ? 1.2 : -0.2);
      return Math.abs(along - mid) < this.roads.pavement / 2 + 0.3 && across < reach;
    });
  }

  step(dt: number, walkers: readonly Walker[]): void {
    const byLane = new Map<string, Car[]>();
    for (const c of this.cars) {
      if (c.turning) continue;
      const key = `${c.from}>${c.to}`;
      const list = byLane.get(key);
      if (list) list.push(c);
      else byLane.set(key, [c]);
    }
    for (const c of this.cars) this.drive(c, dt, walkers, byLane);
  }

  private drive(c: Car, dt: number, walkers: readonly Walker[], byLane: Map<string, Car[]>) {
    const lane = this.lane(c.from, c.to);
    const turnLen = this.turn(c).len;
    const stopLine = lane.len - this.roads.pavement - CAR_HALF - 0.6;
    const exitCars = byLane.get(`${c.to}>${c.next}`) ?? [];
    const mine = this.held.get(c.to) === c.id;

    let room = Infinity; // free metres ahead of the car
    let cap = c.turning ? V_TURN : V_LANE;

    if (!c.turning) {
      for (const o of byLane.get(`${c.from}>${c.to}`)!) {
        if (o !== c && !o.turning && o.s > c.s) room = Math.min(room, o.s - c.s - GAP);
      }
      cap = Math.min(cap, Math.sqrt(V_TURN ** 2 + 2 * BRAKE * Math.max(0, lane.len - c.s)));
      if (c.s <= stopLine + 0.01) {
        const near = stopLine - c.s < (c.v * c.v) / (2 * BRAKE) + 2;
        const peopleHere = near && this.crossingBusy(c.to, c.from, walkers);
        if (near && !mine && !this.held.has(c.to) && !peopleHere) {
          const exitClear = exitCars.every((o) => o.s > this.roads.pavement + GAP + CAR_HALF + 1);
          if (exitClear && !this.crossingBusy(c.to, c.next, walkers)) this.held.set(c.to, c.id);
        }
        if (this.held.get(c.to) !== c.id || peopleHere) room = Math.min(room, stopLine - c.s);
      }
    }
    if (c.turning || this.held.get(c.to) === c.id) {
      const toExit = c.turning ? turnLen - c.s : lane.len - c.s + turnLen;
      for (const o of exitCars) if (o !== c) room = Math.min(room, toExit + o.s - GAP);
      if (c.turning && toExit > CAR_HALF && this.crossingBusy(c.to, c.next, walkers)) {
        room = Math.min(room, toExit - CAR_HALF - 0.2);
      }
    }

    cap = Math.min(cap, Math.sqrt(2 * BRAKE * Math.max(0, room)));
    c.v = Math.min(c.v + ACCEL * dt, cap);
    if (room < 0.05) c.v = 0;
    c.s += Math.min(c.v * dt, Math.max(0, room));

    if (!c.turning && c.s >= lane.len) {
      c.s -= lane.len;
      c.turning = true;
    } else if (c.turning && c.s >= turnLen) {
      c.s -= turnLen;
      c.turning = false;
      [c.from, c.to] = [c.to, c.next];
      c.next = this.pickNext(c.from, c.to);
    }
    // let the next car into the junction once we are clear of it and its zebra
    if (!c.turning && c.s > this.roads.pavement + CAR_HALF + 0.3 && this.held.get(c.from) === c.id) {
      this.held.delete(c.from);
    }
    this.place(c);
  }
}
