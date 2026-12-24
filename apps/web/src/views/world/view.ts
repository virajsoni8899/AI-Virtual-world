/** What the 3D world tells the page around it: where we are and which labels to show. */
import { create } from "zustand";
import type { ViewId } from "./camera";
import type { LabelLevel } from "./labels";
import { Clock } from "./time";

interface ViewState {
  ready: boolean;
  /** Set when this computer cannot draw the world. */
  problem: string | null;
  here: ViewId;
  level: LabelLevel;
  /** Agents and places whose labels are on screen. */
  agents: readonly string[];
  places: readonly string[];
  stats: string | null;
  /** Minutes since midnight on the world's clock, and whether it is running by itself. */
  minute: number;
  playing: boolean;
  /** False while each place still shows its own time of day. */
  chosen: boolean;
}

/** The time of day in the world as this visitor sees it. The engine moves it on. */
export const clock = new Clock(14.4);

export const useView = create<ViewState>(() => ({
  ready: false,
  problem: null,
  here: "world",
  level: "planet",
  agents: [],
  places: [],
  stats: null,
  minute: 864,
  playing: false,
  chosen: false,
}));

/** Label elements the engine moves each frame: "agent:<id>", "place:<id>", "zone:<name>", "spot:<id>". */
export const anchors = new Map<string, HTMLElement>();
