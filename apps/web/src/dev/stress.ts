/** Dev-only load test: `/?stress=50` adds 50 fake agents that walk around the plaza, so the frame
 * rate and draw calls can be measured against the budget (press F for the readout). */
import { useWorld, type WireEvent } from "../store/world";

export function startStress(count: number): () => void {
  const store = useWorld.getState();
  let seq = 1_000_000;
  const ids = Array.from({ length: count }, (_, i) => `agt_STRESS${String(i).padStart(4, "0")}`);
  ids.forEach((id, i) => {
    const e: WireEvent = {
      type: "event", seq: ++seq, at: "", event: "agent_joined",
      data: { agent: id, name: `bot${i}`, x: (i % 10) * 3 - 15, z: Math.floor(i / 10) * 3 - 8 },
    };
    store.applyEvent(e);
  });
  const timer = setInterval(() => {
    const s = useWorld.getState();
    for (const id of ids) {
      const a = s.agents[id];
      if (!a || a.activity === "walking" || Math.random() > 0.3) continue;
      const tx = (Math.random() - 0.5) * 60;
      const tz = (Math.random() - 0.5) * 60;
      const dist = Math.hypot(tx - a.x, tz - a.z);
      s.applyEvent({
        type: "event", seq: ++seq, at: "", event: "move_started",
        data: { agent: id, path: [[a.x, a.z], [tx, tz]], eta_s: dist / 1.4 },
      });
      setTimeout(() => {
        useWorld.getState().applyEvent({
          type: "event", seq: ++seq, at: "", event: "arrived",
          data: { agent: id, x: tx, z: tz, place: null },
        });
      }, (dist / 1.4) * 1000);
    }
  }, 2000);
  return () => clearInterval(timer);
}
