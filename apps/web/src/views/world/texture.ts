/** One small repeating texture, worked out once, that all surfaces take their detail from:
 * red = craggy rock, green = soft patches, blue = fine grain, alpha = long fibres. */
import * as THREE from "three";
import { mix } from "./maths";

const N = 256;

function layer(cellsX: number, cellsY: number, seed: number): Float32Array {
  const value = (i: number, j: number) => {
    let h = Math.imul(i % cellsX, 374761393) + Math.imul(j % cellsY, 668265263) + Math.imul(seed, 1440662683);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = (x / N) * cellsX;
      const v = (y / N) * cellsY;
      const [i, j] = [Math.floor(u), Math.floor(v)];
      let [a, b] = [u - i, v - j];
      a = a * a * (3 - 2 * a);
      b = b * b * (3 - 2 * b);
      out[y * N + x] = mix(mix(value(i, j), value(i + 1, j), a), mix(value(i, j + 1), value(i + 1, j + 1), a), b);
    }
  return out;
}

export function detailTexture(): THREE.DataTexture {
  const crag = [4, 9, 19, 41, 83].map((c, i) => layer(c, c, i + 1));
  const soft = [3, 7, 15].map((c, i) => layer(c, c, i + 11));
  const grain = [64, 128].map((c, i) => layer(c, c, i + 21));
  const fibre = [
    [3, 48],
    [6, 110],
  ].map(([a, b], i) => layer(a, b, i + 31));
  const data = new Uint8Array(N * N * 4);
  for (let q = 0; q < N * N; q++) {
    let r = 0;
    let k = 0.5;
    for (const l of crag) {
      r += k * (1 - Math.abs(l[q] * 2 - 1));
      k *= 0.55;
    }
    data[q * 4] = Math.min(255, r * 235);
    data[q * 4 + 1] = (soft[0][q] * 0.5 + soft[1][q] * 0.3 + soft[2][q] * 0.2) * 255;
    data[q * 4 + 2] = (grain[0][q] * 0.5 + grain[1][q] * 0.5) * 255;
    data[q * 4 + 3] = (fibre[0][q] * 0.45 + fibre[1][q] * 0.55) * 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  t.needsUpdate = true;
  return t;
}
