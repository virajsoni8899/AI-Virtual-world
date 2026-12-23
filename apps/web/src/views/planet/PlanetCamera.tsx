/** One continuous camera from the whole planet down to street level.
 *
 * State: the point on the planet we look at (`dir`, a unit vector), the height above it (`alt`)
 * and a heading. Far away the camera looks straight down at the globe; as it comes closer it
 * tilts to the angled district view, and near the ground to a low street-level view. */
import { PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { positionAt, useWorld } from "../../store/world";
import { PLANET_RADIUS_M, latLonToUnit, type DistrictFrame } from "./sphere";
import { LEVEL_ANGLE, elevationAt } from "./terrain";

const R = PLANET_RADIUS_M;
export const MIN_ALT = 7;
export const MAX_ALT = 10200;
/** How high the camera arrives above a district: the middle of the city fills the view. */
export const CITY_ALT = 210;

export interface PlanetCamState {
  dir: THREE.Vector3;
  alt: number;
  yawDeg: number;
  fly: { dir: THREE.Vector3; alt: number } | null;
}

export const planetCam: PlanetCamState = {
  dir: new THREE.Vector3(0, 0, 1),
  alt: MAX_ALT,
  yawDeg: 0,
  fly: null,
};

/** `?view=lat,lon,height` in the address opens the world at that spot. */
export function viewFromUrl(search: string): { dir: THREE.Vector3; alt: number } | null {
  const v = new URLSearchParams(search).get("view")?.split(",").map(Number) ?? [];
  if (v.length !== 3 || !v.every(Number.isFinite)) return null;
  return { dir: latLonToUnit(v[0], v[1]), alt: THREE.MathUtils.clamp(v[2], MIN_ALT, MAX_ALT) };
}

/** Pitch (degrees above the horizon) for a height: 90 far away, ~40 for the city, ~16 at street. */
export function pitchFor(alt: number): number {
  const l = Math.log(alt);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * THREE.MathUtils.clamp(t, 0, 1);
  if (alt >= 2600) return 90;
  if (alt >= 260) return lerp(42, 90, (l - Math.log(260)) / (Math.log(2600) - Math.log(260)));
  return lerp(16, 42, (l - Math.log(MIN_ALT * 2)) / (Math.log(260) - Math.log(MIN_ALT * 2)));
}

/** Ground height under a direction, on the flat district plane if inside one. */
function groundAt(dir: THREE.Vector3, frame: DistrictFrame): number {
  const c = dir.dot(frame.normal);
  const inside = Math.acos(THREE.MathUtils.clamp(c, -1, 1)) < LEVEL_ANGLE;
  return inside ? R / c - R : Math.max(0, elevationAt(dir));
}

const tmpN = new THREE.Vector3();
const tmpF = new THREE.Vector3();
const tmpE = new THREE.Vector3();
const tmpG = new THREE.Vector3();
const tmpA = new THREE.Vector3();

export function PlanetCamera({ frame }: { frame: DistrictFrame }) {
  const cam = useRef<THREE.PerspectiveCamera>(null);
  const { gl } = useThree();
  const yaw = useRef(planetCam.yawDeg);

  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let moved = 0;
    let last = { x: 0, y: 0 };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = 0;
      last = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      last = { x: e.clientX, y: e.clientY };
      if (moved < 4) return;
      if (useWorld.getState().selected) useWorld.getState().setSelected(null);
      planetCam.fly = null;
      // metres per pixel at the ground, turned into an angle around the planet
      const visible = 2 * planetCam.alt * Math.tan(THREE.MathUtils.degToRad(25));
      const ang = (visible / el.clientHeight) / R;
      const n = planetCam.dir;
      tmpF.set(0, 1, 0).addScaledVector(n, -n.y);
      if (tmpF.lengthSq() < 1e-9) tmpF.set(0, 0, -1);
      tmpF.normalize().applyAxisAngle(n, THREE.MathUtils.degToRad(-yaw.current));
      tmpE.crossVectors(tmpF, n).normalize();
      planetCam.dir.addScaledVector(tmpE, dx * ang).addScaledVector(tmpF, dy * ang).normalize();
    };
    const up = () => {
      dragging = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      planetCam.fly = null;
      const k = Math.exp(THREE.MathUtils.clamp(e.deltaY, -200, 200) * 0.0016);
      planetCam.alt = THREE.MathUtils.clamp(planetCam.alt * k, MIN_ALT, MAX_ALT);
    };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.repeat || (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA"))) return;
      if (e.key === "q" || e.key === "Q") useWorld.getState().rotate(-1);
      if (e.key === "e" || e.key === "E") useWorld.getState().rotate(1);
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
    };
  }, [gl]);

  useFrame((_, dt) => {
    const c = cam.current;
    if (!c) return;
    const k = Math.min(1, dt * 2.5);
    // follow the selected agent
    const { selected, agents, yawIndex } = useWorld.getState();
    const a = selected ? agents[selected] : undefined;
    if (a) {
      const p = positionAt(a, performance.now());
      if (Number.isFinite(p.x) && Number.isFinite(p.z)) {
        tmpA.set(p.x, 0, p.z).applyQuaternion(frame.quaternion).add(frame.origin).normalize();
        planetCam.dir.lerp(tmpA, Math.min(1, dt * 4)).normalize();
        if (planetCam.alt > 90) planetCam.alt += (90 - planetCam.alt) * k;
      }
    }
    // fly-to (district labels, first arrival)
    if (planetCam.fly) {
      planetCam.dir.lerp(planetCam.fly.dir, k).normalize();
      planetCam.alt = Math.exp(Math.log(planetCam.alt) + (Math.log(planetCam.fly.alt) - Math.log(planetCam.alt)) * k);
      if (planetCam.dir.distanceTo(planetCam.fly.dir) < 1e-4 && Math.abs(planetCam.alt - planetCam.fly.alt) < 1) {
        planetCam.fly = null;
      }
    }
    // heading turns in quarter steps along the shortest arc
    const goal = yawIndex * 90 + 45;
    yaw.current += (((((goal - yaw.current) % 360) + 540) % 360) - 180) * Math.min(1, dt * 6);

    const n = tmpN.copy(planetCam.dir);
    const ground = groundAt(n, frame);
    const g = tmpG.copy(n).multiplyScalar(R + ground);
    tmpF.set(0, 1, 0).addScaledVector(n, -n.y);
    if (tmpF.lengthSq() < 1e-9) tmpF.set(0, 0, -1);
    tmpF.normalize().applyAxisAngle(n, THREE.MathUtils.degToRad(-yaw.current));
    const p = THREE.MathUtils.degToRad(pitchFor(planetCam.alt));
    c.position.copy(g).addScaledVector(n, planetCam.alt * Math.sin(p)).addScaledVector(tmpF, -planetCam.alt * Math.cos(p));
    c.up.copy(n).multiplyScalar(Math.cos(p)).addScaledVector(tmpF, Math.sin(p)).normalize();
    c.lookAt(g);
    const near = Math.max(0.3, planetCam.alt * 0.02);
    if (Math.abs(c.near - near) > near * 0.2) {
      c.near = near;
      c.far = R * 30;
      c.updateProjectionMatrix();
    }
  });

  return <PerspectiveCamera ref={cam} makeDefault fov={50} near={1} far={R * 30} />;
}
