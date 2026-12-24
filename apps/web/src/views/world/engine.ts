/** Draws the world. It is built once and kept, so leaving and coming back is instant. */
import * as THREE from "three";
import { positionAt, useWorld, type AgentView, type CityMap, type Site } from "../../store/world";
import { appearanceFor } from "./appearance";
import { Halos, TRIM_LAYER, hides } from "./build";
import { type Box, SPACE, type Target, type ViewId, WorldCamera } from "./camera";
import { Crowd, FRONT, buildingOf } from "./crowd";
import { PLACES, R, SPOTS, dirAt, height } from "./globe";
import { groundHeight, townGround } from "./harbourMap";
import { visibleTags, labelLevel, nearestPlaces, spread } from "./labels";
import { buildLand, buildStreams } from "./land";
import { Lighting } from "./lighting";
import { U } from "./look";
import { Rng, V, clamp } from "./maths";
import { Motes } from "./motes";
import { buildBlossom } from "./places/blossom";
import { buildCanopy } from "./places/canopy";
import { buildDesert } from "./places/desert";
import { buildBay, buildSite, buildTown } from "./places/harbour";
import { type Mill, buildIsles } from "./places/isles";
import { buildSnow } from "./places/snow";
import { PLANT_REACH, buildPlants } from "./plants";
import { QualityController, TIERS, type Tier } from "./quality";
import { DISPLAY_SCALE } from "./rig";
import { type Sky, buildSky } from "./sky";
import { buildTravel } from "./travel";
import { plantTrees } from "./trees";
import { anchors, clock, useView } from "./view";

const Z = V(0, 0, 1);
const CLICK_PX = 5;
const PICK_PX = 30;
const TRIM_REACH = 300; // beyond this height, small trim is thinner than a pixel
const CLOCK_MS = 200; // how often the page hears about a running clock
const pause = () => new Promise<void>((done) => setTimeout(done));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function dispose(o: THREE.Object3D): void {
  o.removeFromParent();
  o.traverse((m) => {
    if (m instanceof THREE.Mesh || m instanceof THREE.Points) m.geometry.dispose();
  });
}

class Engine {
  readonly camera = new WorldCamera();
  private readonly gl: THREE.WebGLRenderer;
  private readonly eye = new THREE.PerspectiveCamera(42, 1, 1, 9000);
  private readonly scene = new THREE.Scene();
  private readonly crowd = new Crowd();
  private readonly quality = new QualityController();
  private tier: Tier | null = null;
  private readonly light = new Lighting(this.scene);
  private sky!: Sky;
  private plants: THREE.InstancedMesh[] = [];
  private place: ViewId = "world";
  private told = 0;
  private move!: (t: number) => void;
  private mills: Mill[] = [];
  private map: CityMap | null = null;
  private town: THREE.Object3D[] = [];
  private readonly sites = new Map<string, { group: THREE.Object3D; step: number }>();
  private boxes: Box[] = [];
  private ground: (x: number, z: number) => number = () => 0;
  private indoors: ReturnType<typeof buildingOf> = () => undefined;
  private box: HTMLElement | null = null;
  private watch: ResizeObserver | null = null;
  private started: Promise<void> | null = null;
  private time = 0;
  private before = 0;
  private yawIndex = useWorld.getState().yawIndex;
  private frames = 0;
  private since = 0;
  private statsOn = false;
  private drag: { x: number; y: number; moved: number; rotate: boolean } | null = null;
  private shown: AgentView[] = [];
  private readonly at = V();
  private readonly focus = V();

  constructor() {
    this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.gl.shadowMap.autoUpdate = false;
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.listen(this.gl.domElement);
  }

  attach(box: HTMLElement): void {
    this.box = box;
    box.prepend(this.gl.domElement);
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(box);
    this.fit();
    addEventListener("keydown", this.key);
    this.started ??= this.build();
    void this.started.then(() => {
      if (this.box !== box) return;
      this.before = this.since = performance.now();
      this.gl.setAnimationLoop(this.frame);
    });
  }

  detach(): void {
    this.gl.setAnimationLoop(null);
    this.watch?.disconnect();
    removeEventListener("keydown", this.key);
    this.gl.domElement.remove();
    this.box = null;
  }

  go(id: ViewId): void {
    useWorld.getState().setSelected(null);
    this.camera.go(id);
  }

