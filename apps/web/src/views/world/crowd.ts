/** The agents, drawn as one instanced mesh per body part so that a crowd costs few draw calls.
 * Agents inside a building are not drawn; their name tag waits at the door. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { positionAt, type AgentView, type CityMap } from "../../store/world";
import { appearanceFor, facing, walkPose } from "./appearance";
import { PLACES, frameAt } from "./globe";
import { toon } from "./look";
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
      return mergeGeometries([
        ...base,
        blob(0.2, -0.56, 0.05, -0.1),
        blob(0.2, 0.56, 0.05, -0.1),
        blob(0.15, -0.6, -0.3, -0.1),
        blob(0.15, 0.6, -0.3, -0.1),
      ]);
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

const part = new THREE.Object3D();
part.rotation.order = "YXZ";
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const colour = new THREE.Color();
const stand = new THREE.Matrix4();
const placed = new THREE.Matrix4();

export class Crowd {
  readonly group = new THREE.Group();
  private readonly skin = toon({ vertexColors: false });
  private readonly eyes = toon({ vertexColors: true });
  private meshes = new Map<Part, THREE.InstancedMesh>();
  private capacity = 0;
  private motion = new Map<string, Motion>();
  private coloured: string | null = null;

  /** Direction an agent faces, as a model turn in radians (0 = south). */
  heading(id: string): number {
    return this.motion.get(id)?.heading ?? 0;
  }

  private resize(count: number): void {
    const size = growCapacity(count, this.capacity);
    if (size === this.capacity) return;
    this.capacity = size;
    this.coloured = null;
    for (const m of this.meshes.values()) {
      this.group.remove(m);
      m.dispose();
    }
    for (const p of PARTS) {
      const m = new THREE.InstancedMesh(geometries[p], p === "eyes" ? this.eyes : this.skin, size);
      m.frustumCulled = false;
      m.castShadow = p !== "eyes";
      this.meshes.set(p, m);
      this.group.add(m);
    }
  }

  update(
    agents: AgentView[],
    insideOf: (a: AgentView) => unknown,
    ground: (x: number, z: number) => number,
    nowMs: number,
    dt: number,
    draw: boolean,
  ): void {
    this.group.visible = draw && agents.length > 0;
    this.resize(agents.length);
    const who = agents.map((a) => `${a.id}${a.role ?? ""}`).join();
    if (who !== this.coloured) {
      this.coloured = who;
      for (const [p, m] of this.meshes) {
        agents.forEach((a, i) => m.setColorAt(i, colour.set(colourOf(p, appearanceFor(a.id, a.role)))));
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      const ids = new Set(agents.map((a) => a.id));
      for (const id of this.motion.keys()) if (!ids.has(id)) this.motion.delete(id);
    }
    agents.forEach((a, i) => {
      const { x, z } = positionAt(a, nowMs);
      let m = this.motion.get(a.id);
      if (!m) this.motion.set(a.id, (m = { x, z, heading: 0, phase: 0, amount: 0 }));
      const [dx, dz] = [x - m.x, z - m.z];
      const moved = Math.hypot(dx, dz);
      m.x = x;
      m.z = z;
      const walking = a.activity === "walking" && moved > 1e-4;
      if (walking) {
        const turn = facing(dx, dz) - m.heading;
        m.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 10);
        m.phase += moved * STRIDE;
      }
      m.amount += ((walking ? 1 : 0) - m.amount) * Math.min(1, dt * 8);
      if (!draw) return;
      if (insideOf(a)) {
        for (const mesh of this.meshes.values()) mesh.setMatrixAt(i, hidden);
        return;
      }
      const look = appearanceFor(a.id);
      const shape = partTransforms(
        { x: 0, z: 0, activity: a.activity },
        walkPose(m.phase, m.amount),
        m.heading,
        look.height * DISPLAY_SCALE,
        look.hairStyle as HairStyle,
      );
      frameAt(PLACES.harbour, x, z, ground(x, z), stand);
      for (const [p, mesh] of this.meshes) {
        const t = shape[p];
        if (!t) {
          mesh.setMatrixAt(i, hidden);
          continue;
        }
        part.position.set(...t.pos);
        part.rotation.set(t.rotX, t.rotY, 0);
        part.scale.set(...t.scale);
        part.updateMatrix();
        mesh.setMatrixAt(i, placed.multiplyMatrices(stand, part.matrix));
      }
    });
    for (const mesh of this.meshes.values()) {
      mesh.count = agents.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** The building an agent is in, if any. */
export function buildingOf(map: CityMap): (a: AgentView) => CityMap["buildings"][number] | undefined {
  const indoor = new Set([
    ...map.places.filter((p) => p.indoor).map((p) => p.id),
    ...(map.homes ?? []).map((h) => h.id),
  ]);
  const byPlace = new Map(map.buildings.filter((b) => b.place && indoor.has(b.place)).map((b) => [b.place, b]));
  return (a) => (a.activity !== "walking" && a.place ? byPlace.get(a.place) : undefined);
}
