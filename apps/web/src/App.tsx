import { useEffect, useState } from "react";
import { connectSpectator, loadMap } from "./net/spectate";
import { useWorld } from "./store/world";
import { AnimeCity } from "./views/anime/AnimeCity";
import { MapView2D } from "./views/MapView2D";
import { appearanceFor } from "./views/scene/appearance";

function AgentCard() {
  const selected = useWorld((s) => s.selected);
  const agent = useWorld((s) => (s.selected ? s.agents[s.selected] : undefined));
  const map = useWorld((s) => s.map);
  const setSelected = useWorld((s) => s.setSelected);
  if (!selected || !agent) return null;
  const place = map?.places.find((p) => p.id === agent.place)?.name;
  const look = appearanceFor(agent.id);
  return (
    <aside className="card">
      <div className="card-head">
        <div className="avatar" style={{ background: look.shirt }}>
          {agent.name.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <div className="card-name">{agent.name}</div>
          <div className="card-id">{agent.id}</div>
        </div>
        <button className="close" onClick={() => setSelected(null)} aria-label="Close">
          ×
        </button>
      </div>
      <dl>
        <dt>Status</dt>
        <dd>
          <span className={agent.activity === "walking" ? "dot walking" : "dot"} />
          {agent.activity === "walking" ? "Walking" : agent.activity === "sitting" ? "Sitting" : "Idle"}
        </dd>
        <dt>Location</dt>
        <dd>{place ?? (agent.activity === "walking" ? "On the move" : "Out and about")}</dd>
      </dl>
      {agent.lastSaid.length > 0 && (
        <div className="said">
          <h3>Recently said</h3>
          <ul>
            {agent.lastSaid.map((line, i) => (
              <li key={i}>“{line}”</li>
            ))}
          </ul>
        </div>
      )}
      <p className="hint">Camera is following this agent. Click empty space to stop.</p>
    </aside>
  );
}

export function App() {
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [error, setError] = useState<string | null>(null);
  const connected = useWorld((s) => s.connected);
  const agentCount = useWorld((s) => Object.keys(s.agents).length);
  const feed = useWorld((s) => s.feed);
  const rotate = useWorld((s) => s.rotate);
  const quality = useWorld((s) => s.quality);
  const setQuality = useWorld((s) => s.setQuality);

  useEffect(() => {
    loadMap()
      .then((m) => useWorld.getState().setMap(m))
      .catch((e: unknown) => setError(String(e)));
    const stop = connectSpectator();
    const stress = Number(new URLSearchParams(location.search).get("stress") ?? 0);
    let stopStress: (() => void) | undefined;
    if (stress > 0) {
      // wait for the first snapshot so the fake agents aren't wiped by it
      const t = setTimeout(() => {
        void import("./dev/stress").then((m) => (stopStress = m.startStress(Math.min(stress, 200))));
      }, 1500);
      return () => {
        clearTimeout(t);
        stopStress?.();
        stop();
      };
    }
    return stop;
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">
          <span className="logo" /> Agent World
        </span>
        <span className={connected ? "status live" : "status"}>{connected ? "Live" : "Connecting…"}</span>
        <span className="count">{agentCount} {agentCount === 1 ? "agent" : "agents"} online</span>
        {view === "3d" && (
          <div className="view-tools">
            <button onClick={() => rotate(-1)} title="Rotate left (Q)">⟲</button>
            <button onClick={() => rotate(1)} title="Rotate right (E)">⟳</button>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as typeof quality)}
              title="Graphics quality"
            >
              <option value="auto">Quality: Auto</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
        )}
        <div className="toggle">
          <button className={view === "3d" ? "on" : ""} onClick={() => setView("3d")}>
            City
          </button>
          <button className={view === "2d" ? "on" : ""} onClick={() => setView("2d")}>
            Map
          </button>
        </div>
      </header>
      <main className="stage">
        {error ? <p className="error">{error}</p> : view === "3d" ? <AnimeCity /> : <MapView2D />}
        <aside className="feed">
          <h2>Live feed</h2>
          <ul>
            {feed.map((f) => (
              <li key={f.key}>{f.text}</li>
            ))}
            {feed.length === 0 && <li className="muted">Waiting for agents…</li>}
          </ul>
        </aside>
        {view === "3d" && <AgentCard />}
        {view === "3d" && <div className="controls-hint">Drag to move · Scroll to zoom · Q/E rotate · Click an agent to follow · F stats</div>}
      </main>
    </div>
  );
}
