/** The anime 2.5D city view. */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { useWorld } from "../../store/world";
import { buildLayout } from "../scene/layout";
import { Character } from "../scene/Character";
import { Ground } from "./Ground";
import { IsoCamera } from "./IsoCamera";
import { KitCity } from "./kit/KitCity";
import { QualityController, TIERS, type Tier } from "./quality";
import { SkyBackdrop } from "./SkyBackdrop";

interface Stats {
  fps: number;
  calls: number;
  triangles: number;
  tier: Tier;
}

/** Measures frames, drives the quality controller, applies the tier's pixel ratio. */
function QualityDriver({ onTier, onStats }: { onTier: (t: Tier) => void; onStats: (s: Stats) => void }) {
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
    if (acc.current.ms > 1000) {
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

export function AnimeCity() {
  const map = useWorld((s) => s.map);
  const agents = useWorld((s) => s.agents);
  const selected = useWorld((s) => s.selected);
  const setSelected = useWorld((s) => s.setSelected);
  const layout = useMemo(() => (map ? buildLayout(map) : null), [map]);
  const [tier, setTier] = useState<Tier>("high");
  const [stats, setStats] = useState<Stats | null>(null);
  const [hud, setHud] = useState(false);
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
        <QualityDriver onTier={setTier} onStats={setStats} />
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
        <KitCity map={map} layout={layout} tier={settings} />
        {Object.values(agents).map((a) => (
          <Character key={a.id} agent={a} selected={a.id === selected} onSelect={setSelected} />
        ))}
      </Canvas>
      {hud && stats && (
        <div className="hud">
          {stats.fps} fps · {stats.calls} draw calls · {(stats.triangles / 1000).toFixed(0)}k tris · {stats.tier}
        </div>
      )}
    </div>
  );
}
