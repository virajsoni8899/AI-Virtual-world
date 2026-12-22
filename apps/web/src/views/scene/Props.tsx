import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import type * as THREE from "three";
import type { CityMap } from "../../store/world";
import type { Spot } from "./layout";

const LEAF = ["#4f7a3a", "#5d8a3f", "#3f6b34", "#6e9447", "#557f3c"];
const CAR = ["#c0392b", "#2c3e50", "#ecf0f1", "#2980b9", "#f1c40f", "#7f8c8d", "#16a085", "#1b1b1b"];

export function Tree({ x, z, seed, scale = 1 }: { x: number; z: number; seed: number; scale?: number }) {
  const s = scale * (0.85 + ((seed * 37) % 30) / 100);
  const leaf = LEAF[seed % LEAF.length];
  return (
    <group position={[x, 0.16, z]} scale={s} rotation={[0, seed, 0]}>
      <mesh position={[0, 1.3, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.2, 2.6, 8]} />
        <meshStandardMaterial color="#6b4a2f" roughness={1} />
      </mesh>
      {[
        [0, 3.2, 0, 1.6],
        [0.6, 2.7, 0.3, 1.1],
        [-0.5, 2.8, -0.4, 1.2],
        [0.1, 4.0, -0.1, 1.1],
      ].map(([px, py, pz, r], i) => (
        <mesh key={i} position={[px, py, pz]} castShadow receiveShadow>
          <icosahedronGeometry args={[r, 1]} />
          <meshStandardMaterial color={leaf} roughness={0.9} flatShading />
        </mesh>
      ))}
    </group>
  );
}

export function Lamp({ x, z, rot }: Spot) {
  return (
    <group position={[x, 0.16, z]} rotation={[0, rot, 0]}>
      <mesh position={[0, 2.2, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.09, 4.4, 8]} />
        <meshStandardMaterial color="#2f3336" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 4.35, 0.45]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 0.9, 6]} />
        <meshStandardMaterial color="#2f3336" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 4.25, 0.9]}>
        <boxGeometry args={[0.35, 0.12, 0.5]} />
        <meshStandardMaterial color="#fff3d1" emissive="#ffd27a" emissiveIntensity={1.4} />
      </mesh>
    </group>
  );
}

