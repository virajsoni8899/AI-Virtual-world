/** A small block of soft 3D noise that repeats seamlessly. Shaders read it instead of computing
 * noise for every pixel, which keeps natural-looking ground cheap on modest graphics cards. */
export const NOISE_N = 64;

let volume: Uint8Array<ArrayBuffer> | null = null;

/** RGBA bytes, four independent noises, NOISE_N cubed. */
export function noiseVolume(): Uint8Array<ArrayBuffer> {
  if (volume) return volume;
  const n = NOISE_N;
  const out = new Float32Array(n * n * n * 4);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let amp = 1;
  for (const period of [4, 8, 16, 32]) {
    const lattice = Float32Array.from({ length: period ** 3 * 4 }, rnd);
    const cell = n / period;
    const axis = Array.from({ length: n }, (_, i) => {
      const f = (i % cell) / cell;
      const a = Math.floor(i / cell);
      return { a, b: (a + 1) % period, t: f * f * (3 - 2 * f) };
    });
    let o = 0;
    for (const z of axis)
      for (const y of axis) {
        const y0z0 = period * (y.a + period * z.a), y1z0 = period * (y.b + period * z.a);
        const y0z1 = period * (y.a + period * z.b), y1z1 = period * (y.b + period * z.b);
        for (const x of axis)
          for (let c = 0; c < 4; c++) {
            const mix = (row: number) => lattice[4 * (row + x.a) + c] * (1 - x.t) + lattice[4 * (row + x.b) + c] * x.t;
            const near = mix(y0z0) * (1 - y.t) + mix(y1z0) * y.t;
            const far = mix(y0z1) * (1 - y.t) + mix(y1z1) * y.t;
            out[o++] += amp * (near * (1 - z.t) + far * z.t);
          }
      }
    amp *= 0.5;
  }
  // stretch the middle of the range over the full byte, so thresholds in the shaders are easy
  volume = Uint8Array.from(out, (v) => Math.max(0, Math.min(255, ((v / 1.875 - 0.5) * 1.7 + 0.5) * 255)));
  return volume;
}
