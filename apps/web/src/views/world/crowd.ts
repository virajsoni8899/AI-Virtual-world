/** The agents: one mesh drawn once for everybody, each with their own pose, build and clothes.
 * Agents inside a building are not drawn; their name tag waits at the door. */
import * as THREE from "three";
import { positionAt, type AgentView, type CityMap } from "../../store/world";
import { type Appearance, BOTTOMS, HAIR_STYLES, TOPS, appearanceFor, facing } from "./appearance";
import { BONE_TEXELS, PAINT, SHADOW, VERTEX, personGeometry } from "./body";
import { PLACES, frameAt } from "./globe";
import { surface } from "./look";
import { DISPLAY_SCALE, growCapacity, poseFor, setBones } from "./rig";

/** Walk-cycle radians per metre: two steps of a person drawn at `DISPLAY_SCALE`. */
const STRIDE = 3.7;
const LOOK_TEXELS = 6;

interface Motion {
  x: number;
  z: number;
  heading: number;
  phase: number;
  amount: number;
  /** Where in their small idle movements this person is, so that nobody moves in step. */
  offset: number;
}

const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const stand = new THREE.Matrix4();
const turn = new THREE.Matrix4();
const size = new THREE.Vector3();
const colour = new THREE.Color();

const table = (width: number, rows: number) => {
  const t = new THREE.DataTexture(new Float32Array(width * rows * 4), width, rows, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};

function writeLook(look: Appearance, out: Float32Array, row: number): void {
  const cells: [string, number][] = [
    [look.skin, HAIR_STYLES.indexOf(look.hairStyle)],
    [look.hair, 0],
    [look.shirt, TOPS.indexOf(look.top)],
    [look.pants, BOTTOMS.indexOf(look.bottom)],
    [look.shoes, 0],
    [look.eyes, Number(look.lightInner)],
  ];
  cells.forEach(([c, extra], k) => {
    colour.set(c).toArray(out, (row * LOOK_TEXELS + k) * 4);
    out[(row * LOOK_TEXELS + k) * 4 + 3] = extra;
  });
}

export class Crowd {
  readonly group = new THREE.Group();
  private readonly shapes = { near: personGeometry(true), far: personGeometry(false) };
  private readonly tables = { uBones: { value: table(1, 1) }, uLooks: { value: table(1, 1) } };
  private readonly material = surface(
    { vertexColors: false },
    { vertex: VERTEX, fragment: PAINT, uniforms: this.tables },
  );
  private readonly shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  private people: THREE.InstancedMesh | null = null;
  private capacity = 0;
  private motion = new Map<string, Motion>();
  private dressed: string | null = null;

  constructor() {
    this.shadow.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.tables);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>\n${SHADOW.head}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${SHADOW.begin}`);
    };
  }

  /** Direction an agent faces, as a model turn in radians (0 = south). */
  heading(id: string): number {
    return this.motion.get(id)?.heading ?? 0;
  }

  private resize(count: number): THREE.InstancedMesh {
    const room = growCapacity(count, this.capacity);
    if (this.people && room === this.capacity) return this.people;
    this.capacity = room;
    this.dressed = null;
    if (this.people) {
      this.group.remove(this.people);
      this.people.dispose();
    }
    for (const [t, width] of [
      [this.tables.uBones, BONE_TEXELS],
      [this.tables.uLooks, LOOK_TEXELS],
    ] as const) {
      t.value.dispose();
      t.value = table(width, room);
    }
    const m = new THREE.InstancedMesh(this.shapes.near, this.material, room);
    m.customDepthMaterial = this.shadow;
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return (this.people = m);
  }

  update(
    agents: AgentView[],
    insideOf: (a: AgentView) => unknown,
    ground: (x: number, z: number) => number,
    nowMs: number,
    dt: number,
    draw: boolean,
    near: boolean,
  ): void {
    this.group.visible = draw && agents.length > 0;
    const people = this.resize(agents.length);
    people.geometry = near ? this.shapes.near : this.shapes.far;
    const who = agents.map((a) => `${a.id}${a.role ?? ""}`).join();
    if (who !== this.dressed) {
      this.dressed = who;
      const looks = this.tables.uLooks.value;
      agents.forEach((a, i) => writeLook(appearanceFor(a.id, a.role), looks.image.data as Float32Array, i));
      looks.needsUpdate = true;
      const ids = new Set(agents.map((a) => a.id));
      for (const id of this.motion.keys()) if (!ids.has(id)) this.motion.delete(id);
    }
    const bones = this.tables.uBones.value;
    agents.forEach((a, i) => {
      const { x, z } = positionAt(a, nowMs);
      const look = appearanceFor(a.id);
      let m = this.motion.get(a.id);
      if (!m) this.motion.set(a.id, (m = { x, z, heading: 0, phase: 0, amount: 0, offset: look.height * 977 }));
      const [dx, dz] = [x - m.x, z - m.z];
      const moved = Math.hypot(dx, dz);
      m.x = x;
      m.z = z;
      const walking = a.activity === "walking" && moved > 1e-4;
      if (walking) {
        const by = facing(dx, dz) - m.heading;
        m.heading += Math.atan2(Math.sin(by), Math.cos(by)) * Math.min(1, dt * 10);
        m.phase += moved * (STRIDE / look.height);
      }
      m.amount += ((walking ? 1 : 0) - m.amount) * Math.min(1, dt * 8);
      if (!draw) return;
      if (insideOf(a)) {
        people.setMatrixAt(i, hidden);
        return;
      }
      const pose = poseFor(a.activity, m.phase, m.amount, nowMs / 1000 + m.offset, {
        talking: !!a.speech && a.speech.until > nowMs,
        emote: a.emote && a.emote.until > nowMs ? a.emote.kind : "",
      });
      setBones(pose, bones.image.data as Float32Array, i * BONE_TEXELS * 4);
      const tall = look.height * DISPLAY_SCALE;
      frameAt(PLACES.harbour, x, z, ground(x, z), stand);
      stand.multiply(turn.makeRotationY(m.heading)).scale(size.set(tall * look.build, tall, tall * look.build));
      people.setMatrixAt(i, stand);
    });
    people.count = agents.length;
    people.instanceMatrix.needsUpdate = true;
    bones.needsUpdate = true;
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
