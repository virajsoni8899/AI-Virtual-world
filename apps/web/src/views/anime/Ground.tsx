/** Ground, streets, pavements and squares: each surface type is ONE merged mesh (one draw call). */
import { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CityMap } from "../../store/world";
import { ROAD_W, SIDEWALK_W, type Layout, type Strip } from "../scene/layout";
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

function roadParts(roads: Strip[], intersections: Layout["intersections"]) {
  const asphalt: THREE.BufferGeometry[] = [];
  const pave: THREE.BufferGeometry[] = [];
  const marks: THREE.BufferGeometry[] = [];
  for (const r of roads) {
    const inner = r.length - ROAD_W;
    asphalt.push(flatRect(r.x, r.z, inner, ROAD_W, r.angle, 0.02));
    const along = { x: Math.cos(-r.angle), z: Math.sin(-r.angle) };
    const side = { x: -along.z, z: along.x };
    for (const s of [-1, 1]) {
      const off = ROAD_W / 2 + SIDEWALK_W / 2;
      pave.push(flatRect(r.x + side.x * off * s, r.z + side.z * off * s, inner, SIDEWALK_W, r.angle, 0.06));
    }
    for (let t = -inner / 2 + 1.5; t < inner / 2 - 1.5; t += 4) {
      marks.push(flatRect(r.x + along.x * t, r.z + along.z * t, 2, 0.22, r.angle, 0.03));
    }
    for (const s of [-1, 1]) {
      // zebra crossing near each end
      for (let k = -2; k <= 2; k++) {
        const t = s * (inner / 2 - 1.2);
        const o = k * 1.0;
        marks.push(flatRect(r.x + along.x * t + side.x * o, r.z + along.z * t + side.z * o, 1.6, 0.5, r.angle, 0.03));
      }
    }
  }
  for (const i of intersections) {
    asphalt.push(flatRect(i.x, i.z, ROAD_W, ROAD_W, 0, 0.021));
    const off = ROAD_W / 2 + SIDEWALK_W / 2;
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      pave.push(flatRect(i.x + sx * off, i.z + sz * off, SIDEWALK_W, SIDEWALK_W, 0, 0.06));
    }
  }
  return { asphalt: merged(asphalt), pave: merged(pave), marks: merged(marks) };
}

export function Ground({ map, layout }: { map: CityMap; layout: Layout }) {
  const geo = useMemo(() => {
    const size = map.size_m + 8; // sits on levelled planet ground of the same green
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    const roads = roadParts(layout.roads, layout.intersections);
    const paths = merged(layout.paths.map((p) => flatRect(p.x, p.z, p.length, 2.2, p.angle, 0.04)));
    const plaza = map.places.find((p) => p.id === "loc:plaza");
    const square = map.places.find((p) => p.id === "loc:square");
    const park = map.places.find((p) => p.id === "loc:park");
    const at = (id?: string) => (id ? nodes.get(id) : undefined);
    const squares: THREE.BufferGeometry[] = [];
    const pn = at(plaza?.anchor);
    if (pn) squares.push(flatRect(pn.x, pn.z, 15, 15, 0, 0.08));
    const sn = at(square?.anchor);
    const squareGeo = sn ? flatRect(sn.x, sn.z, 12, 12, 0, 0.08) : null;
    const plotPlace = map.places.find((p) => p.id.startsWith("loc:plot"));
    const pl = at(plotPlace?.anchor);
    const plotGeo = pl ? flatRect(pl.x, pl.z, 12, 12, 0, 0.05) : null;
    const kn = at(park?.anchor);
    const parkGeo = kn ? flatRect(kn.x, kn.z, 15, 15, 0, 0.01) : null;
    return {
      ground: new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      ...roads,
      paths,
      plaza: merged(squares),
      square: squareGeo,
      park: parkGeo,
      plot: plotGeo,
    };
  }, [map, layout]);

  return (
    <group>
      {/* no flat ground plate: the planet's levelled terrain is the grass (no square edges) */}
      {geo.plot && <mesh geometry={geo.plot} material={toonMaterial("#c9a27a")} receiveShadow />}
      {geo.park && <mesh geometry={geo.park} material={toonMaterial(PALETTE.grassPark)} receiveShadow />}
      {geo.asphalt && <mesh geometry={geo.asphalt} material={toonMaterial(PALETTE.road)} receiveShadow />}
      {geo.pave && <mesh geometry={geo.pave} material={toonMaterial(PALETTE.pavement)} receiveShadow />}
      {geo.marks && <mesh geometry={geo.marks} material={toonMaterial(PALETTE.marking)} />}
      {geo.paths && <mesh geometry={geo.paths} material={toonMaterial(PALETTE.path)} receiveShadow />}
      {geo.plaza && <mesh geometry={geo.plaza} material={toonMaterial(PALETTE.plaza)} receiveShadow />}
      {geo.square && <mesh geometry={geo.square} material={toonMaterial(PALETTE.square)} receiveShadow />}
    </group>
  );
}
