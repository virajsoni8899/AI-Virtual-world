/** Dev-only load test: `/?stress=50` adds 50 fake agents that walk the streets, so the frame rate
 * and draw calls can be measured against the budget (press F for the readout). */
import { useWorld, type WireEvent } from "../store/world";

export function startStress(count: number): () => void {
  let seq = 1_000_000;
  const at = new Map<string, string>(); // the street corner each one is at or walking to
  const send = (event: string, data: Record<string, unknown>) =>
    useWorld.getState().applyEvent({ type: "event", seq: ++seq, at: "", event, data } as WireEvent);
  const timer = setInterval(() => {
    const { map, agents } = useWorld.getState();
    if (!map) return;
    const nodes = new Map(map.nodes.map((n) => [n.id, n]));
    for (let i = 0; i < count; i++) {
      const id = `agt_STRESS${String(i).padStart(4, "0")}`;
      if (!agents[id]) {
        const n = map.nodes[(i * 37) % map.nodes.length];
        at.set(id, n.id);
        send("agent_joined", { agent: id, name: `bot${i}`, x: n.x, z: n.z });
        continue;
      }
      if (agents[id].activity === "walking" || Math.random() > 0.6) continue;
      const here = at.get(id)!;
      const next = map.edges.filter((e) => e.includes(here)).map(([a, b]) => (a === here ? b : a));
      if (!next.length) continue;
      const to = next[Math.floor(Math.random() * next.length)];
      const [p, q] = [nodes.get(here)!, nodes.get(to)!];
      const eta_s = Math.hypot(q.x - p.x, q.z - p.z) / 1.4;
      at.set(id, to);
      send("move_started", {
        agent: id,
        to: "the next corner",
        path: [
          [p.x, p.z],
          [q.x, q.z],
        ],
        eta_s,
      });
      setTimeout(() => send("arrived", { agent: id, x: q.x, z: q.z, place: null }), eta_s * 1000);
    }
  }, 1500);
  return () => clearInterval(timer);
}
