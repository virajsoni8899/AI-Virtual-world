import { create } from "zustand";
import type { Tier } from "../views/world/quality";

export type Pt = [number, number];

export interface AgentView {
  id: string;
  name: string;
  x: number;
  z: number;
  place: string | null;
  activity: Activity;
  path: Pt[];
  startedAt: number; // ms, client clock
  etaS: number;
  speech: { text: string; to: string | null; until: number } | null;
  emote: { kind: string; until: number } | null;
  lastSaid: string[]; // newest first, max 5
  needs?: Needs;
  home?: string | null;
  role?: string;
  money?: number;
}

/** 0 (desperate) to 100 (full). */
export type Needs = Record<string, number>;

export type Activity = "idle" | "walking" | "sitting" | "eating" | "sleeping" | "playing" | "reading" | "relaxing" | "working";
const ACTIVITY_OF: Record<string, Activity> = {
  eat: "eating",
  sleep: "sleeping",
  play: "playing",
  read: "reading",
  relax: "relaxing",
  work: "working",
};
const RESTING: ReadonlySet<string> = new Set(["sitting", ...Object.values(ACTIVITY_OF)]);

const EMOTE_MS = 2500;
const LAST_SAID_MAX = 5;
const EMOTE_VERB: Record<string, string> = {
  wave: "waves",
  nod: "nods",
  laugh: "laughs",
  cheer: "cheers",
  shrug: "shrugs",
  sit: "sits down",
  stand: "stands up",
};

/** How long a speech bubble stays up. */
export function bubbleMs(text: string): number {
  return Math.max(4000, 60 * text.length);
}

function speechText(data: Record<string, unknown>): string {
  const t = data.text as { text?: unknown } | undefined;
  return typeof t?.text === "string" ? t.text : "";
}

export interface CityMap {
  version: number;
  size_m: number;
  nodes: { id: string; x: number; z: number }[];
  edges: [string, string][];
  places: { id: string; name: string; description: string; anchor: string; indoor: boolean; owner?: string }[];
  /** Homes of residents: not public places, so they get no label on the map. */
  homes?: { id: string; name: string; anchor: string }[];
  jobs?: { id: string; title: string; place: string; pay: number; shift_s: number; slots: number }[];
  buildings: { id: string; place: string | null; x: number; z: number; w: number; d: number; h: number; style?: string; front?: string }[];
  objects: { id: string; kind: string; name: string; node: string; verbs: string[] }[];
  /** Scenery with a position: fountain, pond, field, plot. */
  features?: { kind: string; x: number; z: number; scale?: number; w?: number; d?: number }[];
  zones?: { name: string; x: number; z: number }[];
  /** The ground the town stands on: middles of its paved blocks, and bridges over the canal. */
  land?: { kind: string; blocks: [number, number][]; bridges: { x: number; z: number }[] };
  /** Land agents can still open with a new street, and the ids of those already opened. */
  expansions?: { id: string; side: string; x: number; z: number }[];
  opened?: string[];
  sites?: Site[];
}

/** Something agents are building right now. */
export interface Site {
  id: string;
  kind: string;
  place: string;
  name: string;
  owner: string;
  work_s: number;
  done_s: number;
  x: number;
  z: number;
  w?: number;
  d?: number;
  h?: number;
}

export interface FeedItem {
  key: number; // client-side counter: seq can repeat after a server restart
  seq: number;
  text: string;
}

let feedCounter = 0;

export interface WireEvent {
  type: string;
  seq: number;
  at: string;
  event: string;
  data: Record<string, unknown>;
}

export interface WireSnapshot {
  type: string;
  seq: number;
  agents: {
    id: string;
    name: string;
    x: number;
    z: number;
    place: string | null;
    activity: string;
    path?: Pt[];
    eta_s?: number;
    elapsed_s?: number;
    needs?: Needs;
    home?: string | null;
    role?: string;
    money?: number;
  }[];
  /** Openings left per job. */
  jobs?: Record<string, number>;
}

interface WorldState {
  map: CityMap | null;
  connected: boolean;
  seq: number;
  agents: Record<string, AgentView>;
  feed: FeedItem[];
  openJobs: Record<string, number>;
  /** How far along each building site is, 0..1. */
  sites: Record<string, number>;
  selected: string | null;
  yawIndex: number; // turns of the view, 0..3 and round again
  quality: Tier | "auto";
  reset: () => void;
  rotate: (dir: 1 | -1) => void;
  setQuality: (q: Tier | "auto") => void;
  setSelected: (id: string | null) => void;
  setMap: (map: CityMap) => void;
  setConnected: (connected: boolean) => void;
  applySnapshot: (s: WireSnapshot, nowMs?: number) => void;
  applyEvent: (e: WireEvent, nowMs?: number) => void;
  applyNeeds: (
    needs: Record<string, Needs>,
    money?: Record<string, number>,
    jobs?: Record<string, number>,
    sites?: Record<string, number>,
  ) => void;
}

