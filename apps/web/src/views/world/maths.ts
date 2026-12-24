/** Small maths shared by everything that draws the world. */
import * as THREE from "three";

export const TAU = Math.PI * 2;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ss = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const C = (hex: THREE.ColorRepresentation) => new THREE.Color(hex);

/** Repeatable random numbers: the same seed always builds the same place. */
export class Rng {
  constructor(private seed: number) {}
  next = () => ((this.seed = (this.seed * 16807) % 2147483647) - 1) / 2147483646;
  range = (a: number, b: number) => a + this.next() * (b - a);
  pick = <T>(list: readonly T[]): T => list[Math.floor(this.next() * list.length)];
}

export function hashText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) % 2147483646 || 1;
}

const hash = (x: number, y: number, z: number) => {
  let h = (x * 374761393 + y * 668265263 + z * 1440662683) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  let a = x - i;
  let b = y - j;
  let c = z - k;
  a = a * a * (3 - 2 * a);
  b = b * b * (3 - 2 * b);
  c = c * c * (3 - 2 * c);
  const f = (q: number) =>
    mix(mix(hash(i, j, k + q), hash(i + 1, j, k + q), a), mix(hash(i, j + 1, k + q), hash(i + 1, j + 1, k + q), a), b);
  return mix(f(0), f(1), c) * 2 - 1;
}

export function fbm(d: THREE.Vector3, f: number, n: number): number {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < n; i++) {
    s += a * noise(d.x * f + i * 9.1, d.y * f - i * 5.3, d.z * f + i * 3.7);
    f *= 2.05;
    a *= 0.5;
  }
  return s;
}
