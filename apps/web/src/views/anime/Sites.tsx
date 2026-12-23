/** Building sites: foundations, then a frame, then walls rising inside scaffolding, as the
 * builders put in their hours. Streets show as staked-out earth with barriers. */
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useWorld, type CityMap, type Site } from "../../store/world";
import { soilMaterial } from "../planet/nature";
import { BLOCK, ROAD_W } from "../scene/layout";
import { outlineMaterial, toonMaterial } from "./toon";

const WALL: Record<string, string> = { cafe: "#c4553f", house: "#fbf3e4", shop: "#e9e3f8", reading_room: "#f1e6cf" };
const box = new THREE.BoxGeometry(1, 1, 1);

function Box({ at, size, colour, ink = 0.08 }: { at: [number, number, number]; size: [number, number, number]; colour: string; ink?: number }) {
  return (
    <group position={at}>
      <mesh geometry={box} scale={size} material={toonMaterial(colour)} castShadow receiveShadow />
      {ink > 0 && <mesh geometry={box} scale={size.map((s) => s + ink * 2) as [number, number, number]} material={outlineMaterial()} />}
    </group>
  );
}

const part = (p: number, from: number, to: number) => THREE.MathUtils.clamp((p - from) / (to - from), 0, 1);

/** Poles and planks around a building, as high as the work has got. */
function Scaffold({ w, d, h }: { w: number; d: number; h: number }) {
  const [hw, hd] = [w / 2 + 0.9, d / 2 + 0.9];
  const poles: [number, number][] = [];
  for (let k = 0; k <= 3; k++) {
    const x = -hw + (k / 3) * 2 * hw;
    poles.push([x, -hd], [x, hd]);
  }
  poles.push([-hw, 0], [hw, 0]);
  const decks = Math.floor(h / 2.4);
  return (
    <group>
      {poles.map(([x, z]) => (
        <Box key={`${x},${z}`} at={[x, h / 2 + 0.4, z]} size={[0.12, h + 0.8, 0.12]} colour="#c9ccd4" ink={0.03} />
      ))}
      {Array.from({ length: decks }, (_, k) => (k + 1) * 2.4).map((y) => (
        <group key={y}>
          <Box at={[0, y, hd]} size={[2 * hw, 0.1, 0.8]} colour="#d9a35c" ink={0.04} />
          <Box at={[0, y, -hd]} size={[2 * hw, 0.1, 0.8]} colour="#d9a35c" ink={0.04} />
        </group>
      ))}
    </group>
  );
}

function Crane({ x, z, h }: { x: number; z: number; h: number }) {
  const arm = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (arm.current) arm.current.rotation.y = Math.sin(clock.elapsedTime * 0.15) * 1.6 + 0.6;
  });
  return (
    <group position={[x, 0, z]}>
      <Box at={[0, 0.2, 0]} size={[2, 0.4, 2]} colour="#a8a59d" />
      <Box at={[0, h / 2, 0]} size={[0.55, h, 0.55]} colour="#f2b632" />
      <group ref={arm} position={[0, h, 0]}>
        <Box at={[4, 0.3, 0]} size={[12, 0.4, 0.4]} colour="#f2b632" />
        <Box at={[-1.6, -0.3, 0]} size={[1.2, 1, 0.9]} colour="#8a8f9c" />
        <Box at={[0.7, -0.4, 0]} size={[0.8, 0.9, 0.8]} colour="#ffffff" />
        <Box at={[8.5, -2, 0]} size={[0.05, 4.2, 0.05]} colour="#2b2d42" ink={0} />
        <Box at={[8.5, -4.2, 0]} size={[1.6, 0.25, 0.5]} colour="#d9a35c" />
      </group>
    </group>
  );
}

function BuildingSite({ site, p }: { site: Site; p: number }) {
  const { w = 14, d = 12, h = 7 } = site;
  const frame = part(p, 0.12, 0.45) * h;
  const walls = part(p, 0.35, 0.95) * h;
  return (
    <group>
      <Box at={[0, 0.15 * part(p, -0.05, 0.12), 0]} size={[w + 0.8, 0.3, d + 0.8]} colour="#b9b4aa" />
      {frame > 0.1 &&
        [-1, -1 / 3, 1 / 3, 1].flatMap((fx) =>
          [-1, 1].map((fz) => (
            <Box key={`${fx},${fz}`} at={[(fx * (w - 0.6)) / 2, frame / 2 + 0.3, (fz * (d - 0.6)) / 2]} size={[0.35, frame, 0.35]} colour="#d9a35c" />
          )),
        )}
      {walls > 0.1 && <Box at={[0, walls / 2 + 0.3, 0]} size={[w - 0.1, walls, d - 0.1]} colour={WALL[site.kind] ?? "#f4ead6"} />}
      {frame > 1 && <Scaffold w={w} d={d} h={Math.max(frame, walls)} />}
      <Crane x={w / 2 + 3.4} z={-d / 2 - 0.5} h={h + 6} />
      <Materials x={-w / 2 - 2.4} z={d / 2 - 1} left={1 - p} />
    </group>
  );
}

