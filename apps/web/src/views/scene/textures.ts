/** Procedural canvas textures: nothing is downloaded, everything is drawn once and cached. */
import * as THREE from "three";

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

function finish(c: HTMLCanvasElement, key: string, srgb = true): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, base: string, spread: number, seed: number) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const r = rand(seed);
  for (let i = 0; i < (w * h) / 6; i++) {
    const v = (r() - 0.5) * spread;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    ctx.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

export function asphalt(): THREE.Texture {
  const key = "asphalt";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, "#3b3d42", 0.18, 7);
  return finish(c, key);
}

export function grass(): THREE.Texture {
  const key = "grass";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, "#6f9b4f", 0.22, 11);
  const r = rand(5);
  for (let i = 0; i < 900; i++) {
    ctx.strokeStyle = r() > 0.5 ? "rgba(40,80,30,0.35)" : "rgba(170,200,110,0.3)";
    const x = r() * 256;
    const y = r() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 4);
    ctx.stroke();
  }
  return finish(c, key);
}

export function paving(color = "#c9c2b6", joint = "#9f978a"): THREE.Texture {
  const key = `paving:${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  noise(ctx, 256, 256, color, 0.12, 3);
  ctx.strokeStyle = joint;
  ctx.lineWidth = 2;
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    for (let col = 0; col < 5; col++) {
      const x = col * 64 + (row % 2) * 32;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 32);
      ctx.stroke();
    }
  }
  return finish(c, key);
}

export function laneDashes(): THREE.Texture {
  const key = "dashes";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(32, 128);
  ctx.clearRect(0, 0, 32, 128);
  ctx.fillStyle = "rgba(245,240,225,0.9)";
  ctx.fillRect(8, 0, 16, 64);
  return finish(c, key);
}

export function crosswalk(): THREE.Texture {
  const key = "crosswalk";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 32);
  ctx.clearRect(0, 0, 128, 32);
  ctx.fillStyle = "rgba(245,242,232,0.92)";
  for (let i = 0; i < 8; i++) ctx.fillRect(i * 16 + 3, 0, 10, 32);
  return finish(c, key);
}

export type FacadeStyle = "brick" | "glass" | "stone" | "modern" | "plaster";

const FACADE: Record<FacadeStyle, { wall: string; glass: string; frame: string; lit: string }> = {
  brick: { wall: "#9c4f3c", glass: "#2c3e50", frame: "#efe6d8", lit: "#ffd59a" },
  glass: { wall: "#5d7488", glass: "#86a7c0", frame: "#2f3b46", lit: "#e8f1ff" },
  stone: { wall: "#d8ccb4", glass: "#36454f", frame: "#b8aa8f", lit: "#ffe2a8" },
  modern: { wall: "#eceae5", glass: "#27323d", frame: "#cfcac1", lit: "#fff1cf" },
  plaster: { wall: "#e8c9a0", glass: "#304050", frame: "#fbf5ea", lit: "#ffd9a0" },
};

/** One window bay (≈3 m wide × 3.2 m tall); repeat it across a wall. */
export function facade(style: FacadeStyle): THREE.Texture {
  const key = `facade:${style}`;
  if (cache.has(key)) return cache.get(key)!;
  const p = FACADE[style];
  const [c, ctx] = canvas(128, 128);
  noise(ctx, 128, 128, p.wall, style === "glass" ? 0.04 : 0.14, style.length);
  if (style === "brick") {
    ctx.strokeStyle = "rgba(60,30,20,0.35)";
    for (let y = 0; y < 128; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y);
      ctx.stroke();
      for (let x = (y / 8) % 2 ? 0 : 8; x < 128; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 8);
        ctx.stroke();
      }
    }
  }
  const glassBand = style === "glass" || style === "modern";
  const [wx, wy, ww, wh] = glassBand ? [4, 22, 120, 70] : [30, 24, 68, 72];
  ctx.fillStyle = p.frame;
  ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
  const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
  g.addColorStop(0, p.glass);
  g.addColorStop(0.55, "#9fb6c8");
  g.addColorStop(1, p.glass);
  ctx.fillStyle = g;
  ctx.fillRect(wx, wy, ww, wh);
  ctx.fillStyle = p.frame;
  ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); // mullion
  if (!glassBand) ctx.fillRect(wx - 6, wy + wh + 2, ww + 12, 5); // sill
  return finish(c, key);
}

/** Wall texture repeated to fit a w×h face. */
export function facadeFor(style: FacadeStyle, width: number, height: number): THREE.Texture {
  const t = facade(style).clone();
  t.repeat.set(Math.max(1, Math.round(width / 3)), Math.max(1, Math.round(height / 3.2)));
  t.needsUpdate = true;
  return t;
}

export function facadeColors(style: FacadeStyle) {
  return FACADE[style];
}
