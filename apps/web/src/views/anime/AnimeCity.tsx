/** The world view: a round planet, with the City Centre standing on a levelled patch of it.
 * One continuous camera goes from the whole globe to the district view to street level. */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useWorld } from "../../store/world";
import { Planet } from "../planet/Planet";
import { MAX_ALT, PlanetCamera, planetCam } from "../planet/PlanetCamera";
import { districtFrame, type DistrictFrame } from "../planet/sphere";
import { CITY_CENTRE, type District } from "../planet/terrain";
import { buildLayout } from "../scene/layout";
import { AnimeCrowd } from "./crowd/AnimeCrowd";
import { Ground } from "./Ground";
import { KitCity } from "./kit/KitCity";
import { fadeTarget, showPlaceLabels, visibleTags } from "./labels";
import { TagLayer, TagProjector } from "./Overlays";
import { QualityController, TIERS, type Tier } from "./quality";
import { toonMaterial } from "./toon";

interface Stats {
  fps: number;
  calls: number;
  triangles: number;
  tier: Tier;
}

/** Length of one world day in real seconds (4 h by default; `?day=120` speeds it up). */
const DAY_S = Number(new URLSearchParams(location.search).get("day") ?? 4 * 3600);
const SKY_DAY = new THREE.Color("#8ec9ff");
const SPACE = new THREE.Color("#0b1026");

/** Measures frames, drives the quality controller, applies the tier's pixel ratio. */
function QualityDriver({ onTier, onStats }: { onTier: (t: Tier) => void; onStats: ((s: Stats) => void) | null }) {
  const ctrl = useMemo(() => new QualityController("high"), []);
  const { gl, setDpr } = useThree();
  const quality = useWorld((s) => s.quality);
  const tierRef = useRef<Tier>("high");
  const acc = useRef({ frames: 0, ms: 0 });
  useEffect(() => ctrl.override(quality === "auto" ? null : quality), [ctrl, quality]);
  useFrame((_, dt) => {
    const ms = dt * 1000;
    ctrl.sample(ms, document.visibilityState === "visible");
    const t = ctrl.tick(performance.now());
    if (t !== tierRef.current) {
      tierRef.current = t;
      setDpr(Math.min(window.devicePixelRatio || 1, TIERS[t].dpr));
      onTier(t);
    }
    acc.current.frames += 1;
    acc.current.ms += ms;
    if (acc.current.ms > 1000 && onStats) {
      onStats({
        fps: Math.round((acc.current.frames * 1000) / acc.current.ms),
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        tier: t,
      });
      acc.current = { frames: 0, ms: 0 };
    }
  });
  return null;
}

/** The sun circles the planet once per world day; its light (and shadows) aim at the district. */
function Sun({ frame, shadows, shadowMap }: { frame: DistrictFrame; shadows: boolean; shadowMap: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.copy(frame.origin);
    return o;
  }, [frame]);
  const { scene } = useThree();
  const sunDir = useMemo(() => new THREE.Vector3(), []);
  // the sun's path passes over the district's latitude (high midday sun there); start mid-morning
  const lat = useMemo(() => Math.asin(frame.normal.y), [frame]);
  const offset = useMemo(() => Math.atan2(frame.normal.x, frame.normal.z) - 0.55, [frame]);
  useEffect(() => {
    scene.add(target);
    return () => void scene.remove(target);
  }, [scene, target]);
  useFrame(() => {
    const a = offset + ((Date.now() / 1000) % DAY_S) / DAY_S * Math.PI * 2;
    sunDir.set(Math.cos(lat) * Math.sin(a), Math.sin(lat) + 0.25, Math.cos(lat) * Math.cos(a)).normalize();
    if (light.current) {
      light.current.position.copy(frame.origin).addScaledVector(sunDir, 400);
      light.current.target = target;
      const day = THREE.MathUtils.clamp(sunDir.dot(frame.normal) * 3 + 0.3, 0.15, 1);
      light.current.intensity = 2.0 * day;
    }
    // sky: blue up close in daylight, deep space when far away
    const far = THREE.MathUtils.smoothstep(planetCam.alt, 250, 1400);
    const bg = scene.background instanceof THREE.Color ? scene.background : (scene.background = new THREE.Color());
    bg.copy(SKY_DAY).lerp(SPACE, far);
  });
  return (
    <directionalLight
      ref={light}
      castShadow={shadows}
      shadow-mapSize={[shadowMap || 512, shadowMap || 512]}
      shadow-camera-left={-80}
      shadow-camera-right={80}
      shadow-camera-top={80}
      shadow-camera-bottom={-80}
      shadow-camera-near={50}
      shadow-camera-far={800}
      shadow-bias={-0.0005}
    />
  );
}