  private async build(): Promise<void> {
    const { scene } = this;
    const halos = new Halos();
    const motes = new Motes(new Rng(77));
    while (!useWorld.getState().map) await new Promise((done) => setTimeout(done, 50));
    const map = useWorld.getState().map!;
    await buildLand(scene, pause);
    buildStreams(scene);
    buildBay(scene, halos);
    buildBlossom(scene, halos, motes);
    buildDesert(scene, halos, motes);
    buildSnow(scene, halos, motes);
    const boughs = buildCanopy(scene, halos, motes);
    this.mills = buildIsles(scene, halos, motes);
    await pause();
    plantTrees(scene, townGround(map));
    await pause();
    this.plants = buildPlants(scene, townGround(map), boughs);
    this.move = buildTravel(scene).move;
    this.sky = buildSky(scene);
    scene.add(halos.points(), motes.points(), this.crowd.group);
    this.setMap(map);
    const want = new URLSearchParams(location.search).get("to");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (want && (want === "world" || want in PLACES)) this.camera.jump(want as ViewId);
    else if (calm) this.camera.jump("harbour");
    else this.camera.go("harbour");
    useView.setState({ ready: true });
  }

  /** Redraw the town from a new map: something was built, or a street opened. */
  private setMap(map: CityMap): void {
    this.map = map;
    this.ground = groundHeight(map);
    this.indoors = buildingOf(map);
    this.boxes = map.buildings;
    this.town.forEach(dispose);
    for (const s of this.sites.values()) dispose(s.group);
    this.sites.clear();
    const halos = new Halos();
    this.town = [buildTown(map, halos), halos.points()];
    this.scene.add(...this.town);
    this.light.refresh();
  }

  private updateSites(list: readonly Site[], progress: Record<string, number>): void {
    for (const site of list) {
      const done = progress[site.id] ?? site.done_s / site.work_s;
      const step = Math.floor(done * 12);
      const old = this.sites.get(site.id);
      if (old?.step === step) continue;
      if (old) dispose(old.group);
      const group = buildSite(site, done, new Halos());
      this.scene.add(group);
      this.sites.set(site.id, { group, step });
      this.light.refresh();
    }
  }

  // --- input ------------------------------------------------------------------------------------------

