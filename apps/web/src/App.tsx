import { useEffect, useState } from "react";
import { connectSpectator, loadMap } from "./net/spectate";
import { useWorld } from "./store/world";
import { CityScene3D } from "./views/CityScene3D";
import { MapView2D } from "./views/MapView2D";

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
        <span className="brand">Agent World</span>
        <span className={connected ? "status live" : "status"}>{connected ? "live" : "connecting…"}</span>
        <span className="count">{agentCount} agents</span>
        <div className="toggle">
          <button className={view === "3d" ? "on" : ""} onClick={() => setView("3d")}>
            3D
          </button>
          <button className={view === "2d" ? "on" : ""} onClick={() => setView("2d")}>
            2D map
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
      </main>
    </div>
  );
}
