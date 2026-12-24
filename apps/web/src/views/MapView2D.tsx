import { useEffect, useMemo, useState } from "react";
import { positionAt, useWorld } from "../store/world";
import { agentColor } from "./colors";
import { canalX, shoreZ } from "./world/globe";

/** The canal down to the bay, and the open water south of it. */
const WATER = (() => {
  const side = (s: number) =>
    Array.from({ length: 60 }, (_, i) => -170 + i * 3.4).map((z) => `${canalX(z) + s * 6.5} ${z}`);
  const shore = Array.from({ length: 120 }, (_, i) => 180 - i * 3).map((x) => `${x} ${shoreZ(x)}`);
  return `M${[...side(-1), ...side(1).reverse()].join("L")}Z M${shore.join("L")}L-180 180L180 180Z`;
})();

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
  if (!map) return null;
  const half = map.size_m / 2 + 4;

  return (
    <svg className="map2d" viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}>
      <path d={WATER} className="map2d-water" />
      {map.land?.blocks.map(([x, z]) => (
        <rect key={`${x},${z}`} x={x - 10.8} y={z - 10.8} width={21.6} height={21.6} rx={1} className="map2d-block" />
      ))}
      {map.buildings.map((b) => (
        <rect
          key={b.id}
          x={b.x - b.w / 2}
          y={b.z - b.d / 2}
          width={b.w}
          height={b.d}
          rx={1}
          className="map2d-building"
        />
      ))}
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
