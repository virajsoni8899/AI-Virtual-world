/** The anime 2.5D city view. */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { useWorld } from "../../store/world";
import { buildLayout } from "../scene/layout";
import { AnimeCrowd } from "./crowd/AnimeCrowd";
import { Ground } from "./Ground";
import { IsoCamera, cameraState } from "./IsoCamera";
import { fadeTarget, showPlaceLabels, visibleTags } from "./labels";
import { toonMaterial } from "./toon";
import { KitCity } from "./kit/KitCity";
import { QualityController, TIERS, type Tier } from "./quality";
import { TagLayer, TagProjector } from "./Overlays";
import { SkyBackdrop } from "./SkyBackdrop";

interface Stats {
  fps: number;
  calls: number;
  triangles: number;
  tier: Tier;
}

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

/** Recomputes which overlays to show a few times a second (not every frame). */
function LabelDriver({ onChange }: { onChange: (ids: string[], places: boolean) => void }) {
  const last = useRef({ t: 0, key: "" });
  useFrame(() => {
    const now = performance.now();
    if (now - last.current.t < 250) return;
    last.current.t = now;
    const { agents, selected } = useWorld.getState();
    const ids = visibleTags(Object.values(agents), {
      selected,
      nowMs: now,
      viewWidthM: cameraState.viewWidth,
      center: { x: cameraState.target.x, z: cameraState.target.z },
    });
    const places = showPlaceLabels(cameraState.viewWidth);
    const key = ids.join(",") + places;
    if (key !== last.current.key) {
      last.current.key = key;
      onChange(ids, places);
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

export function AnimeCity() {
  const map = useWorld((s) => s.map);
  const setSelected = useWorld((s) => s.setSelected);
  const layout = useMemo(() => (map ? buildLayout(map) : null), [map]);
  const [tier, setTier] = useState<Tier>("high");
  const [stats, setStats] = useState<Stats | null>(null);
  const [hud, setHud] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [placeTags, setPlaceTags] = useState(true);
  // a string selector: the city re-renders only when the faded building changes
  const fade = useWorld((s) => (s.map ? fadeTarget(s.map, s.agents, s.selected) : null));
  const hidden = useMemo(() => new Set(fade ? [fade] : []), [fade]);
  const settings = TIERS[tier];

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "f" || e.key === "F") setHud((h) => !h);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!map || !layout) return null;
  return (
    <div className="anime-stage">
      <SkyBackdrop />
      <Canvas
        className="anime-canvas"
        dpr={[1, settings.dpr]}
        shadows={settings.shadows}
        gl={{ alpha: true, antialias: tier !== "low", powerPreference: "high-performance" }}
        onPointerMissed={() => setSelected(null)}
      >
        <IsoCamera />
        <QualityDriver onTier={setTier} onStats={hud ? setStats : null} />
        <hemisphereLight args={["#ffffff", "#b5d9a8", 1.1]} />
        <directionalLight
          position={[40, 70, 25]}
          intensity={1.6}
          castShadow={settings.shadows}
          shadow-mapSize={[settings.shadowMap || 512, settings.shadowMap || 512]}
          shadow-camera-left={-75}
          shadow-camera-right={75}
          shadow-camera-top={75}
          shadow-camera-bottom={-75}
          shadow-bias={-0.0005}
        />
        <Ground map={map} layout={layout} />
        <KitCity map={map} layout={layout} tier={settings} hidden={hidden} />
        {fade && <GhostBuilding id={fade} />}
        <LabelDriver
          onChange={(ids, places) => {
            setTagIds(ids);
            setPlaceTags(places);
          }}
        />
        <AnimeCrowd outlines={settings.outlines} />
        <TagProjector map={map} />
      </Canvas>
      <TagLayer ids={tagIds} showPlaces={placeTags} map={map} />
      {hud && stats && (
        <div className="hud">
          {stats.fps} fps · {stats.calls} draw calls · {(stats.triangles / 1000).toFixed(0)}k tris · {stats.tier}
        </div>
      )}
    </div>
  );
}
