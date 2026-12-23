import { useWorld, type CityMap, type Needs, type WireEvent, type WireSnapshot } from "../store/world";

const NGROK_HEADERS = { "ngrok-skip-browser-warning": "1" };

export async function loadMap(): Promise<CityMap> {
  const r = await fetch("/v1/world/map", { headers: NGROK_HEADERS });
  if (!r.ok) throw new Error(`map request failed: ${r.status}`);
  return (await r.json()) as CityMap;
}

function spectateUrl(): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/v1/spectate`;
}

const MAP_CHANGES = new Set(["build_started", "built"]);

function refreshMap(): void {
  loadMap()
    .then((m) => useWorld.getState().setMap(m))
    .catch((e: unknown) => console.warn("could not refresh the map", e));
}

/** Connect to the spectator stream; reconnects with backoff (1 s -> 10 s). Returns a stop function. */
export function connectSpectator(url: string = spectateUrl()): () => void {
  let ws: WebSocket | null = null;
  let delay = 1000;
  let stopped = false;
  let connectedBefore = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    ws = new WebSocket(url);
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data)) as { type: string };
      const store = useWorld.getState();
      if (msg.type === "snapshot") {
        store.applySnapshot(msg as WireSnapshot);
        store.setConnected(true);
        if (connectedBefore) refreshMap(); // the city may have grown while we were away
        connectedBefore = true;
        delay = 1000;
      } else if (msg.type === "event") {
        const e = msg as WireEvent;
        store.applyEvent(e);
        if (MAP_CHANGES.has(e.event)) refreshMap();
      } else if (msg.type === "needs") {
        const m = msg as unknown as { agents: Record<string, Needs>; money?: Record<string, number>; jobs?: Record<string, number>; sites?: Record<string, number> };
        store.applyNeeds(m.agents, m.money, m.jobs, m.sites);
      }
    };
    ws.onclose = () => {
      useWorld.getState().setConnected(false);
      if (!stopped) {
        timer = setTimeout(open, delay);
        delay = Math.min(delay * 2, 10_000);
      }
    };
  };

  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    ws?.close();
  };
}
