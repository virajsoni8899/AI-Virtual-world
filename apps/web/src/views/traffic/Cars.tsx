/** Draws the moving traffic: two instanced meshes (cars + ink outline) for every car. */
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { positionAt, useWorld, type RoadMap } from "../../store/world";
import { pieceGeometry } from "../anime/kit/pieces";
import { outlineMaterial, toonMaterial } from "../anime/toon";
import { Traffic, type Walker } from "./traffic";

const CAR_COUNT = 45;
const COLOURS = ["#e74c3c", "#f1c40f", "#3498db", "#ffffff", "#2ecc71", "#e67e22", "#9b59b6", "#5d6d7e"];
const STEP_S = 1 / 30;
const tmp = new THREE.Object3D();
const col = new THREE.Color();

export function Cars({ roads, outlines, shadows }: { roads: RoadMap; outlines: boolean; shadows: boolean }) {
  const traffic = useMemo(() => new Traffic(roads, CAR_COUNT, 11), [roads]);
  const main = useRef<THREE.InstancedMesh>(null);
  const ink = useRef<THREE.InstancedMesh>(null);
  const owed = useRef(0);
  const n = traffic.cars.length;

  useLayoutEffect(() => {
    traffic.cars.forEach((c, i) => main.current?.setColorAt(i, col.set(COLOURS[c.id % COLOURS.length])));
    if (main.current?.instanceColor) main.current.instanceColor.needsUpdate = true;
  }, [traffic]);

  useFrame((_, dt) => {
    owed.current = Math.min(owed.current + dt, 0.2); // a hidden tab does not fast-forward
    if (owed.current >= STEP_S) {
      const now = performance.now();
      const walkers: Walker[] = Object.values(useWorld.getState().agents).map((a) => ({
        ...positionAt(a, now),
        walking: a.activity === "walking",
      }));
      while (owed.current >= STEP_S) {
        traffic.step(STEP_S, walkers);
        owed.current -= STEP_S;
      }
    }
    traffic.cars.forEach((c, i) => {
      // glide on by the time not simulated yet, so motion is smooth at any frame rate
      const ahead = c.v * owed.current;
      tmp.position.set(c.x + Math.cos(c.rot) * ahead, 0.02, c.z - Math.sin(c.rot) * ahead);
      tmp.rotation.set(0, c.rot, 0);
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      main.current?.setMatrixAt(i, tmp.matrix);
      if (ink.current) {
        tmp.scale.setScalar(1.06);
        tmp.updateMatrix();
        ink.current.setMatrixAt(i, tmp.matrix);
      }
    });
    if (main.current) main.current.instanceMatrix.needsUpdate = true;
    if (ink.current) ink.current.instanceMatrix.needsUpdate = true;
  });

  if (!n) return null;
  const geo = pieceGeometry("car");
  return (
    <>
      <instancedMesh ref={main} args={[geo, toonMaterial("#ffffff", { vertexColors: true }), n]} castShadow={shadows} frustumCulled={false} />
      {outlines && <instancedMesh ref={ink} args={[geo, outlineMaterial(), n]} frustumCulled={false} />}
    </>
  );
}
