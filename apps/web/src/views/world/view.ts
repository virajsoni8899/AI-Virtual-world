/** What the 3D world tells the page around it: where we are and which labels to show. */
import { create } from "zustand";
import type { ViewId } from "./camera";
import type { LabelLevel } from "./labels";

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
}

export const useView = create<ViewState>(() => ({
  ready: false,
  problem: null,
  here: "world",
  level: "planet",
  agents: [],
  places: [],
  stats: null,
}));

/** Label elements the engine moves each frame: "agent:<id>", "place:<id>", "zone:<name>", "spot:<id>". */
export const anchors = new Map<string, HTMLElement>();
