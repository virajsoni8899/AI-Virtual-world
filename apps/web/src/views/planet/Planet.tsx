/** The planet: land, sea, a drifting cloud layer, atmosphere glow and stars. */
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CLOUD_ALT_M, SEA_M, cloudMaterial, nature, oceanMaterial, terrainMaterial } from "./nature";
import { PLANET_RADIUS_M } from "./sphere";
import { elevationAt, forestAt } from "./terrain";

const R = PLANET_RADIUS_M;

/** The land and the sea share one mesh layout, so the depth of the water (and with it the shallows
 * and the foam line) matches the shore exactly. */
function buildSurface(detail: number): { land: THREE.BufferGeometry[]; sea: THREE.BufferGeometry[] } {
  let land: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  land.deleteAttribute("normal");
  land.deleteAttribute("uv");
  land = mergeVertices(land);
  const pos = land.getAttribute("position");
  const n = pos.count;
  const forest = new Float32Array(n);
  const depth = new Float32Array(n);
  const seaPos = new Float32Array(n * 3);
  const seaNormal = new Float32Array(n * 3);
  const dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    const h = elevationAt(dir);
    const shown = Math.max(h, -14); // no need to model the sea floor any deeper
    pos.setXYZ(i, dir.x * (R + shown), dir.y * (R + shown), dir.z * (R + shown));
    forest[i] = forestAt(dir);
    depth[i] = SEA_M - h;
    dir.toArray(seaNormal, i * 3);
    dir.multiplyScalar(R + SEA_M).toArray(seaPos, i * 3);
  }
  land.setAttribute("forest", new THREE.BufferAttribute(forest, 1));
  land.computeVertexNormals();

  const sea = new THREE.BufferGeometry();
  sea.setAttribute("position", new THREE.BufferAttribute(seaPos, 3));
  sea.setAttribute("normal", new THREE.BufferAttribute(seaNormal, 3));
  sea.setAttribute("depth", new THREE.BufferAttribute(depth, 1));
  const all = Array.from(land.index!.array);
  // one mesh per face of the icosahedron: pieces outside the view are skipped entirely
  const perFace = all.length / 20;
  const faces = Array.from({ length: 20 }, (_, f) => all.slice(f * perFace, (f + 1) * perFace));
  const isWet = (tri: number[]) => tri.some((v) => depth[v] > -1); // no sea under dry land
  return {
    land: faces.map((f) => piece(land, f)),
    sea: faces.map((f) => piece(sea, f.filter((_, i) => isWet(f.slice(i - (i % 3), i - (i % 3) + 3))))).filter((g) => g.index!.count > 0),
  };
}

/** Part of a mesh: shares all vertex data, with its own triangles and bounds. */
function piece(from: THREE.BufferGeometry, index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(from.attributes)) g.setAttribute(name, a);
  g.setIndex(index);
  const pos = from.getAttribute("position");
  g.boundingSphere = new THREE.Sphere().setFromPoints(index.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i)));
  return g;
}

/** Air glow: strongest just above the horizon and gone at the top of the atmosphere. Worked out from
 * how close each line of sight passes to the planet's centre, so it has no hard rim. */
const ATMOSPHERE = 1.09;
const atmosphereMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.BackSide,
  blending: THREE.AdditiveBlending,
  uniforms: { glow: { value: new THREE.Color("#6fb6ff") }, uSun: nature.uSun },
  vertexShader: `
    varying vec3 vW;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform vec3 glow, uSun;
    varying vec3 vW;
    const float R = ${R.toFixed(1)};
    void main() {
      vec3 ray = normalize(vW - cameraPosition);
      vec3 nearest = cameraPosition - ray * dot(cameraPosition, ray);
      float pass = length(nearest) / R;
      float outside = pow(1.0 - smoothstep(1.0, ${ATMOSPHERE.toFixed(2)}, pass), 2.5);
      float overDisc = pow(smoothstep(0.72, 1.0, pass), 3.0) * 0.55;
      float inSpace = smoothstep(R * 1.12, R * 1.7, length(cameraPosition));
      float day = smoothstep(-0.35, 0.35, dot(normalize(nearest), uSun));
      gl_FragColor = vec4(glow * (pass < 1.0 ? overDisc : outside * 0.55) * inSpace * (0.1 + 0.9 * day), 1.0);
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

export function Planet() {
  const { land, sea } = useMemo(() => buildSurface(96), []);
  useFrame(({ clock }) => {
    nature.uTime.value = clock.elapsedTime;
  });
  return (
    <group>
      {land.map((g, i) => (
        <mesh key={`land${i}`} geometry={g} material={terrainMaterial()} receiveShadow />
      ))}
      {sea.map((g, i) => (
        <mesh key={`sea${i}`} geometry={g} material={oceanMaterial()} renderOrder={1} />
      ))}
      <mesh material={cloudMaterial()} renderOrder={2}>
        <sphereGeometry args={[R + CLOUD_ALT_M, 96, 64]} />
      </mesh>
      <mesh material={atmosphereMaterial} scale={ATMOSPHERE} renderOrder={3}>
        <sphereGeometry args={[R, 64, 48]} />
      </mesh>
      <Stars />
    </group>
  );
}
