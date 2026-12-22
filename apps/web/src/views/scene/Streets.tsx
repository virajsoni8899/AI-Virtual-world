import { useMemo } from "react";
import * as THREE from "three";
import type { CityMap } from "../../store/world";
import { ROAD_W, SIDEWALK_W, type Layout } from "./layout";
import { asphalt, crosswalk, grass, laneDashes, paving } from "./textures";

function useRepeat(base: THREE.Texture, x: number, y: number) {
  return useMemo(() => {
    const t = base.clone();
    t.repeat.set(x, y);
    t.needsUpdate = true;
    return t;
  }, [base, x, y]);
}

function Road({ x, z, length, angle }: { x: number; z: number; length: number; angle: number }) {
  const inner = length - ROAD_W; // stops at the intersection squares
  const tar = useRepeat(asphalt(), inner / 6, ROAD_W / 6);
  const walk = useRepeat(paving("#bdb6aa", "#9a9285"), inner / 3, 1);
  const dash = useRepeat(laneDashes(), 1, inner / 4);
  const zebra = useMemo(() => crosswalk(), []);
  return (
    <group position={[x, 0, z]} rotation={[0, angle, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} receiveShadow>
        <planeGeometry args={[inner, ROAD_W]} />
        <meshStandardMaterial map={tar} roughness={0.95} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[0, 0.03, 0]}>
        <planeGeometry args={[0.18, inner]} />
        <meshStandardMaterial map={dash} transparent roughness={0.8} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          {/* sidewalk slab with a kerb */}
          <mesh position={[0, 0.08, s * (ROAD_W / 2 + SIDEWALK_W / 2)]} receiveShadow castShadow>
            <boxGeometry args={[inner, 0.16, SIDEWALK_W]} />
            <meshStandardMaterial map={walk} roughness={0.9} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[s * (inner / 2 - 1.3), 0.031, 0]}>
            <planeGeometry args={[1.8, ROAD_W - 0.6]} />
            <meshStandardMaterial map={zebra} transparent roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Path({ x, z, length, angle }: { x: number; z: number; length: number; angle: number }) {
  const tex = useRepeat(paving("#d6cdbd", "#b3a994"), length / 2, 1);
  return (
    <mesh position={[x, 0.05, z]} rotation={[-Math.PI / 2, 0, angle]} receiveShadow>
      <planeGeometry args={[length, 2.2]} />
      <meshStandardMaterial map={tex} roughness={0.9} />
    </mesh>
  );
}

function Intersection({ x, z }: { x: number; z: number }) {
  const tar = useRepeat(asphalt(), ROAD_W / 6, ROAD_W / 6);
  const corner = useRepeat(paving("#bdb6aa", "#9a9285"), 1, 1);
  const off = ROAD_W / 2 + SIDEWALK_W / 2;
  return (
    <group position={[x, 0, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.021, 0]} receiveShadow>
        <planeGeometry args={[ROAD_W, ROAD_W]} />
        <meshStandardMaterial map={tar} roughness={0.95} />
      </mesh>
      {[
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * off, 0.08, sz * off]} receiveShadow>
          <boxGeometry args={[SIDEWALK_W, 0.16, SIDEWALK_W]} />
          <meshStandardMaterial map={corner} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

export function Ground({ map }: { map: CityMap }) {
  const size = map.size_m + 60;
  const tex = useRepeat(grass(), size / 8, size / 8);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[size, size]} />
      <meshStandardMaterial map={tex} roughness={1} />
    </mesh>
  );
}

export function Streets({ layout }: { layout: Layout }) {
  return (
    <group>
      {layout.roads.map((r) => (
        <Road key={r.id} {...r} />
      ))}
      {layout.intersections.map((i) => (
        <Intersection key={i.id} x={i.x} z={i.z} />
      ))}
      {layout.paths.map((p) => (
        <Path key={p.id} {...p} />
      ))}
    </group>
  );
}

/** Paved squares for open-air places (plaza, whiteboard square). */
export function Plaza({ x, z, size, color = "#d9d0c1" }: { x: number; z: number; size: number; color?: string }) {
  const tex = useRepeat(paving(color, "#b5ab98"), size / 3, size / 3);
  return (
    <mesh position={[x, 0.17, z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[size, size]} />
      <meshStandardMaterial map={tex} roughness={0.85} />
    </mesh>
  );
}
