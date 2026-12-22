import { Text } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import type { CityMap } from "../../store/world";
import type { BuildingSpec } from "./layout";
import { facadeColors, facadeFor, type FacadeStyle } from "./textures";

const GROUND_FLOOR = 3.6;

function styleFor(b: BuildingSpec): FacadeStyle {
  if (b.place === "loc:library") return "stone";
  if (b.place === "loc:cafe") return "plaster";
  if (b.id.includes("tower")) return "glass";
  if (b.id.includes("flats") || b.id.includes("house")) return "brick";
  if (b.id.includes("studio") || b.id.includes("hall")) return "modern";
  return "plaster";
}

/** Box with a facade on all four sides and a flat roof. */
function Block({ w, d, h, style, y = 0 }: { w: number; d: number; h: number; style: FacadeStyle; y?: number }) {
  const materials = useMemo(() => {
    const roof = new THREE.MeshStandardMaterial({ color: "#5b5d61", roughness: 0.9 });
    const side = (width: number) =>
      new THREE.MeshStandardMaterial({
        map: facadeFor(style, width, h),
        roughness: style === "glass" ? 0.25 : 0.85,
        metalness: style === "glass" ? 0.45 : 0.02,
      });
    const sx = side(d);
    const sz = side(w);
    return [sx, sx, roof, roof, sz, sz];
  }, [w, d, h, style]);
  return (
    <mesh position={[0, y + h / 2, 0]} material={materials} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

function Rooftop({ w, d, h, seed, wall }: { w: number; d: number; h: number; seed: number; wall: string }) {
  const units = (seed % 3) + 1;
  return (
    <group position={[0, h, 0]}>
      {/* parapet */}
      {[
        [0, d / 2, w, 0.25],
        [0, -d / 2, w, 0.25],
        [w / 2, 0, 0.25, d],
        [-w / 2, 0, 0.25, d],
      ].map(([x, z, sx, sz], i) => (
        <mesh key={i} position={[x, 0.35, z]} castShadow>
          <boxGeometry args={[sx, 0.7, sz]} />
          <meshStandardMaterial color={wall} roughness={0.9} />
        </mesh>
      ))}
      {Array.from({ length: units }, (_, i) => (
        <mesh key={i} position={[(i - (units - 1) / 2) * 2.2, 0.55, -d / 6]} castShadow>
          <boxGeometry args={[1.4, 1.1, 1.2]} />
          <meshStandardMaterial color="#a7abaf" metalness={0.5} roughness={0.5} />
        </mesh>
      ))}
      {seed % 2 === 0 && (
        <group position={[w / 4, 0, d / 4]}>
          <mesh position={[0, 1.6, 0]} castShadow>
            <cylinderGeometry args={[0.9, 0.9, 1.8, 16]} />
            <meshStandardMaterial color="#7a5c3e" roughness={0.9} />
          </mesh>
          <mesh position={[0, 2.7, 0]} castShadow>
            <coneGeometry args={[1, 0.5, 16]} />
            <meshStandardMaterial color="#4a3a2a" />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Glass ground floor so agents inside indoor places stay visible. */
function Storefront({ w, d, name, front, awning }: { w: number; d: number; name: string; front: number; awning?: string }) {
  return (
    <group>
      <mesh position={[0, GROUND_FLOOR / 2, 0]}>
        <boxGeometry args={[w, GROUND_FLOOR, d]} />
        <meshPhysicalMaterial
          color="#cfe3ee"
          transparent
          opacity={0.22}
          roughness={0.05}
          metalness={0.1}
          depthWrite={false}
        />
      </mesh>
      {/* corner pillars */}
      {[
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[(sx * w) / 2, GROUND_FLOOR / 2, (sz * d) / 2]} castShadow>
          <boxGeometry args={[0.35, GROUND_FLOOR, 0.35]} />
          <meshStandardMaterial color="#3d3a36" />
        </mesh>
      ))}
      {/* warm interior floor */}
      <mesh position={[0, 0.2, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w - 0.2, d - 0.2]} />
        <meshStandardMaterial color="#a7774f" roughness={0.7} />
      </mesh>
      <group rotation={[0, front, 0]}>
        {awning && (
          <mesh position={[0, GROUND_FLOOR - 0.2, d / 2 + 0.7]} rotation={[0.35, 0, 0]} castShadow>
            <boxGeometry args={[w * 0.9, 0.08, 1.6]} />
            <meshStandardMaterial color={awning} roughness={0.8} />
          </mesh>
        )}
        <Text
          position={[0, GROUND_FLOOR + 0.55, d / 2 + 0.06]}
          fontSize={0.8}
          color="#fff7e6"
          outlineWidth={0.03}
          outlineColor="#3a2a1a"
          anchorX="center"
          anchorY="middle"
        >
          {name}
        </Text>
      </group>
    </group>
  );
}

/** Which side of the building faces the street its door path leads to (y rotation). */
function frontRotation(map: CityMap, b: BuildingSpec): number {
  const place = map.places.find((p) => p.id === b.place);
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const edge = place && map.edges.find(([a, c]) => a === place.anchor || c === place.anchor);
  const other = edge && nodes.get(edge[0] === place!.anchor ? edge[1] : edge[0]);
  const dx = other ? other.x - b.x : -b.x;
  const dz = other ? other.z - b.z : -b.z;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? Math.PI / 2 : -Math.PI / 2;
  return dz > 0 ? 0 : Math.PI;
}

export function Buildings({ map, buildings }: { map: CityMap; buildings: BuildingSpec[] }) {
  return (
    <group>
      {buildings.map((b, i) => {
        const style = styleFor(b);
        const wall = facadeColors(style).wall;
        const indoor = b.place !== null;
        const placeName = map.places.find((p) => p.id === b.place)?.name ?? "";
        const upper = indoor ? Math.max(b.h - GROUND_FLOOR, 2.4) : b.h;
        const total = indoor ? GROUND_FLOOR + upper : b.h;
        return (
          <group key={b.id} position={[b.x, 0.16, b.z]}>
            {indoor && (
              <Storefront
                w={b.w}
                d={b.d}
                name={placeName}
                front={frontRotation(map, b)}
                awning={b.place === "loc:cafe" ? "#b23a48" : undefined}
              />
            )}
            <Block w={b.w} d={b.d} h={upper} style={style} y={indoor ? GROUND_FLOOR : 0} />
            <Rooftop w={b.w} d={b.d} h={total} seed={i * 7 + b.id.length} wall={wall} />
          </group>
        );
      })}
    </group>
  );
}
