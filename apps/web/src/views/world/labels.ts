/** Which labels to show. Labels are page elements over the picture, so only the ones that matter
 * are there: the selected agent, whoever is talking, and those nearest the middle of the view. */
import type { AgentView, CityMap } from "../../store/world";

export const MAX_TAGS = 15;
export const MAX_PLACES = 9;

type Point = { x: number; z: number };

export function visibleTags(
  agents: AgentView[],
  opts: { selected: string | null; nowMs: number; center: Point; max?: number },
): string[] {
  const always = agents.filter((a) => a.id === opts.selected || (a.speech !== null && a.speech.until > opts.nowMs));
  const chosen = new Set(always.map((a) => a.id));
  const far = (a: AgentView) => Math.hypot(a.x - opts.center.x, a.z - opts.center.z);
  const others = agents.filter((a) => !chosen.has(a.id)).sort((a, b) => far(a) - far(b));
  for (const a of others) {
    if (chosen.size >= (opts.max ?? MAX_TAGS)) break;
    chosen.add(a.id);
  }
  return [...chosen].sort();
}

/** The places nearest to the middle of the view. */
export function nearestPlaces(map: CityMap, center: Point, max = MAX_PLACES): string[] {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const far = (anchor: string) => {
    const n = nodes.get(anchor);
    return n ? Math.hypot(n.x - center.x, n.z - center.z) : Infinity;
  };
  return map.places
    .map((p) => ({ id: p.id, far: far(p.anchor) }))
    .sort((a, b) => a.far - b.far)
    .slice(0, max)
    .map((p) => p.id)
    .sort();
}

/** Tags stand on a point: `x` is their middle and `y` their lower edge, in pixels. Gives each a new `y`, so
 * far up that nobody's words cover another name. The lowest keep their place. */
export function spread(tags: readonly { x: number; y: number; w: number; h: number }[], gap = 3): number[] {
  const ys = tags.map((t) => t.y);
  const placed: number[] = [];
  for (const i of tags.map((_, k) => k).sort((a, b) => tags[b].y - tags[a].y)) {
    const t = tags[i];
    const beside = placed
      .filter((j) => Math.abs(tags[j].x - t.x) < (tags[j].w + t.w) / 2)
      .sort((a, b) => ys[b] - ys[a]);
    for (const j of beside)
      if (ys[i] > ys[j] - tags[j].h - gap && ys[i] - t.h - gap < ys[j]) ys[i] = ys[j] - tags[j].h - gap;
    placed.push(i);
  }
  return ys;
}

export type LabelLevel = "none" | "street" | "places" | "city" | "zones" | "planet";

/** What to name over the harbour at a camera height, besides the agents. */
export function labelLevel(alt: number): LabelLevel {
  if (alt < 45) return "street";
  if (alt < 175) return "places";
  if (alt < 260) return "city"; // the view of the whole town: only the agents
  if (alt < 420) return "zones";
  return "planet";
}
