/** Instanced anime characters: one InstancedMesh per body part for the whole crowd, so 50 agents
 * cost about a dozen draw calls. Poses come from the tested rig maths. */
import { useFrame } from "@react-three/fiber";
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { positionAt, useWorld, type AgentView } from "../../../store/world";
import { appearanceFor, facing, walkPose } from "../../scene/appearance";
import { outlineMaterial, toonMaterial } from "../toon";
import { DISPLAY_SCALE, PARTS, growCapacity, partTransforms, type HairStyle, type Part } from "./rig";

const STRIDE = 3.2; // walk-cycle radians per metre

function cap(r = 0.54): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.56).toNonIndexed();
}
function fringe(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.86, 0.22, 0.2);
  g.translate(0, 0.28, 0.4);
  return g.toNonIndexed();
}
function blob(r: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 8, 5);
  g.translate(x, y, z);
  return g.toNonIndexed();
}

function hairGeometry(style: HairStyle): THREE.BufferGeometry {
  const base = [cap(), fringe()];
  switch (style) {
    case "long": {
      const back = new THREE.BoxGeometry(0.92, 0.95, 0.24);
      back.translate(0, -0.25, -0.36);
      return mergeGeometries([...base, back.toNonIndexed()]);
    }
    case "bun":
      return mergeGeometries([...base, blob(0.22, 0, 0.5, -0.28)]);
    case "twin":
      return mergeGeometries([...base, blob(0.2, -0.56, 0.05, -0.1), blob(0.2, 0.56, 0.05, -0.1), blob(0.15, -0.6, -0.3, -0.1), blob(0.15, 0.6, -0.3, -0.1)]);
    case "spiky": {
      const spikes = [-0.3, 0, 0.3].map((x) => {
        const c = new THREE.ConeGeometry(0.16, 0.36, 5);
        c.rotateX(-0.5);
        c.translate(x, 0.55, -0.05);
        return c.toNonIndexed();
      });
      return mergeGeometries([...base, ...spikes]);
    }
    default:
      return mergeGeometries(base);
  }
}

function eyesGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const n = g.getAttribute("position").count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return g;
  };
  for (const x of [-0.075, 0.075]) {
    const iris = new THREE.SphereGeometry(1, 6, 4).toNonIndexed();
    iris.scale(0.045, 0.065, 0.02);
    iris.translate(x, 0, 0);
    parts.push(paint(iris, "#ffffff")); // tinted per agent by instance colour
    const shine = new THREE.SphereGeometry(1, 4, 3).toNonIndexed();
    shine.scale(0.014, 0.016, 0.01);
    shine.translate(x + 0.014, 0.02, 0.018);
    parts.push(paint(shine, "#ffffff"));
  }
  return mergeGeometries(parts);
}

const geometries: Record<Part, THREE.BufferGeometry> = {
  head: new THREE.SphereGeometry(0.5, 14, 9),
  eyes: eyesGeometry(),
  torso: new THREE.CylinderGeometry(0.46, 0.5, 1, 8),
  hips: new THREE.BoxGeometry(1, 1, 1),
  upperArmL: new THREE.CylinderGeometry(0.5, 0.45, 1, 6),
  upperArmR: new THREE.CylinderGeometry(0.5, 0.45, 1, 6),
  lowerArmL: new THREE.CylinderGeometry(0.45, 0.5, 1, 6),
  lowerArmR: new THREE.CylinderGeometry(0.45, 0.5, 1, 6),
  thighL: new THREE.CylinderGeometry(0.5, 0.45, 1, 6),
  thighR: new THREE.CylinderGeometry(0.5, 0.45, 1, 6),
  shinL: new THREE.CylinderGeometry(0.45, 0.55, 1, 6),
  shinR: new THREE.CylinderGeometry(0.45, 0.55, 1, 6),
  hairShort: hairGeometry("short"),
  hairLong: hairGeometry("long"),
  hairBun: hairGeometry("bun"),
  hairTwin: hairGeometry("twin"),
  hairSpiky: hairGeometry("spiky"),
};
const SHADOW_GEO = new THREE.CircleGeometry(1, 20);
const SHADOW_Y = 0.1; // above plazas (0.08) and pavements (0.06)
const OUTLINED: ReadonlySet<Part> = new Set(["head", "torso", "hairShort", "hairLong", "hairBun", "hairTwin", "hairSpiky"]);

function colourOf(part: Part, look: ReturnType<typeof appearanceFor>): string {
  if (part === "head" || part === "lowerArmL" || part === "lowerArmR") return look.skin;
  if (part === "eyes") return look.eyes;
  if (part.startsWith("hair")) return look.hair;
  if (part === "torso" || part === "upperArmL" || part === "upperArmR") return look.shirt;
  return look.pants;
}

interface Motion {
  x: number;
  z: number;
  heading: number;
  phase: number;
  amount: number;
}

const tmp = new THREE.Object3D();
tmp.rotation.order = "YXZ";
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const col = new THREE.Color();

