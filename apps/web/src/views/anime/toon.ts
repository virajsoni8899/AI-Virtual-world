/** Shared cel-shading materials. One 3-step gradient for everything; materials cached by colour. */
import * as THREE from "three";

export const INK = "#2b2d42";
export const PALETTE = {
  grass: "#8fd17a",
  grassPark: "#a5e08c",
  road: "#6c7384",
  marking: "#ffffff",
  pavement: "#efe3d0",
  plaza: "#f6ead8",
  path: "#ead9bd",
  water: "#7fd3ff",
  square: "#e7defc",
};

let gradient: THREE.DataTexture | null = null;

/** Three flat light steps: shadow, mid, lit. Nearest filtering keeps the bands crisp. */
export function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  const steps = new Uint8Array([165, 165, 165, 255, 215, 215, 215, 255, 255, 255, 255, 255]); // soft, bright cel bands
  gradient = new THREE.DataTexture(steps, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

const cache = new Map<string, THREE.Material>();

export function toonMaterial(
  color: string,
  opts: { emissive?: string; transparent?: boolean; opacity?: number; vertexColors?: boolean } = {},
): THREE.MeshToonMaterial {
  const key = JSON.stringify([color, opts]);
  const hit = cache.get(key);
  if (hit) return hit as THREE.MeshToonMaterial;
  const m = new THREE.MeshToonMaterial({
    color,
    gradientMap: toonGradient(),
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color("#000000"),
    emissiveIntensity: opts.emissive ? 0.9 : 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    vertexColors: opts.vertexColors ?? false,
  });
  cache.set(key, m);
  return m;
}

/** Inverted-hull outline: draw the back faces of a slightly larger copy in ink. */
export function outlineMaterial(): THREE.MeshBasicMaterial {
  const hit = cache.get("__outline");
  if (hit) return hit as THREE.MeshBasicMaterial;
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  cache.set("__outline", m);
  return m;
}
