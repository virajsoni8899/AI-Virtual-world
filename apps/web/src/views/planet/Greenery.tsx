/** Living ground cover: grass blades on the city's lawns and woods in the countryside. */
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CityMap } from "../../store/world";
import { BLOCK, seeded, type Layout } from "../scene/layout";
import { bladeMaterial } from "./nature";
import { planetCam } from "./PlanetCamera";
import { grassTufts, woodland, type Tuft, type WildTree } from "./scatter";
import type { DistrictFrame } from "./sphere";

/** Above this the blades are smaller than a pixel. */
const BLADES_BELOW_ALT = 130;
const TUFTS_PER_M2 = 2.4;
const WOODS_REACH_M = 950;
const tmp = new THREE.Object3D();
const col = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Five blades leaning outwards; normals point up so they are lit like the lawn they stand on. */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4;
    const r = 0.04 + 0.05 * i;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const h = 0.42 - 0.05 * (i % 3);
    const [wx, wz] = [-Math.sin(a) * 0.035, Math.cos(a) * 0.035];
    pos.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + Math.cos(a) * 0.12, h, z + Math.sin(a) * 0.12);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

function LawnPatch({ tufts, geometry }: { tufts: Tuft[]; geometry: THREE.BufferGeometry }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    tufts.forEach((t, i) => {
      tmp.position.set(t.x, 0.04, t.z);
      tmp.rotation.set(0, seeded(t.seed + 0.2) * 6.28, 0);
      tmp.scale.setScalar(0.6 + seeded(t.seed + 0.6) * 0.8);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [tufts]);
  return <instancedMesh ref={ref} args={[geometry, bladeMaterial(), tufts.length]} receiveShadow />;
}

/** One mesh per block, so blocks outside the view cost nothing. */
export function Lawns({ map, layout }: { map: CityMap; layout: Layout }) {
  const group = useRef<THREE.Group>(null);
  const geometry = useMemo(tuftGeometry, []);
  const patches = useMemo(() => {
    const out = new Map<string, Tuft[]>();
    for (const t of grassTufts(map, layout, TUFTS_PER_M2)) {
      const key = `${Math.round(t.x / BLOCK)},${Math.round(t.z / BLOCK)}`;
      const list = out.get(key);
      if (list) list.push(t);
      else out.set(key, [t]);
    }
    return [...out];
  }, [map, layout]);
  useFrame(() => {
    if (group.current) group.current.visible = planetCam.alt < BLADES_BELOW_ALT;
  });
  return (
    <group ref={group}>
      {patches.map(([key, tufts]) => (
        <LawnPatch key={`${key}:${tufts.length}`} tufts={tufts} geometry={geometry} />
      ))}
    </group>
  );
}

const LEAF = ["#3f7a35", "#4f8c3c", "#5d9a45", "#6f9f42", "#457f45"];
const PINE = ["#2f5f3a", "#37693f", "#2b5535"];
const woodMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

function shaded(g: THREE.BufferGeometry, bottom: number, top: number): THREE.BufferGeometry {
  // darker under the crown, lighter on top: reads as leaves catching the light
  const p = g.getAttribute("position");
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(bottom + ((top - bottom) * (p.getY(i) - min.y)) / (max.y - min.y), i * 3, i * 3 + 3);
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}

function broadleaf(): THREE.BufferGeometry {
  const blob = (r: number, x: number, y: number, z: number) => new THREE.IcosahedronGeometry(r, 0).translate(x, y, z);
  return shaded(mergeGeometries([blob(2.5, 0, 4, 0), blob(1.8, 1.4, 5.2, 0.6), blob(1.7, -1.2, 5, -0.9)]), 0.55, 1.15);
}
function pine(): THREE.BufferGeometry {
  const tier = (r: number, h: number, y: number) => new THREE.ConeGeometry(r, h, 6, 1, true).translate(0, y, 0);
  return shaded(mergeGeometries([tier(2.1, 4.2, 2.9), tier(1.5, 3.6, 5.4), tier(0.9, 2.8, 7.6)]), 0.5, 1.2);
}

function Stand({ trees, geometry, colours }: { trees: WildTree[]; geometry: THREE.BufferGeometry; colours: string[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    trees.forEach((t, i) => {
      tmp.position.copy(t.pos);
      tmp.quaternion.setFromUnitVectors(UP, t.up);
      tmp.rotateY(seeded(t.seed + 0.1) * 6.28);
      tmp.scale.setScalar(t.size);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      m.setColorAt(i, col.set(colours[Math.floor(seeded(t.seed + 0.4) * colours.length)]));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [trees, colours]);
  if (!trees.length) return null;
  return <instancedMesh ref={ref} args={[geometry, woodMaterial, trees.length]} />;
}

/** The woods around a city; the trees make way as the city grows. */
export function Woods({ frame, sizeM }: { frame: DistrictFrame; sizeM: number }) {
  const group = useRef<THREE.Group>(null);
  const geo = useMemo(() => ({ broadleaf: broadleaf(), pine: pine() }), []);
  const { leafy, pines } = useMemo(() => {
    const all = woodland(frame, sizeM, WOODS_REACH_M);
    const isPine = (t: WildTree) => seeded(t.seed + 0.8) < 0.35;
    return { leafy: all.filter((t) => !isPine(t)), pines: all.filter(isPine) };
  }, [frame, sizeM]);
  useFrame(() => {
    if (group.current) group.current.visible = planetCam.alt < 2500;
  });
  return (
    <group ref={group}>
      <Stand key={`l${leafy.length}`} trees={leafy} geometry={geo.broadleaf} colours={LEAF} />
      <Stand key={`p${pines.length}`} trees={pines} geometry={geo.pine} colours={PINE} />
    </group>
  );
}