export const AnimeCrowd = memo(function AnimeCrowd({ outlines }: { outlines: boolean }) {
  const agents = useWorld((s) => s.agents);
  const list = useMemo(() => Object.values(agents), [agents]);
  const capacity = useRef(32);
  capacity.current = growCapacity(list.length, capacity.current);
  const size = capacity.current;
  const meshes = useRef<Partial<Record<Part, THREE.InstancedMesh>>>({});
  const inks = useRef<Partial<Record<Part, THREE.InstancedMesh>>>({});
  const shadows = useRef<THREE.InstancedMesh>(null);
  const motion = useRef(new Map<string, Motion>());

  // colours change only when the set of agents changes
  useLayoutEffect(() => {
    for (const part of PARTS) {
      const m = meshes.current[part];
      if (!m) continue;
      list.forEach((a, i) => m.setColorAt(i, col.set(colourOf(part, appearanceFor(a.id, a.role)))));
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, [list, size]);

  useFrame((_, dt) => {
    const now = performance.now();
    const seen = new Set<string>();
    list.forEach((a: AgentView, i) => {
      seen.add(a.id);
      const look = appearanceFor(a.id);
      const { x, z } = positionAt(a, now);
      let m = motion.current.get(a.id);
      if (!m) {
        m = { x, z, heading: 0, phase: 0, amount: 0 };
        motion.current.set(a.id, m);
      }
      const dx = x - m.x;
      const dz = z - m.z;
      const moved = Math.hypot(dx, dz);
      m.x = x;
      m.z = z;
      const walking = a.activity === "walking" && moved > 1e-4;
      if (walking) {
        const diff = Math.atan2(Math.sin(facing(dx, dz) - m.heading), Math.cos(facing(dx, dz) - m.heading));
        m.heading += diff * Math.min(1, dt * 10);
        m.phase += moved * STRIDE;
      }
      m.amount += ((walking ? 1 : 0) - m.amount) * Math.min(1, dt * 8);
      const t = partTransforms({ x, z, activity: a.activity }, walkPose(m.phase, m.amount), m.heading, look.height * DISPLAY_SCALE, look.hairStyle as HairStyle);
      for (const part of PARTS) {
        const tr = t[part];
        const mesh = meshes.current[part];
        const ink = inks.current[part];
        if (!tr) {
          mesh?.setMatrixAt(i, hidden);
          ink?.setMatrixAt(i, hidden);
          continue;
        }
        tmp.position.set(tr.pos[0], tr.pos[1] + 0.06, tr.pos[2]);
        tmp.rotation.set(tr.rotX, tr.rotY, 0);
        tmp.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
        tmp.updateMatrix();
        mesh?.setMatrixAt(i, tmp.matrix);
        if (ink) {
          tmp.scale.multiplyScalar(1.1);
          tmp.updateMatrix();
          ink.setMatrixAt(i, tmp.matrix);
        }
      }
      tmp.position.set(x, SHADOW_Y, z);
      tmp.rotation.set(-Math.PI / 2, 0, 0);
      tmp.scale.set(0.42 * DISPLAY_SCALE, 0.42 * DISPLAY_SCALE, 0.42 * DISPLAY_SCALE);
      tmp.updateMatrix();
      shadows.current?.setMatrixAt(i, tmp.matrix);
    });
    for (let i = list.length; i < size; i++) {
      for (const part of PARTS) {
        meshes.current[part]?.setMatrixAt(i, hidden);
        inks.current[part]?.setMatrixAt(i, hidden);
      }
      shadows.current?.setMatrixAt(i, hidden);
    }
    for (const m of [...Object.values(meshes.current), ...Object.values(inks.current), shadows.current]) {
      if (m) m.instanceMatrix.needsUpdate = true;
    }
    for (const id of motion.current.keys()) if (!seen.has(id)) motion.current.delete(id);
  });

  return (
    <group>
      {PARTS.map((part) => (
        <group key={`${part}-${size}`}>
          <instancedMesh
            ref={(m) => {
              if (m) meshes.current[part] = m;
            }}
            args={[geometries[part], toonMaterial("#ffffff", { vertexColors: part === "eyes" }), size]}
            frustumCulled={false}
          />
          {outlines && OUTLINED.has(part) && (
            <instancedMesh
              ref={(m) => {
                if (m) inks.current[part] = m;
              }}
              args={[geometries[part], outlineMaterial(), size]}
              frustumCulled={false}
            />
          )}
        </group>
      ))}
      <instancedMesh ref={shadows} args={[SHADOW_GEO, undefined, size]} frustumCulled={false}>
        <meshBasicMaterial color="#000000" transparent opacity={0.22} depthWrite={false} />
      </instancedMesh>
      {list.map((a) => (
        <HitTarget key={a.id} agent={a} />
      ))}
    </group>
  );
});

/** Invisible capsule over each agent so it can be clicked (not drawn). */
function HitTarget({ agent }: { agent: AgentView }) {
  const ref = useRef<THREE.Mesh>(null);
  const setSelected = useWorld((s) => s.setSelected);
  useFrame(() => {
    const { x, z } = positionAt(agent, performance.now());
    ref.current?.position.set(x, 0.85 * DISPLAY_SCALE, z);
  });
  return (
    <mesh
      ref={ref}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 4) return; // that was a drag to pan, not a click
        setSelected(agent.id);
      }}
      onPointerOver={() => (document.body.style.cursor = "pointer")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      <capsuleGeometry args={[0.45 * DISPLAY_SCALE, 0.9 * DISPLAY_SCALE, 2, 6]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}
