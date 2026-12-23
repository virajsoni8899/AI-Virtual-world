/** The 2.5D camera: orthographic, fixed pitch, four diagonal views; pan, zoom, rotate, follow. */
import { OrthographicCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { positionAt, useWorld } from "../../store/world";
import { DEFAULT_VIEW_M, clampViewWidth, frustumFor, isoOffset } from "./camera";

export interface CameraState {
  target: THREE.Vector3;
  viewWidth: number;
}

/** Shared mutable camera state so overlays and controls can read it without re-rendering. */
export const cameraState: CameraState = { target: new THREE.Vector3(0, 0, 0), viewWidth: DEFAULT_VIEW_M };

export function IsoCamera() {
  const cam = useRef<THREE.OrthographicCamera>(null);
  const { size, gl } = useThree();
  // the view angle animates as a scalar along the shortest arc, so the camera never swoops
  // through a top-down view when rotating twice quickly
  const yaw = useRef(useWorld.getState().yawIndex * 90);

  // Pointer drag pans, wheel zooms, Q/E rotate.
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let moved = 0;
    let last = { x: 0, y: 0 };
    const down = (e: PointerEvent) => {
      dragging = true;
      moved = 0;
      last = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!dragging || !cam.current) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      last = { x: e.clientX, y: e.clientY };
      if (moved < 4) return;
      if (useWorld.getState().selected) useWorld.getState().setSelected(null); // manual pan stops following
      const mPerPx = cameraState.viewWidth / el.clientWidth;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.current.matrixWorld, 0).setY(0).normalize();
      const [ox, , oz] = isoOffset(0);
      const a = (yaw.current * Math.PI) / 180;
      const fwd = new THREE.Vector3(-(ox * Math.cos(a) + oz * Math.sin(a)), 0, -(-ox * Math.sin(a) + oz * Math.cos(a))).normalize();
      // screen-down is world "towards the camera"; ortho ground scale needs 1/sin(pitch) on y
      const pitchK = 1 / Math.sin((35 * Math.PI) / 180);
      cameraState.target.addScaledVector(right, -dx * mPerPx).addScaledVector(fwd, dy * mPerPx * pitchK);
      cameraState.target.x = THREE.MathUtils.clamp(cameraState.target.x, -70, 70);
      cameraState.target.z = THREE.MathUtils.clamp(cameraState.target.z, -70, 70);
    };
    const up = () => {
      dragging = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraState.viewWidth = clampViewWidth(cameraState.viewWidth * (e.deltaY > 0 ? 1.12 : 1 / 1.12));
    };
    const key = (e: KeyboardEvent) => {
      const el2 = e.target as HTMLElement | null;
      if (e.repeat || (el2 && (el2.tagName === "INPUT" || el2.tagName === "SELECT" || el2.tagName === "TEXTAREA" || el2.isContentEditable))) return;
      if (e.key === "q" || e.key === "Q") useWorld.getState().rotate(-1);
      if (e.key === "e" || e.key === "E") useWorld.getState().rotate(1);
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
    };
  }, [gl]);

  useFrame((_, dt) => {
    const c = cam.current;
    if (!c) return;
    const { yawIndex, selected, agents } = useWorld.getState();
    const a = selected ? agents[selected] : undefined;
    if (a) {
      const p = positionAt(a, performance.now());
      if (Number.isFinite(p.x) && Number.isFinite(p.z)) {
        const k = Math.min(1, dt * 4);
        cameraState.target.x += (p.x - cameraState.target.x) * k;
        cameraState.target.z += (p.z - cameraState.target.z) * k;
      }
    }
    const goal = yawIndex * 90;
    const diff = ((((goal - yaw.current) % 360) + 540) % 360) - 180; // shortest arc
    yaw.current += diff * Math.min(1, dt * 8);
    const [ox, oy, oz] = isoOffset(0);
    const r = (yaw.current * Math.PI) / 180;
    c.position.set(
      cameraState.target.x + ox * Math.cos(r) + oz * Math.sin(r),
      cameraState.target.y + oy,
      cameraState.target.z - ox * Math.sin(r) + oz * Math.cos(r),
    );
    c.lookAt(cameraState.target);
    const f = frustumFor(cameraState.viewWidth, size.width / Math.max(1, size.height));
    if (c.left !== f.left || c.right !== f.right || c.top !== f.top || c.bottom !== f.bottom) {
      Object.assign(c, f);
      c.updateProjectionMatrix();
    }
  });

  return <OrthographicCamera ref={cam} makeDefault near={1} far={600} position={[100, 100, 100]} />;
}