/** Piles of bricks and timber that shrink as they are used up. */
function Materials({ x, z, left }: { x: number; z: number; left: number }) {
  const n = Math.ceil(left * 4);
  return (
    <group position={[x, 0, z]}>
      {Array.from({ length: n }, (_, k) => (
        <Box key={k} at={[0, 0.25 + k * 0.42, 0]} size={[1.5, 0.4, 1]} colour={k % 2 ? "#c4553f" : "#d9a35c"} ink={0.05} />
      ))}
    </group>
  );
}

function Barrier({ x, z, rot = 0 }: { x: number; z: number; rot?: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      <Box at={[0, 0.85, 0]} size={[1.8, 0.3, 0.1]} colour="#e8573f" ink={0.04} />
      <Box at={[0, 0.45, 0]} size={[1.8, 0.2, 0.1]} colour="#ffffff" ink={0.04} />
      <Box at={[-0.75, 0.5, 0]} size={[0.1, 1, 0.3]} colour="#ffffff" ink={0.03} />
      <Box at={[0.75, 0.5, 0]} size={[0.1, 1, 0.3]} colour="#ffffff" ink={0.03} />
    </group>
  );
}

function LandWorks({ p }: { p: number }) {
  return (
    <group>
      {[[-7, -6], [7, -6], [-7, 6], [7, 6]].map(([x, z]) => (
        <Barrier key={`${x},${z}`} x={x} z={z} rot={x * z > 0 ? 0.6 : -0.6} />
      ))}
      <mesh position={[3, 0, -1]} scale={[3.2, 1.8 * (1 - p) + 0.15, 2.6]} material={soilMaterial()} castShadow>
        <coneGeometry args={[1, 1.2, 9]} />
      </mesh>
      <Materials x={-4} z={0} left={1 - p} />
    </group>
  );
}

/** Four strips of earth where the streets will run, rolled out as the work goes on. */
function StreetWorks({ p, roads }: { p: number; roads: ReadonlySet<string> }) {
  const strips = useMemo(
    () => (["n", "s", "w", "e"] as const).filter((s) => !roads.has(s)),
    [roads],
  );
  const len = BLOCK * (0.25 + 0.75 * p);
  const half = BLOCK / 2;
  return (
    <group>
      {strips.map((s) => {
        const along = s === "n" || s === "s";
        const at = { n: [0, -half], s: [0, half], w: [-half, 0], e: [half, 0] }[s];
        return (
          <group key={s} position={[at[0], 0, at[1]]} rotation={[0, along ? 0 : Math.PI / 2, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} material={soilMaterial()} receiveShadow>
              <planeGeometry args={[len, ROAD_W]} />
            </mesh>
            <Barrier x={-len / 2 + 1} z={0} rot={Math.PI / 2} />
            <Barrier x={len / 2 - 1} z={0} rot={Math.PI / 2} />
          </group>
        );
      })}
      <LandWorks p={p} />
    </group>
  );
}

export function Sites({ map }: { map: CityMap }) {
  const progress = useWorld((s) => s.sites);
  const streets = useMemo(() => new Set((map.roads?.edges ?? []).flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`])), [map]);
  return (
    <group>
      {map.sites?.map((site) => {
        const p = progress[site.id] ?? site.done_s / site.work_s;
        return (
          <group key={site.id} position={[site.x, 0, site.z]}>
            {site.kind === "street" ? (
              <StreetWorks p={p} roads={sidesWithRoad(site, streets)} />
            ) : site.w ? (
              <BuildingSite site={site} p={p} />
            ) : (
              <LandWorks p={p} />
            )}
          </group>
        );
      })}
    </group>
  );
}

function sidesWithRoad(site: Site, streets: ReadonlySet<string>): ReadonlySet<string> {
  const i = Math.round((site.x + 120) / BLOCK);
  const j = Math.round((site.z + 120) / BLOCK);
  const ends = {
    n: [`${i}_${j}`, `${i + 1}_${j}`],
    s: [`${i}_${j + 1}`, `${i + 1}_${j + 1}`],
    w: [`${i}_${j}`, `${i}_${j + 1}`],
    e: [`${i + 1}_${j}`, `${i + 1}_${j + 1}`],
  };
  return new Set(Object.entries(ends).flatMap(([side, [a, b]]) => (streets.has(`road:${a}|road:${b}`) ? [side] : [])));
}