const FEED_MAX = 30;

const lengthCache = new WeakMap<Pt[], number[]>();

/** Cumulative lengths along a path, computed once per path (paths are never mutated). */
function lengths(path: Pt[]): number[] {
  const hit = lengthCache.get(path);
  if (hit) return hit;
  const cum = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  }
  lengthCache.set(path, cum);
  return cum;
}

/** Where an agent is drawn at `nowMs`, interpolated along its path by elapsed time. */
export function positionAt(a: AgentView, nowMs: number): { x: number; z: number } {
  if (a.activity !== "walking" || a.path.length < 2 || a.etaS <= 0) return { x: a.x, z: a.z };
  const frac = Math.min(1, Math.max(0, (nowMs - a.startedAt) / (a.etaS * 1000)));
  const cum = lengths(a.path);
  const dist = frac * cum[cum.length - 1];
  let i = 1;
  while (i < cum.length - 1 && cum[i] < dist) i++;
  const seg = cum[i] - cum[i - 1];
  const t = seg <= 0 ? 0 : (dist - cum[i - 1]) / seg;
  const [x1, z1] = a.path[i - 1];
  const [x2, z2] = a.path[i];
  return { x: x1 + (x2 - x1) * t, z: z1 + (z2 - z1) * t };
}

export function placeName(map: CityMap | null, id: unknown): string {
  if (typeof id !== "string") return "somewhere";
  return (map?.places.find((p) => p.id === id) ?? map?.homes?.find((h) => h.id === id))?.name ?? id;
}

