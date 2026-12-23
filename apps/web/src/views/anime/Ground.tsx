/** Ground, streets, pavements and squares: each surface type is ONE merged mesh (one draw call). */
import { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CityMap } from "../../store/world";
import { BLOCK, PAVED, ROAD_W, SIDEWALK_W, type Layout } from "../scene/layout";
import { grassMaterial, pondMaterial, soilMaterial } from "../planet/nature";
import { PALETTE, toonMaterial } from "./toon";

function flatRect(x: number, z: number, w: number, d: number, angle: number, y: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.rotateY(angle);
  g.translate(x, y, z);
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;
  const g = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return g;
}

function streetParts(layout: Layout) {
  const asphalt: THREE.BufferGeometry[] = [];
  const pave: THREE.BufferGeometry[] = [];
  const marks: THREE.BufferGeometry[] = [];
  const off = ROAD_W / 2 + SIDEWALK_W / 2;
  for (const r of layout.roads) {
    const inner = r.length - ROAD_W;
    asphalt.push(flatRect(r.x, r.z, inner, ROAD_W, r.angle, 0.02));
    const along = { x: Math.cos(-r.angle), z: Math.sin(-r.angle) };
    const side = { x: -along.z, z: along.x };
    for (const s of [-1, 1]) {
      pave.push(flatRect(r.x + side.x * off * s, r.z + side.z * off * s, inner, SIDEWALK_W, r.angle, 0.06));
      // stop line for the lane arriving at this end
      const t = s * (inner / 2 - SIDEWALK_W - 0.5);
      const o = (s * ROAD_W) / 4;
      marks.push(flatRect(r.x + along.x * t + side.x * o, r.z + along.z * t + side.z * o, 0.35, ROAD_W / 2 - 0.4, r.angle, 0.035));
    }
    const dashes = inner / 2 - SIDEWALK_W - 1.5;
    for (let t = -dashes; t <= dashes - 2; t += 4) {
      marks.push(flatRect(r.x + along.x * (t + 1), r.z + along.z * (t + 1), 2, 0.2, r.angle, 0.035));
    }
  }
  for (const c of layout.crossings) {
    // zebra: stripes side by side along the way people walk
    const along = { x: Math.cos(-c.angle), z: Math.sin(-c.angle) };
    for (let t = -ROAD_W / 2 + 0.5; t < ROAD_W / 2; t += 1) {
      marks.push(flatRect(c.x + along.x * t, c.z + along.z * t, 0.5, SIDEWALK_W - 0.5, c.angle, 0.035));
    }
  }
  for (const i of layout.intersections) {
    asphalt.push(flatRect(i.x, i.z, ROAD_W, ROAD_W, 0, 0.021));
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      pave.push(flatRect(i.x + sx * off, i.z + sz * off, SIDEWALK_W, SIDEWALK_W, 0, 0.06));
    }
    for (const [dx, dz] of i.closed) {
      pave.push(flatRect(i.x + dx * off, i.z + dz * off, dx ? SIDEWALK_W : ROAD_W, dx ? ROAD_W : SIDEWALK_W, 0, 0.06));
    }
  }
  return { asphalt: merged(asphalt), pave: merged(pave), marks: merged(marks) };
}

export function Ground({ map, layout }: { map: CityMap; layout: Layout }) {
  const geo = useMemo(() => {
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    const size = BLOCK - ROAD_W - SIDEWALK_W * 2;
    /** The inside of the block (between the pavements) that a point is in. */
    const block = (p: { x: number; z: number }, y: number) =>
      flatRect(Math.round(p.x / BLOCK) * BLOCK, Math.round(p.z / BLOCK) * BLOCK, size, size, 0, y);
    const blockOf = (id: string) => {
      const n = nodes.get(map.places.find((p) => p.id === id)?.anchor ?? "");
      return n ? block(n, 0.05) : null;
    };
    const yards = new Map<string, THREE.BufferGeometry>();
    for (const b of layout.buildings) {
      const key = `${Math.round(b.x / BLOCK)},${Math.round(b.z / BLOCK)}`;
      if (b.style && PAVED.has(b.style) && !yards.has(key)) yards.set(key, block(b, 0.03));
    }
    const water: THREE.BufferGeometry[] = [];
    const plots: THREE.BufferGeometry[] = [];
    const fields: THREE.BufferGeometry[] = [];
    const lines: THREE.BufferGeometry[] = [];
    for (const f of map.features ?? []) {
      const { x, z, w = 0, d = 0 } = f;
      if (f.kind === "plot") plots.push(flatRect(x, z, w, d, 0, 0.05));
      const basin = { pond: [1.9, 0.15], fountain: [2.65, 0.63 * (f.scale ?? 1)] }[f.kind];
      if (basin) water.push(new THREE.CircleGeometry(basin[0] * (f.scale ?? 1), 40).rotateX(-Math.PI / 2).translate(x, basin[1], z));
      if (f.kind !== "field") continue;
      for (let k = 0; k < 6; k++) if (k % 2) fields.push(flatRect(x - w / 2 + (w / 6) * (k + 0.5), z, w / 6, d, 0, 0.05));
      for (const s of [-1, 1]) {
        lines.push(flatRect(x, z + (s * d) / 2, w, 0.2, 0, 0.07), flatRect(x + (s * w) / 2, z, 0.2, d, 0, 0.07));
        lines.push(flatRect(x + s * (w / 2 - 3), z, 0.2, d / 2, 0, 0.07));
        for (const e of [-1, 1]) lines.push(flatRect(x + s * (w / 2 - 1.5), z + (e * d) / 4, 3, 0.2, 0, 0.07));
      }
      lines.push(flatRect(x, z, 0.2, d, 0, 0.07));
      const ring = new THREE.RingGeometry(2.4, 2.6, 32).rotateX(-Math.PI / 2);
      ring.translate(x, 0.07, z);
      lines.push(ring);
    }
    return {
      ...streetParts(layout),
      paths: merged(layout.paths.map((p) => flatRect(p.x, p.z, p.length + 1.6, 1.8, p.angle, 0.056))),
      yards: merged([...yards.values()]),
      plaza: blockOf("loc:plaza"),
      square: blockOf("loc:square"),
      park: blockOf("loc:park"),
      plots: merged(plots),
      fields: merged(fields),
      lines: merged(lines),
      water: merged(water),
    };
  }, [map, layout]);

  const surface = (g: THREE.BufferGeometry | null, look: string | THREE.Material) =>
    g && <mesh geometry={g} material={typeof look === "string" ? toonMaterial(look) : look} receiveShadow />;
  return (
    <group>
      {/* no flat ground plate: the planet's levelled terrain is the grass (no square edges) */}
      {surface(geo.yards, "#ddd8cf")}
      {surface(geo.plots, soilMaterial())}
      {surface(geo.park, grassMaterial("#f2ffe0"))}
      {surface(geo.fields, grassMaterial("#d3f0c4"))}
      {surface(geo.lines, "#ffffff")}
      {surface(geo.asphalt, PALETTE.road)}
      {surface(geo.pave, PALETTE.pavement)}
      {surface(geo.marks, PALETTE.marking)}
      {surface(geo.plaza, PALETTE.plaza)}
      {surface(geo.square, PALETTE.square)}
      {surface(geo.paths, PALETTE.path)}
      {surface(geo.water, pondMaterial())}
    </group>
  );
}
