/** Sphere maths for the planet: positions, upright frames for districts, surface distances.
 * Districts are flat, levelled patches laid on the tangent plane at their centre, so everything
 * inside a district keeps using ordinary flat local coordinates (x east, z south, y up). */
import * as THREE from "three";

export const PLANET_RADIUS_M = 1000;

const rad = (d: number) => (d * Math.PI) / 180;

/** Unit vector for latitude/longitude in degrees; +y is the north pole. */
export function latLonToUnit(latDeg: number, lonDeg: number): THREE.Vector3 {
  const lat = rad(latDeg);
  const lon = rad(lonDeg);
  return new THREE.Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
}

export interface DistrictFrame {
  origin: THREE.Vector3; // centre of the district on the surface
  quaternion: THREE.Quaternion; // rotates local +y onto the surface normal
  normal: THREE.Vector3;
}

/** Upright frame for a district centred at lat/lon: local y = up, local -z points north. */
export function districtFrame(latDeg: number, lonDeg: number, radius = PLANET_RADIUS_M): DistrictFrame {
  const normal = latLonToUnit(latDeg, lonDeg);
  const north = new THREE.Vector3(0, 1, 0).sub(normal.clone().multiplyScalar(normal.y)).normalize();
  if (north.lengthSq() < 1e-9) north.set(0, 0, -1); // at a pole any direction is "north"
  const east = new THREE.Vector3().crossVectors(north, normal).normalize();
  const basis = new THREE.Matrix4().makeBasis(east, normal, north.clone().negate());
  return {
    origin: normal.clone().multiplyScalar(radius),
    quaternion: new THREE.Quaternion().setFromRotationMatrix(basis),
    normal,
  };
}

export function localToWorld(f: DistrictFrame, x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z).applyQuaternion(f.quaternion).add(f.origin);
}

/** Distance along the surface between two directions from the centre. */
export function greatCircleM(a: THREE.Vector3, b: THREE.Vector3, radius = PLANET_RADIUS_M): number {
  const d = THREE.MathUtils.clamp(a.clone().normalize().dot(b.clone().normalize()), -1, 1);
  return Math.acos(d) * radius;
}
