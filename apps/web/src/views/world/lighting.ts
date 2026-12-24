/** The one place that turns the hour into light: sun or moon, sky, haze, lamps and exposure. */
import * as THREE from "three";
import { U } from "./look";
import { V, clamp, mix, ss } from "./maths";
import { type Mood, lightAt, moodAt, moonAt, newMood, skyward, sunAt } from "./time";

const SPACE = moodAt(12);
const RAD = Math.PI / 180;

export class Lighting {
  readonly sun = new THREE.DirectionalLight("#fff", 1);
  readonly hemi = new THREE.HemisphereLight("#fff", "#fff", 1);
  readonly mood: Mood = newMood();
  private readonly at = V(9, 9, 9);
  private readonly from = V();
  private reach = 0;
  private stale = true;

  constructor(scene: THREE.Object3D) {
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.35;
    this.sun.shadow.radius = 3;
    scene.add(this.sun, this.sun.target, this.hemi);
  }

  /** Draw the shadows again: something was built. */
  refresh(): void {
    this.stale = true;
  }

  setShadows(size: number): void {
    const { shadow } = this.sun;
    this.sun.castShadow = size > 0;
    if (size) shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null;
    this.stale = true;
  }

  /** Light for an hour as seen from `focus`, a point on the ground `alt` metres from the camera.
   * Returns true when the shadows have to be drawn again. */
  update(hour: number, focus: THREE.Vector3, up: THREE.Vector3, alt: number, moving: boolean): boolean {
    const m = moodAt(hour, this.mood);
    skyward(sunAt(hour), up, U.uSun.value);
    skyward(moonAt(hour), up, U.uMoon.value);
    const space = ss(420, 1100, alt);
    U.uSpace.value = space;
    U.uAlt.value = alt;
    U.uAir.value = 1 - ss(200, 1300, alt);

    // out in space the sun is the only light: it takes over from the moon on the way up
    const lit = U.uLit.value;
    const light = U.uLight.value;
    const sunUp = lightAt(hour)[1] === sunAt(hour)[1];
    skyward(lightAt(hour), up, lit);
    light.copy(m.light);
    if (sunUp) light.lerp(SPACE.light, space);
    else if (space < 0.5) light.multiplyScalar(1 - space * 2);
    else {
      lit.copy(U.uSun.value);
      light.copy(SPACE.light).multiplyScalar(space * 2 - 1);
    }
    U.uSky.value.copy(m.sky).lerp(SPACE.sky, space);
    U.uGround.value.copy(m.ground).lerp(SPACE.ground, space);
    U.uZenith.value.copy(m.zenith).lerp(SPACE.zenith, space);
    U.uHorizon.value.copy(m.horizon).lerp(SPACE.horizon, space);
    U.uGlow.value.copy(m.glow);
    U.uCloud.value.copy(m.cloud);
    U.uShade.value.copy(m.cloudShade);
    U.uFog.value = m.fog;
    U.uMist.value = m.mist;
    U.uLamps.value = m.lamps;
    U.uWindows.value = m.windows;
    U.uStars.value = m.stars;
    U.uFire.value = m.fireflies;
    U.uRays.value = m.rays * (1 - space);

    this.sun.color.copy(light);
    this.hemi.color.copy(U.uSky.value);
    this.hemi.groundColor.copy(U.uGround.value);
    this.hemi.position.copy(up);
    this.sun.position.copy(focus).addScaledVector(lit, 420);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.exposure = mix(m.exposure, 1, space);

    const due =
      this.stale ||
      moving ||
      this.at.distanceTo(focus) > Math.max(2, alt * 0.03) ||
      Math.abs(this.reach - alt) > alt * 0.1 ||
      this.from.angleTo(lit) > 0.25 * RAD;
    if (!due) return false;
    this.stale = false;
    this.at.copy(focus);
    this.reach = alt;
    this.from.copy(lit);
    const s = clamp(alt * 1.25, 34, 260);
    const c = this.sun.shadow.camera;
    Object.assign(c, { left: -s, right: s, top: s, bottom: -s, near: 60, far: 800 });
    c.updateProjectionMatrix();
    this.sun.shadow.intensity = 1 - ss(350, 650, alt);
    return alt < 700;
  }
  exposure = 1;
}
