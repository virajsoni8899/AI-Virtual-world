/** The planet: terrain coloured by biome, an ocean, atmosphere glow, stars and drifting clouds. */
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { outlineMaterial, toonMaterial } from "../anime/toon";
import { PLANET_RADIUS_M } from "./sphere";
import { BIOME_COLOURS, colourAt, elevationAt } from "./terrain";

const R = PLANET_RADIUS_M;

function buildTerrain(detail: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  g = mergeVertices(g);
  const pos = g.getAttribute("position");
  const colours = new Float32Array(pos.count * 3);
  const dir = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    const h = elevationAt(dir);
    const shown = Math.max(h, -12); // sea floor shallow enough to tint the water
    pos.setXYZ(i, dir.x * (R + shown), dir.y * (R + shown), dir.z * (R + shown));
    c.set(BIOME_COLOURS[colourAt(dir, h)]);
    colours.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

const atmosphereMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.BackSide,
  blending: THREE.AdditiveBlending,
  uniforms: { glow: { value: new THREE.Color("#8fd3ff") } },
  vertexShader: `
    varying vec3 vNormal;
    varying vec3 vView;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vNormal = normalize(normalMatrix * normal);
      vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 glow;
    varying vec3 vNormal;
    varying vec3 vView;
    void main() {
      float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.5);
      gl_FragColor = vec4(glow * rim * 1.1, rim * 0.9);
    }`,
});

function Stars() {
  const geo = useMemo(() => {
    const n = 1800;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(R * 9 + Math.random() * R * 2);
      p.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, []);
  return (
    <points geometry={geo}>
      <pointsMaterial color="#ffffff" size={2.2} sizeAttenuation={false} />
    </points>
  );
}

function Clouds() {
  const group = useRef<THREE.Group>(null);
  const puff = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const items = useMemo(() => {
    const out: { pos: THREE.Vector3; q: THREE.Quaternion; s: number }[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) {
      const n = new THREE.Vector3(rnd() * 2 - 1, (rnd() * 2 - 1) * 0.8, rnd() * 2 - 1).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      const s = 50 + rnd() * 60;
      for (let k = 0; k < 4; k++) {
        const off = new THREE.Vector3((rnd() - 0.5) * 3 * s * 0.6, (rnd() - 0.3) * s * 0.3, (rnd() - 0.5) * 2 * s * 0.6).applyQuaternion(q);
        out.push({ pos: n.clone().multiplyScalar(R + 420).add(off), q, s: s * (0.55 + rnd() * 0.5) });
      }
    }
    return out;
  }, []);
  const mesh = useRef<THREE.InstancedMesh>(null);
  useMemo(() => undefined, []);
  useFrame((_, dt) => {
    if (group.current) group.current.rotation.y += dt * 0.004; // clouds drift around the planet
  });
  return (
    <group ref={group}>
      <instancedMesh
        ref={(m) => {
          if (!m || mesh.current === m) return;
          mesh.current = m;
          const t = new THREE.Object3D();
          items.forEach((it, i) => {
            t.position.copy(it.pos);
            t.quaternion.copy(it.q);
            t.scale.set(it.s, it.s * 0.55, it.s);
            t.updateMatrix();
            m.setMatrixAt(i, t.matrix);
          });
          m.instanceMatrix.needsUpdate = true;
        }}
        args={[puff, toonMaterial("#ffffff"), items.length]}
      />
    </group>
  );
}

function Ocean() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 0.8) * 0.00004);
  });
  return (
    <mesh ref={ref} renderOrder={1}>
      {/* a touch below R, so the sea can never show through the levelled city ground */}
      <sphereGeometry args={[R - 2, 128, 96]} />
      <meshToonMaterial color="#4aa8ec" transparent opacity={0.82} />
    </mesh>
  );
}

export function Planet({ outlines }: { outlines: boolean }) {
  const terrain = useMemo(() => buildTerrain(84), []);
  return (
    <group>
      <mesh geometry={terrain} material={toonMaterial("#ffffff", { vertexColors: true })} receiveShadow />
      {outlines && <mesh geometry={terrain} material={outlineMaterial()} scale={1.0006} />}
      <Ocean />
      <mesh material={atmosphereMaterial} scale={1.09}>
        <sphereGeometry args={[R, 64, 48]} />
      </mesh>
      <Clouds />
      <Stars />
    </group>
  );
}