function describe(e: WireEvent, agents: Record<string, AgentView>, map: CityMap | null): string | null {
  const who = agents[String(e.data.agent)]?.name ?? String(e.data.name ?? e.data.agent);
  switch (e.event) {
    case "agent_joined":
      return `${who} joined the city`;
    case "agent_left":
      return `${who} left the city`;
    case "move_started": {
      const to = String(e.data.to);
      const target = agents[to]?.name ?? map?.objects.find((o) => o.id === to)?.name ?? placeName(map, to);
      return `${who} is walking to ${target}`;
    }
    case "arrived":
      return e.data.place ? `${who} arrived at ${placeName(map, e.data.place)}` : `${who} stopped walking`;
    case "stopped":
      return `${who} stopped`;
    case "said": {
      const to = typeof e.data.to === "string" ? agents[e.data.to]?.name : undefined;
      const where = typeof e.data.location === "string" ? ` (${placeName(map, e.data.location)})` : "";
      const speaker = `${who}${where}`;
      return to ? `${speaker} → ${to}: "${speechText(e.data)}"` : `${speaker}: "${speechText(e.data)}"`;
    }
    case "emoted":
      return `${who} ${EMOTE_VERB[String(e.data.kind)] ?? String(e.data.kind)}`;
    case "activity_started":
      return `${who} is ${ACTIVITY_OF[String(e.data.verb)] ?? "busy"} at ${placeName(map, e.data.place)}`;
    case "activity_ended":
      return e.data.reason === "done" ? `${who} finished ${ACTIVITY_OF[String(e.data.verb)] ?? "that"}` : null;
    case "money":
      if (e.data.reason === "work") return `${who} earned ${e.data.amount} coins at ${placeName(map, e.data.place)}`;
      return e.data.reason === "sale" ? `${who}'s place ${placeName(map, e.data.place)} took in ${e.data.amount} coins` : null;
    case "build_started":
      return e.data.kind === "street"
        ? `${who} is having a new street built: the city is growing`
        : `${who} is having ${e.data.name} built`;
    case "built":
      return e.data.kind === "street"
        ? `A new street has opened, with room to build at ${e.data.name}`
        : `${e.data.name} is finished!`;
    case "patrolled":
      return `${who} checked on ${placeName(map, e.data.place)}`;
    default:
      return null;
  }
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export const useWorld = create<WorldState>((set, get) => ({
  map: null,
  connected: false,
  seq: 0,
  agents: {},
  feed: [],
  openJobs: {},
  sites: {},
  selected: null,
  yawIndex: 0,
  quality: "auto",

  reset: () =>
    set({ map: null, connected: false, seq: 0, agents: {}, feed: [], openJobs: {}, sites: {}, selected: null, yawIndex: 0, quality: "auto" }),
  rotate: (dir) => set((s) => ({ yawIndex: (s.yawIndex + dir + 4) % 4 })),
  setQuality: (quality) => set({ quality }),
  setSelected: (selected) => set({ selected }),
  setMap: (map) => set({ map }),
  setConnected: (connected) => set({ connected }),

  applySnapshot: (s, nowMs = now()) => {
    const agents: Record<string, AgentView> = {};
    for (const a of s.agents) {
      const walking = a.activity === "walking" && !!a.path && a.path.length > 1;
      agents[a.id] = {
        id: a.id,
        name: a.name,
        x: a.x,
        z: a.z,
        place: a.place,
        activity: walking ? "walking" : RESTING.has(a.activity) ? (a.activity as Activity) : "idle",
        path: walking ? a.path! : [],
        startedAt: nowMs - (a.elapsed_s ?? 0) * 1000,
        etaS: a.eta_s ?? 0,
        speech: null,
        emote: null,
        lastSaid: [],
        needs: a.needs,
        home: a.home,
        role: a.role,
        money: a.money,
      };
    }
    // A fresh snapshot starts a fresh feed: say who is already here so it never looks empty.
    const feed = s.agents
      .slice(0, FEED_MAX)
      .map((a) => ({ key: ++feedCounter, seq: s.seq, text: `${a.name} is in the city` }));
    const selected = get().selected;
    set({ seq: s.seq, agents, feed, openJobs: s.jobs ?? {}, selected: selected && agents[selected] ? selected : null });
  },

  applyEvent: (e, nowMs = now()) => {
    const state = get();
    if (e.seq <= state.seq) return;
    const id = String(e.data.agent ?? "");
    const agents = { ...state.agents };
    const current = agents[id];
    switch (e.event) {
      case "agent_joined":
        agents[id] = {
          id,
          name: String(e.data.name ?? id),
          x: Number(e.data.x ?? 0),
          z: Number(e.data.z ?? 0),
          place: null,
          activity: "idle",
          path: [],
          startedAt: nowMs,
          etaS: 0,
          speech: null,
          emote: null,
          lastSaid: [],
          role: typeof e.data.role === "string" ? e.data.role : undefined,
        };
        break;
      case "agent_left":
        delete agents[id];
        break;
      case "activity_started":
        if (current) agents[id] = { ...current, activity: ACTIVITY_OF[String(e.data.verb)] ?? "idle" };
        break;
      case "money":
        if (current) agents[id] = { ...current, money: (current.money ?? 0) + Number(e.data.amount ?? 0) };
        break;
      case "activity_ended":
        if (current) agents[id] = { ...current, activity: "idle" };
        break;
      case "move_started":
        if (current) {
          const here = positionAt(current, nowMs);
          agents[id] = {
            ...current,
            ...here,
            place: null,
            activity: "walking",
            path: (e.data.path as Pt[]) ?? [],
            startedAt: nowMs,
            etaS: Number(e.data.eta_s ?? 0),
          };
        }
        break;
      case "arrived":
      case "stopped":
        if (current) {
          const hasPos = typeof e.data.x === "number" && typeof e.data.z === "number";
          const end = hasPos
            ? { x: Number(e.data.x), z: Number(e.data.z) }
            : e.event === "arrived" && current.path.length
              ? { x: current.path[current.path.length - 1][0], z: current.path[current.path.length - 1][1] }
              : { x: current.x, z: current.z }; // no coordinates: stay put (never NaN)
          agents[id] = {
            ...current,
            ...end,
            place: (e.data.place as string | null) ?? null,
            activity: "idle",
            path: [],
          };
        }
        break;
      case "said":
        if (current) {
          const text = speechText(e.data);
          agents[id] = {
            ...current,
            speech: { text, to: typeof e.data.to === "string" ? e.data.to : null, until: nowMs + bubbleMs(text) },
            lastSaid: [text, ...current.lastSaid].slice(0, LAST_SAID_MAX),
          };
        }
        break;
      case "emoted":
        if (current) {
          const kind = String(e.data.kind);
          const activity = kind === "sit" ? "sitting" : kind === "stand" ? "idle" : current.activity;
          agents[id] = { ...current, activity, emote: { kind, until: nowMs + EMOTE_MS } };
        }
        break;
    }
    const text = describe(e, agents, state.map);
    const feed = text
      ? [{ key: ++feedCounter, seq: e.seq, text }, ...state.feed].slice(0, FEED_MAX)
      : state.feed;
    const selected = state.selected && agents[state.selected] ? state.selected : null;
    set({ seq: e.seq, agents, feed, selected });
  },

  applyNeeds: (needs, money = {}, jobs, sites) => {
    const agents = { ...get().agents };
    for (const [id, n] of Object.entries(needs)) {
      if (agents[id]) agents[id] = { ...agents[id], needs: n };
    }
    for (const [id, m] of Object.entries(money)) {
      if (agents[id]) agents[id] = { ...agents[id], money: m };
    }
    set({ agents, ...(jobs && { openJobs: jobs }), ...(sites && { sites }) });
  },
}));