export function Car({ x, z, rot, seed }: Spot) {
  const color = CAR[seed % CAR.length];
  return (
    <group position={[x, 0.02, z]} rotation={[0, rot, 0]}>
      <RoundedBox args={[4.2, 0.75, 1.8]} radius={0.25} position={[0, 0.65, 0]} castShadow>
        <meshPhysicalMaterial color={color} metalness={0.5} roughness={0.25} clearcoat={1} />
      </RoundedBox>
      <RoundedBox args={[2.3, 0.65, 1.6]} radius={0.22} position={[-0.25, 1.25, 0]} castShadow>
        <meshPhysicalMaterial color="#1c2833" metalness={0.3} roughness={0.05} />
      </RoundedBox>
      {[
        [1.35, 0.9],
        [1.35, -0.9],
        [-1.35, 0.9],
        [-1.35, -0.9],
      ].map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.36, wz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.36, 0.36, 0.25, 16]} />
          <meshStandardMaterial color="#151515" roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

export function Bench({ x, z, rot = 0 }: { x: number; z: number; rot?: number }) {
  return (
    <group position={[x, 0.16, z]} rotation={[0, rot, 0]}>
      {[0, 0.16, 0.32].map((dz) => (
        <mesh key={dz} position={[0, 0.48, dz - 0.16]} castShadow>
          <boxGeometry args={[1.8, 0.05, 0.12]} />
          <meshStandardMaterial color="#8b5a2b" roughness={0.8} />
        </mesh>
      ))}
      <mesh position={[0, 0.8, -0.26]} rotation={[-0.2, 0, 0]} castShadow>
        <boxGeometry args={[1.8, 0.35, 0.05]} />
        <meshStandardMaterial color="#8b5a2b" roughness={0.8} />
      </mesh>
      {[-0.75, 0.75].map((lx) => (
        <mesh key={lx} position={[lx, 0.24, 0]} castShadow>
          <boxGeometry args={[0.08, 0.48, 0.5]} />
          <meshStandardMaterial color="#2f3336" metalness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function Water({ radius, y }: { radius: number; y: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.y = y + Math.sin(clock.elapsedTime * 1.5) * 0.01;
  });
  return (
    <mesh ref={ref} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[radius, 48]} />
      <meshPhysicalMaterial color="#3d8fb5" roughness={0.05} metalness={0.1} transmission={0.3} transparent opacity={0.9} />
    </mesh>
  );
}

export function Fountain({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0.17, z]}>
      <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[3, 3.2, 0.6, 40, 1, true]} />
        <meshStandardMaterial color="#cfc6b8" roughness={0.7} side={2} />
      </mesh>
      <mesh position={[0, 0.62, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.75, 3.1, 40]} />
        <meshStandardMaterial color="#e2dacd" roughness={0.6} />
      </mesh>
      <Water radius={2.9} y={0.45} />
      <mesh position={[0, 1.1, 0]} castShadow>
        <cylinderGeometry args={[0.25, 0.4, 1.6, 16]} />
        <meshStandardMaterial color="#cfc6b8" />
      </mesh>
      <mesh position={[0, 1.95, 0]} castShadow>
        <cylinderGeometry args={[1, 0.6, 0.25, 24]} />
        <meshStandardMaterial color="#e2dacd" />
      </mesh>
      <mesh position={[0, 2.5, 0]}>
        <coneGeometry args={[0.7, 1.1, 20, 1, true]} />
        <meshPhysicalMaterial color="#bfe6ff" transparent opacity={0.35} roughness={0} />
      </mesh>
    </group>
  );
}

export function Pond({ x, z, r = 2.6 }: { x: number; z: number; r?: number }) {
  return (
    <group position={[x, 0.02, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[r, r + 0.45, 40]} />
        <meshStandardMaterial color="#9a9184" roughness={1} />
      </mesh>
      <Water radius={r} y={0.04} />
    </group>
  );
}

export function NoticeBoard({ x, z, rot = 0 }: { x: number; z: number; rot?: number }) {
  const notes = useMemo(() => ["#fff6a8", "#ffd1dc", "#c9f2ff", "#ffffff", "#d6ffb7"], []);
  return (
    <group position={[x, 0.17, z]} rotation={[0, rot, 0]}>
      {[-0.9, 0.9].map((px) => (
        <mesh key={px} position={[px, 1, 0]} castShadow>
          <boxGeometry args={[0.1, 2, 0.1]} />
          <meshStandardMaterial color="#5a3d26" />
        </mesh>
      ))}
      <mesh position={[0, 1.5, 0]} castShadow>
        <boxGeometry args={[1.9, 1.1, 0.08]} />
        <meshStandardMaterial color="#b8875a" roughness={0.9} />
      </mesh>
      {notes.map((c, i) => (
        <mesh key={i} position={[-0.65 + i * 0.32, 1.5 + (i % 2 ? 0.2 : -0.15), 0.05]}>
          <planeGeometry args={[0.26, 0.32]} />
          <meshStandardMaterial color={c} />
        </mesh>
      ))}
      <mesh position={[0, 2.12, 0]} castShadow>
        <boxGeometry args={[2.1, 0.12, 0.3]} />
        <meshStandardMaterial color="#5a3d26" />
      </mesh>
    </group>
  );
}

export function Whiteboard({ x, z, rot = 0 }: { x: number; z: number; rot?: number }) {
  return (
    <group position={[x, 0.17, z]} rotation={[0, rot, 0]}>
      {[-1.3, 1.3].map((px) => (
        <mesh key={px} position={[px, 1, 0]} castShadow>
          <boxGeometry args={[0.08, 2, 0.08]} />
          <meshStandardMaterial color="#9aa0a6" metalness={0.7} roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, 1.45, 0]} castShadow>
        <boxGeometry args={[2.7, 1.4, 0.06]} />
        <meshStandardMaterial color="#c9ced3" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.45, 0.035]}>
        <planeGeometry args={[2.55, 1.28]} />
        <meshStandardMaterial color="#fbfbfb" roughness={0.2} />
      </mesh>
    </group>
  );
}

export function Bush({ x, z, seed }: { x: number; z: number; seed: number }) {
  return (
    <mesh position={[x, 0.5, z]} scale={[1, 0.75, 1]} castShadow>
      <icosahedronGeometry args={[0.7 + (seed % 3) * 0.15, 1]} />
      <meshStandardMaterial color={LEAF[(seed + 2) % LEAF.length]} flatShading roughness={1} />
    </mesh>
  );
}

/** Furniture for the city's objects, placed at their walk-graph nodes. */
export function CityObjects({ map }: { map: CityMap }) {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  return (
    <group>
      {map.objects.map((o) => {
        const n = nodes.get(o.node);
        if (!n) return null;
        // face the object towards the city centre so its front is visible
        const rot = Math.atan2(-n.x, -n.z);
        switch (o.kind) {
          case "notice_board":
            return <NoticeBoard key={o.id} x={n.x} z={n.z - 1} rot={rot} />;
          case "whiteboard":
            return <Whiteboard key={o.id} x={n.x} z={n.z + 1} rot={Math.PI} />;
          case "bench":
            return <Bench key={o.id} x={n.x} z={n.z} rot={Math.atan2(-(n.x + 30), -(n.z - 30))} />;
          default:
            return null;
        }
      })}
    </group>
  );
}
