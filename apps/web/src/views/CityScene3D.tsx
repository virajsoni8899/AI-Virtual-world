import { Html, OrbitControls, Sky } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, N8AO, Vignette } from "@react-three/postprocessing";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { positionAt, useWorld, type CityMap } from "../store/world";
import { Buildings } from "./scene/Buildings";
import { Character } from "./scene/Character";
import { buildLayout } from "./scene/layout";
import { Bush, Car, CityObjects, Fountain, Lamp, Pond, Tree } from "./scene/Props";
import { Ground, Plaza, Streets } from "./scene/Streets";

const SUN = new THREE.Vector3(70, 55, 35);

function PlaceLabels({ map }: { map: CityMap }) {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  return (
    <group>
      {map.places.map((p) => {
        const n = nodes.get(p.anchor)!;
        return (
          <Html key={p.id} position={[n.x, p.indoor ? 12 : 5, n.z]} center zIndexRange={[5, 0]} pointerEvents="none">
            <div className="placetag">{p.name}</div>
          </Html>
        );
      })}
    </group>
  );
}

function Park() {
  const trees = useMemo(
    () => [
      [-36, 34], [-24, 34], [-36, 21], [-25, 21], [-33, 24.5], [-27, 37.5], [-37.5, 29], [-22.5, 29],
    ],
    [],
  );
  return (
    <group>
      {trees.map(([x, z], i) => (
        <Tree key={i} x={x} z={z} seed={i * 5 + 3} scale={1.15} />
      ))}
      {[
        [-33, 31], [-26.5, 31.5], [-30, 23.5],
      ].map(([x, z], i) => (
        <Bush key={i} x={x} z={z} seed={i} />
      ))}
      <Pond x={-34.5} z={36} r={1.8} />
    </group>
  );
}

/** Keeps the camera trained on the selected agent, preserving the user's angle and zoom. */
function FollowCamera({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree();
  const target = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const { selected, agents } = useWorld.getState();
    const c = controls.current;
    const a = selected ? agents[selected] : undefined;
    if (!c || !a) return;
    const { x, z } = positionAt(a, performance.now());
    target.set(x, 1, z);
    const delta = target.clone().sub(c.target).multiplyScalar(Math.min(1, dt * 4));
    c.target.add(delta);
    camera.position.add(delta);
    c.update();
  });
  return null;
}

export function CityScene3D() {
  const map = useWorld((s) => s.map);
  const agents = useWorld((s) => s.agents);
  const selected = useWorld((s) => s.selected);
  const setSelected = useWorld((s) => s.setSelected);
  const layout = useMemo(() => (map ? buildLayout(map) : null), [map]);
  const controls = useRef<OrbitControlsImpl>(null);
  if (!map || !layout) return null;
  const plaza = map.places.find((p) => p.id === "loc:plaza");
  const square = map.places.find((p) => p.id === "loc:square");
  const node = (id?: string) => map.nodes.find((n) => n.id === id);
  const plazaNode = node(plaza?.anchor);
  const squareNode = node(square?.anchor);

  return (
    <Canvas
      shadows="soft"
      dpr={[1, 2]}
      camera={{ position: [48, 42, 62], fov: 42, near: 0.5, far: 600 }}
      gl={{ antialias: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      onPointerMissed={() => setSelected(null)}
    >
      <Sky sunPosition={SUN} turbidity={6} rayleigh={1.2} mieCoefficient={0.006} mieDirectionalG={0.85} />
      <fog attach="fog" args={["#e8d9c6", 140, 320]} />
      <hemisphereLight args={["#fff4e0", "#5f7d4f", 0.65]} />
      <directionalLight
        position={SUN}
        intensity={2.6}
        color="#ffe2b8"
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-85}
        shadow-camera-right={85}
        shadow-camera-top={85}
        shadow-camera-bottom={-85}
        shadow-camera-far={300}
      />
      <Ground map={map} />
      <Streets layout={layout} />
      {plazaNode && (
        <>
          <Plaza x={plazaNode.x} z={plazaNode.z} size={15} />
          <Fountain x={plazaNode.x + 4} z={plazaNode.z + 4} />
        </>
      )}
      {squareNode && <Plaza x={squareNode.x} z={squareNode.z} size={12} color="#cfc8d6" />}
      <Buildings map={map} buildings={layout.buildings} />
      {layout.trees.map((t) => (
        <Tree key={t.seed} x={t.x} z={t.z} seed={t.seed} />
      ))}
      {layout.lamps.map((l) => (
        <Lamp key={l.seed} {...l} />
      ))}
      {layout.cars.map((c) => (
        <Car key={c.seed} {...c} />
      ))}
      <Park />
      <CityObjects map={map} />
      <PlaceLabels map={map} />
      {Object.values(agents).map((a) => (
        <Character key={a.id} agent={a} selected={a.id === selected} onSelect={setSelected} />
      ))}
      <FollowCamera controls={controls} />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2.15}
        minDistance={6}
        maxDistance={180}
        target={[0, 0, 0]}
      />
      <EffectComposer multisampling={4}>
        <N8AO aoRadius={2.5} intensity={2.2} distanceFalloff={1} />
        <Bloom luminanceThreshold={0.9} intensity={0.35} mipmapBlur />
        <Vignette offset={0.25} darkness={0.45} />
      </EffectComposer>
    </Canvas>
  );
}
