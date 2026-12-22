import { Billboard, OrbitControls, Text } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import type { Group } from "three";
import { positionAt, useWorld, type AgentView, type CityMap } from "../store/world";
import { agentColor } from "./colors";

const BUILDING_COLORS = ["#e8d9c4", "#d9c2a7", "#c9d6df", "#e3c9c9", "#d6e2c9"];

function Streets({ map }: { map: CityMap }) {
  const nodes = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  return (
    <group>
      {map.edges.map(([a, b]) => {
        const na = nodes.get(a)!;
        const nb = nodes.get(b)!;
        const len = Math.hypot(nb.x - na.x, nb.z - na.z);
        const angle = Math.atan2(nb.z - na.z, nb.x - na.x);
        return (
          <mesh
            key={`${a}-${b}`}
            position={[(na.x + nb.x) / 2, 0.02, (na.z + nb.z) / 2]}
            rotation={[-Math.PI / 2, 0, -angle]}
            receiveShadow
          >
            <planeGeometry args={[len + 3, 3]} />
            <meshStandardMaterial color="#b9b2a6" />
          </mesh>
        );
      })}
    </group>
  );
}

function Buildings({ map }: { map: CityMap }) {
  return (
    <group>
      {map.buildings.map((b, i) => (
        <mesh key={b.id} position={[b.x, b.h / 2, b.z]} castShadow receiveShadow>
          <boxGeometry args={[b.w, b.h, b.d]} />
          <meshStandardMaterial color={b.place ? "#f2b880" : BUILDING_COLORS[i % BUILDING_COLORS.length]} />
        </mesh>
      ))}
    </group>
  );
}

function Places({ map }: { map: CityMap }) {
  const nodes = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  return (
    <group>
      {map.places.map((p) => {
        const n = nodes.get(p.anchor)!;
        return (
          <Billboard key={p.id} position={[n.x, p.indoor ? 11 : 4, n.z]}>
            <Text fontSize={1.6} color="#2b2d42" outlineWidth={0.08} outlineColor="#fdf6ec">
              {p.name}
            </Text>
          </Billboard>
        );
      })}
    </group>
  );
}

function Avatar({ agent }: { agent: AgentView }) {
  const ref = useRef<Group>(null);
  useFrame(() => {
    const { x, z } = positionAt(agent, performance.now());
    ref.current?.position.set(x, 0, z);
  });
  const color = agentColor(agent.id);
  return (
    <group ref={ref}>
      <mesh position={[0, 0.9, 0]} castShadow>
        <capsuleGeometry args={[0.4, 1, 6, 12]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <Billboard position={[0, 2.3, 0]}>
        <Text fontSize={0.6} color="#ffffff" outlineWidth={0.05} outlineColor="#1d1d1d">
          {agent.name}
        </Text>
      </Billboard>
    </group>
  );
}

export function CityScene3D() {
  const map = useWorld((s) => s.map);
  const agents = useWorld((s) => s.agents);
  if (!map) return null;
  return (
    <Canvas shadows camera={{ position: [55, 60, 75], fov: 45 }}>
      <color attach="background" args={["#f6d8b8"]} />
      <fog attach="fog" args={["#f6d8b8", 120, 260]} />
      <hemisphereLight args={["#fff1dc", "#6b8f71", 0.7]} />
      <directionalLight
        position={[60, 80, 30]}
        intensity={1.6}
        color="#ffd6a5"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-80}
        shadow-camera-right={80}
        shadow-camera-top={80}
        shadow-camera-bottom={-80}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[map.size_m + 20, map.size_m + 20]} />
        <meshStandardMaterial color="#9dbf8f" />
      </mesh>
      <Streets map={map} />
      <Buildings map={map} />
      <Places map={map} />
      {Object.values(agents).map((a) => (
        <Avatar key={a.id} agent={a} />
      ))}
      <OrbitControls maxPolarAngle={Math.PI / 2.2} minDistance={15} maxDistance={200} />
    </Canvas>
  );
}
