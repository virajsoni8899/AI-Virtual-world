import { useEffect, useMemo, useState } from "react";
import { positionAt, useWorld } from "../store/world";
import { agentColor } from "./colors";

function useFrameClock(): number {
  const [t, setT] = useState(() => performance.now());
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setT(performance.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return t;
}

export function MapView2D() {
  const map = useWorld((s) => s.map);
  const agents = useWorld((s) => s.agents);
  const now = useFrameClock();
  const nodes = useMemo(() => new Map(map?.nodes.map((n) => [n.id, n]) ?? []), [map]);
  const roadNodes = useMemo(() => new Map(map?.roads?.nodes.map((n) => [n.id, n]) ?? []), [map]);
  if (!map) return null;
  const half = map.size_m / 2 + 4;

  return (
    <svg className="map2d" viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}>
      {map.buildings.map((b) => (
        <rect key={b.id} x={b.x - b.w / 2} y={b.z - b.d / 2} width={b.w} height={b.d} rx={1} className="map2d-building" />
      ))}
      {map.roads?.edges.map(([a, b]) => {
        const p = roadNodes.get(a)!;
        const q = roadNodes.get(b)!;
        return <line key={`${a}-${b}`} x1={p.x} y1={p.z} x2={q.x} y2={q.z} className="map2d-road" />;
      })}
      {map.edges.map(([a, b]) => {
        const na = nodes.get(a)!;
        const nb = nodes.get(b)!;
        return <line key={`${a}-${b}`} x1={na.x} y1={na.z} x2={nb.x} y2={nb.z} className="map2d-street" />;
      })}
      {map.places.map((p) => {
        const n = nodes.get(p.anchor)!;
        return (
          <text key={p.id} x={n.x} y={n.z - 3} className="map2d-place">
            {p.name}
          </text>
        );
      })}
      {Object.values(agents).map((a) => {
        const { x, z } = positionAt(a, now);
        return (
          <g key={a.id} transform={`translate(${x} ${z})`}>
            <circle r={2.6} fill={agentColor(a.id)} className="map2d-agent" />
            <text y={-4} className="map2d-name">
              {a.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
