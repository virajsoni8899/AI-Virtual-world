/** Where things are in Neon Harbour, worked out from the map the agents walk on. */
import type { CityMap } from "../../store/world";
import { HARBOUR_LAND, canalX } from "./globe";

const BLOCK = 26;
const SLAB = 10.8; // half a paved block; the rest is street
export const STREET_LIFT = 0.06;
export const SLAB_LIFT = 0.2;
export const BRIDGE_HALF = 10;
export const BRIDGE_WIDTH = 4.8;

/** How far a bridge rises above the banks, `dx` metres from the middle of the canal. */
export const bridgeLift = (dx: number) =>
  Math.abs(dx) >= BRIDGE_HALF ? 0 : 3.2 * (1 - (dx / BRIDGE_HALF) ** 2) + 0.12;

export function blocksOf(map: CityMap): [number, number][] {
  const opened = new Set(map.opened ?? []);
  const grown = (map.expansions ?? []).filter((e) => opened.has(e.id)).map((e): [number, number] => [e.x, e.z]);
  return [...(map.land?.blocks ?? []), ...grown];
}

/** Height above sea level of whatever people stand on. */
export function groundHeight(map: CityMap): (x: number, z: number) => number {
  const blocks = blocksOf(map);
  const bridges = map.land?.bridges ?? [];
  return (x, z) => {
    const dx = x - canalX(z);
    if (Math.abs(dx) < BRIDGE_HALF && bridges.some((b) => Math.abs(z - b.z) < BRIDGE_WIDTH / 2))
      return HARBOUR_LAND + bridgeLift(dx);
    let lift = 0;
    for (const [bx, bz] of blocks) {
      const d = Math.max(Math.abs(x - bx), Math.abs(z - bz));
      if (d <= SLAB) return HARBOUR_LAND + SLAB_LIFT;
      if (d <= BLOCK / 2 + 2.2) lift = STREET_LIFT;
    }
    return HARBOUR_LAND + lift;
  };
}

/** Ground that is built on, or kept free for streets the agents may still open. */
export function townGround(map: CityMap): (x: number, z: number) => boolean {
  const all = [...(map.land?.blocks ?? []), ...(map.expansions ?? []).map((e): [number, number] => [e.x, e.z])];
  return (x, z) =>
    Math.abs(x - canalX(z)) < 22 || all.some(([bx, bz]) => Math.max(Math.abs(x - bx), Math.abs(z - bz)) < 16.5);
}
