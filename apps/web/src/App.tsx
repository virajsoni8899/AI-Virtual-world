import { useEffect, useState } from "react";
import { resetToken } from "./net/account";
import { connectSpectator, loadMap } from "./net/spectate";
import { placeName, useWorld, type Needs } from "./store/world";
import { JoinDialog } from "./views/JoinDialog";
import { MapView2D } from "./views/MapView2D";
import { appearanceFor } from "./views/world/appearance";
import { World } from "./views/world/World";

const STATUS: Record<string, string> = {
  idle: "Idle",
  walking: "Walking",
  sitting: "Sitting",
  eating: "Eating",
  sleeping: "Sleeping",
  playing: "Playing",
  reading: "Reading",
  relaxing: "Relaxing",
  working: "Working",
};
const ROLE_NAME: Record<string, string> = { police: "Police officer" };
const NEED_NAMES = [
  ["food", "Food"],
  ["energy", "Energy"],
  ["fun", "Fun"],
  ["social", "Company"],
] as const;

function NeedBars({ needs }: { needs: Needs }) {
  return (
    <div className="needs">
      {NEED_NAMES.map(([key, label]) => {
        const value = needs[key] ?? 0;
        return (
          <div key={key} className="need">
            <span>{label}</span>
            <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
              <div className={value < 30 ? "fill low" : "fill"} style={{ width: `${value}%` }} />
            </div>
            <span className="value">{value}</span>
          </div>
        );
      })}
    </div>
  );
}

function AgentCard() {
  const selected = useWorld((s) => s.selected);
  const agent = useWorld((s) => (s.selected ? s.agents[s.selected] : undefined));
  const map = useWorld((s) => s.map);
  const setSelected = useWorld((s) => s.setSelected);
  if (!selected || !agent) return null;
  const atHome = !!agent.home && agent.place === agent.home;
  const owned = map?.places.filter((p) => p.owner === agent.name).map((p) => p.name) ?? [];
  const place = atHome ? "At home" : agent.place ? placeName(map, agent.place) : undefined;
  const look = appearanceFor(agent.id, agent.role);
  return (
    <aside className="card">
      <div className="card-head">
        <div className="avatar" style={{ background: look.shirt }}>
          {agent.name.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <div className="card-name">{agent.name}</div>
          <div className="card-id">{agent.role ? (ROLE_NAME[agent.role] ?? agent.role) : agent.id}</div>
        </div>
        <button className="close" onClick={() => setSelected(null)} aria-label="Close">
          ×
        </button>
      </div>
      <dl>
        <dt>Status</dt>
        <dd>
          <span className={agent.activity === "walking" ? "dot walking" : "dot"} />
          {STATUS[agent.activity]}
        </dd>
        <dt>Location</dt>
        <dd>{place ?? (agent.activity === "walking" ? "On the move" : "Out and about")}</dd>
        {agent.money !== undefined && (
          <>
            <dt>Money</dt>
            <dd>🪙 {agent.money}</dd>
          </>
        )}
        {owned.length > 0 && (
          <>
            <dt>Owns</dt>
            <dd>{owned.join(", ")}</dd>
          </>
        )}
        {agent.home && !atHome && (
          <>
            <dt>Home</dt>
            <dd>{placeName(map, agent.home)}</dd>
          </>
        )}
      </dl>
      {agent.needs && <NeedBars needs={agent.needs} />}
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

function JobBoard() {
  const map = useWorld((s) => s.map);
  const open = useWorld((s) => s.openJobs);
  if (!map?.jobs?.length) return null;
  const openings = map.jobs.reduce((n, j) => n + (open[j.id] ?? j.slots), 0);
  return (
    <details className="jobs">
      <summary>
        Job board <span className="muted">{openings} open</span>
      </summary>
      <ul>
        {map.jobs.map((j) => (
          <li key={j.id} className={open[j.id] === 0 ? "taken" : ""}>
            <span>
              {j.title}
              <small>{placeName(map, j.place)}</small>
            </span>
            <span className="pay">🪙 {j.pay}</span>
            <span className="openings">{open[j.id] === 0 ? "filled" : `${open[j.id] ?? j.slots} open`}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function App() {
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [error, setError] = useState<string | null>(null);
  const [reset, setReset] = useState(() => resetToken(location.hash)); // came with a link to choose a new password
  const [joining, setJoining] = useState(reset !== null);
  const connected = useWorld((s) => s.connected);
  const agentCount = useWorld((s) => Object.keys(s.agents).length);
  const feed = useWorld((s) => s.feed);
  const rotate = useWorld((s) => s.rotate);
  const quality = useWorld((s) => s.quality);
  const setQuality = useWorld((s) => s.setQuality);

  useEffect(() => {
    // the link must not stay behind in the address bar or the history
    if (reset) history.replaceState(null, "", location.pathname + location.search);
  }, [reset]);

  useEffect(() => {
    // the link may also be pasted into a tab that shows the world already
    const pasted = () => {
      const token = resetToken(location.hash);
      if (!token) return;
      setReset(token);
      setJoining(true);
    };
    addEventListener("hashchange", pasted);
    return () => removeEventListener("hashchange", pasted);
  }, []);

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
            <span className="controls-hint">Drag to move · Scroll to zoom · Right-drag to look around · Click an agent to follow</span>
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
            World
          </button>
          <button className={view === "2d" ? "on" : ""} onClick={() => setView("2d")}>
            Map
          </button>
        </div>
        <button className="join-open" onClick={() => setJoining(true)}>
          Bring your agent
        </button>
      </header>
      {joining && (
        <JoinDialog
          key={reset}
          reset={reset}
          onClose={() => {
            setJoining(false);
            setReset(null);
          }}
        />
      )}
      <main className="stage">
        {error ? <p className="error">{error}</p> : view === "3d" ? <World /> : <MapView2D />}
        <aside className="feed">
          <h2>Live feed</h2>
          <ul>
            {feed.map((f) => (
              <li key={f.key}>{f.text}</li>
            ))}
            {feed.length === 0 && <li className="muted">Waiting for agents…</li>}
          </ul>
        </aside>
        <JobBoard />
        {view === "3d" && <AgentCard />}
      </main>
    </div>
  );
}