/** Recomputes which overlays to show a few times a second (not every frame). */
function LabelDriver({
  frame,
  onChange,
}: {
  frame: DistrictFrame;
  onChange: (ids: string[], places: boolean, districts: boolean) => void;
}) {
  const last = useRef({ t: 0, key: "" });
  const inv = useMemo(() => frame.quaternion.clone().invert(), [frame]);
  useFrame(() => {
    const now = performance.now();
    if (now - last.current.t < 250) return;
    last.current.t = now;
    const { agents, selected } = useWorld.getState();
    const local = planetCam.dir.clone().multiplyScalar(frame.origin.length()).sub(frame.origin).applyQuaternion(inv);
    const viewWidth = planetCam.alt * 1.1;
    const ids = planetCam.alt > 600 ? [] : visibleTags(Object.values(agents), { selected, nowMs: now, viewWidthM: viewWidth, center: { x: local.x, z: local.z } });
    const places = planetCam.alt <= 600 && showPlaceLabels(viewWidth);
    const districts = planetCam.alt > 350;
    const key = ids.join(",") + places + districts;
    if (key !== last.current.key) {
      last.current.key = key;
      onChange(ids, places, districts);
    }
  });
  return null;
}

/** See-through stand-in for the building the selected agent is inside. */
function GhostBuilding({ id }: { id: string }) {
  const map = useWorld((s) => s.map);
  const b = map?.buildings.find((x) => x.id === id);
  if (!b) return null;
  return (
    <mesh position={[b.x, b.h / 2, b.z]} material={toonMaterial("#ffffff", { transparent: true, opacity: 0.25 })}>
      <boxGeometry args={[Math.min(b.w, 11.5), b.h, Math.min(b.d, 11.5)]} />
    </mesh>
  );
}

const CITY_FRAME = districtFrame(CITY_CENTRE.lat, CITY_CENTRE.lon);

export function AnimeCity() {
  const map = useWorld((s) => s.map);
  const layout = useMemo(() => (map ? buildLayout(map) : null), [map]);
  const [tier, setTier] = useState<Tier>("high");
  const [stats, setStats] = useState<Stats | null>(null);
  const [hud, setHud] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [placeTags, setPlaceTags] = useState(false);
  const [districtTags, setDistrictTags] = useState(true);
  const fade = useWorld((s) => (s.map ? fadeTarget(s.map, s.agents, s.selected) : null));
  const hidden = useMemo(() => new Set(fade ? [fade] : []), [fade]);
  const settings = TIERS[tier];
  const frame = CITY_FRAME;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "f" || e.key === "F") setHud((h) => !h);
    };
    window.addEventListener("keydown", key);
    // arrive from space: start on the far side of the globe, then fly down to the City Centre
    planetCam.dir.copy(frame.normal).applyAxisAngle(new THREE.Vector3(0, 1, 0), -1.1).normalize();
    planetCam.alt = MAX_ALT;
    planetCam.fly = { dir: frame.normal.clone(), alt: 150 };
    return () => window.removeEventListener("keydown", key);
  }, [frame]);

  const flyTo = (d: District) => {
    planetCam.fly = { dir: districtFrame(d.lat, d.lon).normal, alt: 150 };
  };

  if (!map || !layout) return null;
  return (
    <div className="anime-stage">
      <Canvas
        className="anime-canvas"
        dpr={[1, settings.dpr]}
        shadows={settings.shadows}
        gl={{ antialias: tier !== "low", powerPreference: "high-performance", logarithmicDepthBuffer: true }}
        onPointerMissed={() => useWorld.getState().setSelected(null)}
      >
        <PlanetCamera frame={frame} />
        <QualityDriver onTier={setTier} onStats={hud ? setStats : null} />
        <hemisphereLight args={["#ffffff", "#f3ecdc", 1.25]} />
        <Sun frame={frame} shadows={settings.shadows} shadowMap={settings.shadowMap} />
        <Planet outlines={settings.outlines} />
        <group position={frame.origin} quaternion={frame.quaternion}>
          <Ground map={map} layout={layout} />
          <KitCity map={map} layout={layout} tier={settings} hidden={hidden} />
          {fade && <GhostBuilding id={fade} />}
          <AnimeCrowd outlines={settings.outlines} />
        </group>
        <LabelDriver
          frame={frame}
          onChange={(ids, places, districts) => {
            setTagIds(ids);
            setPlaceTags(places);
            setDistrictTags(districts);
          }}
        />
        <TagProjector map={map} frame={frame} />
      </Canvas>
      <TagLayer ids={tagIds} showPlaces={placeTags} showDistricts={districtTags} map={map} onDistrict={flyTo} />
      {hud && stats && (
        <div className="hud">
          {stats.fps} fps · {stats.calls} draw calls · {(stats.triangles / 1000).toFixed(0)}k tris · {stats.tier}
        </div>
      )}
    </div>
  );
}