  private listen(el: HTMLCanvasElement): void {
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, rotate: e.button !== 0 || e.shiftKey };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d) return;
      const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
      d.x = e.clientX;
      d.y = e.clientY;
      d.moved += Math.abs(dx) + Math.abs(dy);
      if (d.moved > CLICK_PX) this.camera.drag(dx, dy, d.rotate, el.clientHeight);
    });
    el.addEventListener("pointerup", (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && d.moved <= CLICK_PX && !d.rotate) this.pick(e.offsetX, e.offsetY);
    });
    el.addEventListener("pointercancel", () => (this.drag = null));
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.camera.zoom(e.deltaY);
      },
      { passive: false },
    );
  }

  private readonly key = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, dialog")) return;
    if (e.key === "q") this.camera.turn(-45);
    if (e.key === "e") this.camera.turn(45);
    if (e.key === "f") {
      this.statsOn = !this.statsOn;
      useView.setState({ stats: this.statsOn ? "…" : null });
    }
  };

  /** Select the agent nearest to a click, or let go of the one being followed. */
  private pick(px: number, py: number): void {
    let best: string | null = null;
    let reach = PICK_PX;
    if (this.camera.pose.alt < 420)
      for (const a of this.shown) {
        const p = this.toScreen(this.above(a, 1.1));
        const d = p ? Math.hypot(p.x - px, p.y - py) : Infinity;
        if (d < reach) [best, reach] = [a.id, d];
      }
    useWorld.getState().setSelected(best);
  }

  private fit(): void {
    if (!this.box) return;
    const { clientWidth: w, clientHeight: h } = this.box;
    if (!w || !h) return;
    this.gl.setSize(w, h);
    this.eye.aspect = w / h;
    this.camera.setAspect(w / h);
  }

  // --- each frame -------------------------------------------------------------------------------------

  private setTier(tier: Tier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    const t = TIERS[tier];
    this.gl.setPixelRatio(Math.min(devicePixelRatio, t.dpr));
    this.gl.shadowMap.enabled = t.shadows;
    this.light.setShadows(t.shadows ? t.shadowMap : 0);
    this.fit();
  }

  private target(now: number): Target | null {
    const { agents, selected } = useWorld.getState();
    const a = selected ? agents[selected] : undefined;
    if (!a) return null;
    const home = this.indoors(a);
    if (home) {
      const yaw = { s: 0, n: 180, e: 270, w: 90 }[home.front ?? "s"] ?? 0;
      const spot = this.crowd.spot(a.id);
      return spot ? { ...spot, yaw, inside: null } : { x: home.x, z: home.z, yaw, inside: home.id };
    }
    return { ...positionAt(a, now), yaw: 180 - (this.crowd.heading(a.id) * 180) / Math.PI, inside: null };
  }

  private readonly frame = (now: number) => {
    const ms = now - this.before;
    const dt = Math.min(0.05, ms / 1000);
    this.before = now;
    this.time += dt;
    const state = useWorld.getState();
    if (state.map && state.map !== this.map) this.setMap(state.map);
    if (state.map?.sites?.length) this.updateSites(state.map.sites, state.sites);
    if (state.quality === "auto") {
      this.quality.sample(ms, !document.hidden);
      this.setTier(this.quality.tick());
    } else this.setTier(state.quality);
    if (state.yawIndex !== this.yawIndex) {
      this.camera.turn((state.yawIndex - this.yawIndex + 4) % 4 === 1 ? 45 : -45);
      this.yawIndex = state.yawIndex;
    }

    this.shown = Object.values(state.agents);
    const { camera } = this;
    const close = camera.pose.alt < 420 && camera.overHarbour() !== null;
    const at = performance.now();
    this.crowd.update(this.shown, this.indoors, this.ground, at, dt, close, camera.pose.alt < 45);
    camera.update(dt, this.target(at), this.boxes, !this.drag);
    this.tell(at, dt);
    this.look();
    this.move(this.time);
    this.mills.forEach(([o, q], i) =>
      o.quaternion.copy(q).multiply(turn.setFromAxisAngle(Z, this.time * (0.5 + i * 0.07))),
    );
    this.labels(at);
    this.gl.render(this.scene, this.eye);
    if (++this.frames && now - this.since > 1000) {
      const { calls, triangles } = this.gl.info.render;
      const fps = Math.round((this.frames * 1000) / (now - this.since));
      if (this.statsOn)
        useView.setState({
          stats: `${fps} fps · ${calls} draws · ${Math.round(triangles / 1000)}k triangles · ${this.tier}`,
        });
      this.frames = 0;
      this.since = now;
    }
  };

  /** Move the clock on, and tell the page what it says. */
  private tell(now: number, dt: number): void {
    const { here } = this.camera;
    if (here !== this.place) {
      this.place = here;
      this.ownTime(false);
    }
    clock.update(dt);
    if (now - this.told < CLOCK_MS) return;
    this.told = now;
    const next = { minute: Math.floor(clock.shown * 60 + 1e-6), playing: clock.playing, chosen: clock.chosen };
    const view = useView.getState();
    if (view.minute !== next.minute || view.playing !== next.playing || view.chosen !== next.chosen)
      useView.setState(next);
  }

  /** Show the hour that suits the place, unless the visitor has chosen one (`force` lets go of it). */
  ownTime(force = true): void {
    if (clock.chosen && !force) return;
    clock.play(false);
    clock.set((this.place === "world" ? SPACE : PLACES[this.place]).view.hour, false);
  }

  /** Put the real camera, the light and the air where the pose says. */
  private look(): void {
    const { eye, focus, at, camera, sky } = this;
    const { dir: up, alt } = camera.pose;
    const p = (camera.pose.pitch * Math.PI) / 180;
    focus.copy(up).multiplyScalar(R + Math.max(0, height(up)) + camera.pose.lift);
    eye.position
      .copy(focus)
      .addScaledVector(up, alt * Math.sin(p))
      .addScaledVector(camera.forward, -alt * Math.cos(p));
    const floor = R + Math.max(0, height(at.copy(eye.position).normalize())) + 2;
    if (eye.position.length() < floor) eye.position.setLength(floor);
    eye.up.copy(up).multiplyScalar(Math.cos(p)).addScaledVector(camera.forward, Math.sin(p));
    eye.lookAt(focus);
    eye.near = Math.max(0.4, alt * 0.02);
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();

    U.uT.value = this.time;
    U.uPx.value = this.gl.domElement.height / (2 * Math.tan((eye.fov * Math.PI) / 360));
    if (this.light.update(clock.hour, focus, up, alt, camera.flying)) this.gl.shadowMap.needsUpdate = true;
    this.gl.toneMappingExposure = this.light.exposure;

    at.copy(eye.position).normalize();
    const edge = Math.acos(Math.min(1, R / eye.position.length())) + 0.28;
    for (const [o, d, reach] of hides) o.visible = Math.acos(clamp(at.dot(d), -1, 1)) < edge + reach;
    const town = Math.acos(clamp(at.dot(PLACES.harbour.up), -1, 1)) < edge + 0.25;
    for (const o of this.town) o.visible = town;
    for (const s of this.sites.values()) s.group.visible = town;
    sky.puffs.visible = alt < 900;
    sky.shell.visible = alt > 330;
    sky.rays.visible = alt < 420 && U.uRays.value > 0.02;
    const tier = TIERS[this.tier ?? "high"];
    if (tier.trim && alt < TRIM_REACH) this.eye.layers.enable(TRIM_LAYER);
    else this.eye.layers.disable(TRIM_LAYER);
    const near = alt < PLANT_REACH + 95 && tier.plants;
    for (const o of this.plants)
      o.visible = near && o.boundingSphere!.distanceToPoint(eye.position) < (o.userData.reach as number);
  }

  // --- labels ----------------------------------------------------------------------------------------

  /** A point `h` person-heights above an agent, or by the door of the house they sleep in. */
  private above(a: AgentView, h: number): THREE.Vector3 {
    const spot = this.crowd.spot(a.id);
    const home = this.indoors(a);
    if (home && !spot) {
      const out = home.d / 2 + 1;
      const [sx, sz] = FRONT[(home.front ?? "s") as keyof typeof FRONT];
      return this.point(home.x + sx * out, home.z + sz * out, 4.6);
    }
    const { x, z } = spot ?? positionAt(a, performance.now());
    return this.point(x, z, this.ground(x, z) - 5 + h * appearanceFor(a.id).height * DISPLAY_SCALE);
  }

  private point(x: number, z: number, h: number): THREE.Vector3 {
    return dirAt(PLACES.harbour, x, z).multiplyScalar(R + 5 + h);
  }

  private toScreen(p: THREE.Vector3): { x: number; y: number } | null {
    const up = p.clone().normalize();
    if (this.at.copy(this.eye.position).sub(p).dot(up) < 0) return null;
    p.project(this.eye);
    if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) return null;
    return {
      x: ((p.x + 1) / 2) * this.gl.domElement.clientWidth,
      y: ((1 - p.y) / 2) * this.gl.domElement.clientHeight,
    };
  }

  private labels(now: number): void {
    const { map, camera } = this;
    if (!map) return;
    const { agents, selected } = useWorld.getState();
    const { alt } = camera.pose;
    const over = camera.overHarbour();
    const level = over ? labelLevel(alt) : alt > 420 ? "planet" : "none";
    const close = level !== "planet" && level !== "none" && over;
    const tags = close ? visibleTags(this.shown, { selected, nowMs: now, center: over }) : [];
    const places = close && level === "places" ? nearestPlaces(map, over) : [];
    const view = useView.getState();
    if (view.here !== camera.here || view.level !== level || !same(view.agents, tags) || !same(view.places, places))
      useView.setState({ here: camera.here, level, agents: tags, places });

    const nodes = this.nodesOf(map);
    const people: { el: HTMLElement; x: number; y: number; w: number; h: number }[] = [];
    for (const [key, el] of anchors) {
      const kind = key.slice(0, key.indexOf(":"));
      const id = key.slice(kind.length + 1);
      let p: THREE.Vector3 | null = null;
      if (kind === "agent" && agents[id]) {
        const a = agents[id];
        const s = this.toScreen(this.above(a, a.activity === "sitting" ? 1.5 : 1.95));
        const tag = el.firstElementChild as HTMLElement | null;
        if (s && tag) people.push({ el, ...s, w: tag.offsetWidth, h: tag.offsetHeight });
        else el.style.display = "none";
        continue;
      } else if (kind === "place") p = nodes.get(id)?.clone() ?? null;
      else if (kind === "zone") {
        const z = map.zones?.find((q) => q.name === id);
        p = z ? this.point(z.x, z.z, 40) : null;
      } else if (kind === "spot")
        p = SPOTS.find((s) => s.id === id)!
          .up.clone()
          .multiplyScalar(R + 60);
      const s = p && this.toScreen(p);
      el.style.display = s ? "" : "none";
      if (s) el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
    }
    spread(people).forEach((y, i) => {
      people[i].el.style.display = "";
      people[i].el.style.transform = `translate(${people[i].x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }

  private signs: { map: CityMap; at: Map<string, THREE.Vector3> } | null = null;
  /** Where each place's sign hangs: over the front of its building, or over its middle. */
  private nodesOf(map: CityMap): Map<string, THREE.Vector3> {
    if (this.signs?.map !== map) {
      const nodes = new Map(map.nodes.map((n) => [n.id, n]));
      const homes = new Map(map.buildings.map((b) => [b.place, b]));
      const at = new Map<string, THREE.Vector3>();
      for (const p of map.places) {
        const n = nodes.get(p.anchor);
        if (n) at.set(p.id, this.point(n.x, n.z, Math.min(30, homes.get(p.id)?.h ?? 3) + 3));
      }
      this.signs = { map, at };
    }
    return this.signs.at;
  }
}
const turn = new THREE.Quaternion();

let engine: Engine | null = null;
/** The one world of this page, or null if this browser cannot draw 3D. */
export function theWorld(): Engine | null {
  if (engine) return engine;
  try {
    engine = new Engine();
  } catch (e) {
    console.error(e);
    useView.setState({ problem: "This browser cannot draw the 3D world. The Map view still works." });
  }
  return engine;
}
