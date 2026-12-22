import { useEffect, useState } from "react";
import { connectSpectator, loadMap } from "./net/spectate";
import { useWorld } from "./store/world";
import { CityScene3D } from "./views/CityScene3D";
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

  useEffect(() => {
    loadMap()
      .then((m) => useWorld.getState().setMap(m))
      .catch((e: unknown) => setError(String(e)));
    return connectSpectator();
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">
          <span className="logo" /> Agent World
        </span>
        <span className={connected ? "status live" : "status"}>{connected ? "Live" : "Connecting…"}</span>
        <span className="count">{agentCount} {agentCount === 1 ? "agent" : "agents"} online</span>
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
        {error ? <p className="error">{error}</p> : view === "3d" ? <CityScene3D /> : <MapView2D />}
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
        {view === "3d" && <div className="controls-hint">Drag to orbit · Scroll to zoom · Click an agent to follow</div>}
      </main>
    </div>
  );
}
