/** Which overlays to show. DOM labels are the expensive part of a crowded view, so only the
 * ones that matter are drawn: the selected agent, whoever is talking, and nearby names when
 * zoomed in. */
import type { AgentView, CityMap } from "../../store/world";

export const ZOOMED_IN_M = 60;
export const MAX_TAGS = 15;

export function visibleTags(
  agents: AgentView[],
  opts: { selected: string | null; nowMs: number; viewWidthM: number; center: { x: number; z: number }; max?: number },
): string[] {
  const always = agents.filter(
    (a) => a.id === opts.selected || (a.speech !== null && a.speech.until > opts.nowMs),
  );
  const chosen = new Set(always.map((a) => a.id));
  if (opts.viewWidthM < ZOOMED_IN_M) {
    const others = agents
      .filter((a) => !chosen.has(a.id))
      .sort(
        (a, b) =>
          Math.hypot(a.x - opts.center.x, a.z - opts.center.z) - Math.hypot(b.x - opts.center.x, b.z - opts.center.z),
      );
    for (const a of others) {
      if (chosen.size >= (opts.max ?? MAX_TAGS)) break;
      chosen.add(a.id);
    }
  }
  return [...chosen];
}

export type LabelLevel = "street" | "places" | "zones" | "planet";

/** What to name on screen at a camera height: people, then places, then city areas, then cities. */
export function labelLevel(alt: number): LabelLevel {
  if (alt < 55) return "street";
  if (alt < 270) return "places";
  if (alt < 900) return "zones";
  return "planet";
}

/** The building to fade so the selected agent inside it stays visible, if any. */
export function fadeTarget(map: CityMap, agents: Record<string, AgentView>, selected: string | null): string | null {
  const a = selected ? agents[selected] : undefined;
  if (!a || !a.place) return null;
  const place = map.places.find((p) => p.id === a.place);
  if (!place?.indoor) return null;
  return map.buildings.find((b) => b.place === a.place)?.id ?? null;
}
