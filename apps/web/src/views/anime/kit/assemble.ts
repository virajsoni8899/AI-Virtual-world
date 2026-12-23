/** Turns city.json into instance lists for each modular kit piece. Pure: no three.js here.
 * The same pieces are what agents will build with later, so a building is just a recipe. */
import type { CityMap } from "../../../store/world";
import type { BuildingSpec, Layout } from "../../scene/layout";

export const PIECE_KINDS = [
  "block",
  "windowBand",
  "roofFlat",
  "roofGable",
  "awning",
  "sign",
  "column",
  "balcony",
  "glassFloor",
  "canopy",
  "trunk",
  "lamp",
  "bench",
  "fountain",
  "pond",
  "boardStand",
] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

export interface PieceInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY: number;
  color: string;
  building?: string;
}

export const STYLES = ["cafe", "library", "tower", "apartment", "house", "shop", "civic"] as const;
export type BuildingStyle = (typeof STYLES)[number];

const BODY: Record<BuildingStyle, string> = {
  cafe: "#fff1df",
  library: "#f0e2c4",
  tower: "#9ec9f0",
  apartment: "#b8ead6",
  house: "#ffe9c7",
  shop: "#d9d2ff",
  civic: "#fff5c2",
};
const ROOF: Record<BuildingStyle, string> = {
  cafe: "#d97a5f",
  library: "#cdbb9a",
  tower: "#cfe6ff",
  apartment: "#8fd3c0",
  house: "#e06d5e",
  shop: "#b9aef5",
  civic: "#f0d98a",
};
const WINDOW = "#a9d6f5";
const WINDOW_LIT = "#ffe9a8";
const CANOPY = ["#ffb7d0", "#7cc26a", "#8fd17a", "#ffc8dc", "#6fb85e"];
const FLOOR_H = 3.2;
const GROUND_FLOOR_H = 3.6;

export function styleOf(b: BuildingSpec): BuildingStyle {
  if (b.style && (STYLES as readonly string[]).includes(b.style)) return b.style as BuildingStyle;
  if (b.place === "loc:cafe") return "cafe";
  if (b.place === "loc:library") return "library";
  const id = b.id.toLowerCase();
  if (id.includes("tower")) return "tower";
  if (id.includes("flat") || id.includes("apartment")) return "apartment";
  if (id.includes("house")) return "house";
  if (id.includes("hall") || id.includes("civic")) return "civic";
  return "shop";
}

/** y-rotation of the side facing the street the building's door path leads to (else the centre). */
function frontOf(map: CityMap, b: BuildingSpec): number {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const place = map.places.find((p) => p.id === b.place);
  const edge = place && map.edges.find(([a, c]) => a === place.anchor || c === place.anchor);
  const other = edge && place ? nodes.get(edge[0] === place.anchor ? edge[1] : edge[0]) : undefined;
  const dx = other ? other.x - b.x : -b.x;
  const dz = other ? other.z - b.z : -b.z;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? Math.PI / 2 : -Math.PI / 2;
  return dz > 0 ? 0 : Math.PI;
}

function hash(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function assembleCity(map: CityMap, layout: Layout): Record<PieceKind, PieceInstance[]> {
  const out = Object.fromEntries(PIECE_KINDS.map((k) => [k, [] as PieceInstance[]])) as Record<
    PieceKind,
    PieceInstance[]
  >;
  const add = (kind: PieceKind, p: PieceInstance) => out[kind].push(p);
  let seed = 1;

  for (const b of layout.buildings) {
    const style = styleOf(b);
    const indoor = style === "cafe" || style === "library";
    const base = indoor ? GROUND_FLOOR_H : 0;
    const height = Math.max(b.h, base + FLOOR_H);
    const front = frontOf(map, b);
    const nx = Math.sin(front);
    const nz = Math.cos(front);
    const tag = { building: b.id };

    if (indoor) {
      add("glassFloor", { x: b.x, y: GROUND_FLOOR_H / 2, z: b.z, sx: b.w, sy: GROUND_FLOOR_H, sz: b.d, rotY: 0, color: "#cfe9f7", ...tag });
    }
    add("block", { x: b.x, y: base + (height - base) / 2, z: b.z, sx: b.w, sy: height - base, sz: b.d, rotY: 0, color: BODY[style], ...tag });

    // window bands on all four sides (the camera can rotate to any side)
    const floors = Math.max(1, Math.floor((height - base) / FLOOR_H));
    for (let f = 0; f < floors; f++) {
      const y = base + 1.7 + f * FLOOR_H;
      for (const [ox, oz, len, rot] of [
        [0, b.d / 2 + 0.05, b.w, 0],
        [0, -b.d / 2 - 0.05, b.w, 0],
        [b.w / 2 + 0.05, 0, b.d, Math.PI / 2],
        [-b.w / 2 - 0.05, 0, b.d, Math.PI / 2],
      ] as const) {
        const lit = hash(seed++) < 0.2;
        add("windowBand", {
          x: b.x + ox, y, z: b.z + oz, sx: len * 0.84, sy: 1.4, sz: 0.12, rotY: rot,
          color: lit ? WINDOW_LIT : WINDOW, ...tag,
        });
      }
      if (style === "apartment") {
        add("balcony", {
          x: b.x + nx * (b.d / 2 + 0.5), y: y - 0.9, z: b.z + nz * (b.d / 2 + 0.5),
          sx: b.w * 0.6, sy: 0.3, sz: 1.0, rotY: front, color: "#ffffff", ...tag,
        });
      }
    }

    if (style === "house") {
      add("roofGable", { x: b.x, y: height, z: b.z, sx: b.w + 0.6, sy: 2.4, sz: b.d + 0.6, rotY: 0, color: ROOF[style], ...tag });
    } else {
      add("roofFlat", { x: b.x, y: height + 0.2, z: b.z, sx: b.w + 0.4, sy: 0.4, sz: b.d + 0.4, rotY: 0, color: ROOF[style], ...tag });
    }

    const half = Math.abs(nx) > 0.5 ? b.w / 2 : b.d / 2;
    const across = Math.abs(nx) > 0.5 ? b.d : b.w;
    if (style === "cafe") {
      add("awning", {
        x: b.x + nx * (half + 0.8), y: 3.1, z: b.z + nz * (half + 0.8),
        sx: across * 0.8, sy: 0.25, sz: 1.6, rotY: front, color: "#ff7a7a", ...tag,
      });
      add("sign", {
        x: b.x + nx * (half + 0.1), y: 4.3, z: b.z + nz * (half + 0.1),
        sx: across * 0.5, sy: 0.9, sz: 0.15, rotY: front, color: "#3b2f4a", ...tag,
      });
    }
    if (style === "library") {
      for (let i = 0; i < 5; i++) {
        const t = (i - 2) * (across * 0.18);
        add("column", {
          x: b.x + nx * (half + 0.6) + nz * t, y: GROUND_FLOOR_H / 2, z: b.z + nz * (half + 0.6) - nx * t,
          sx: 0.5, sy: GROUND_FLOOR_H, sz: 0.5, rotY: 0, color: "#fffaf0", ...tag,
        });
      }
      add("sign", {
        x: b.x + nx * (half + 0.1), y: GROUND_FLOOR_H + 0.6, z: b.z + nz * (half + 0.1),
        sx: across * 0.5, sy: 0.8, sz: 0.15, rotY: front, color: "#5b4636", ...tag,
      });
    }
  }

  // trees: street trees from the layout, a little grove in the park, blossoms around the plaza
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const anchor = (placeId: string) => {
    const p = map.places.find((pl) => pl.id === placeId);
    return p ? nodes.get(p.anchor) : undefined;
  };
  const treeSpots = layout.trees.map((t) => [t.x, t.z] as const);
  const park = anchor("loc:park");
  if (park) {
    // offsets stay inside the park block (roads run 10 m from its centre)
    for (const [dx, dz] of [[-7, 3.5], [6.5, 6], [-3, -6.5], [3.5, -6.5], [6.5, 0.5], [-6.5, -1.5], [1, 6.8]]) {
      treeSpots.push([park.x + dx, park.z + dz]);
    }
  }
  const plaza = anchor("loc:plaza");
  if (plaza) {
    for (const [dx, dz] of [[-6.5, -6.5], [6.5, -6.5], [-6.5, 6.5]]) treeSpots.push([plaza.x + dx, plaza.z + dz]);
  }
  treeSpots.forEach(([x, z], i) => {
    const s = 0.85 + hash(i + 99) * 0.35;
    add("trunk", { x, y: 1.2 * s, z, sx: 0.32, sy: 2.4 * s, sz: 0.32, rotY: 0, color: "#8a5a3c" });
    add("canopy", { x, y: 3.6 * s, z, sx: 2.8 * s, sy: 2.5 * s, sz: 2.8 * s, rotY: hash(i) * 6.28, color: CANOPY[i % CANOPY.length] });
  });

  for (const l of layout.lamps) {
    add("lamp", { x: l.x, y: 0, z: l.z, sx: 1, sy: 1, sz: 1, rotY: l.rot, color: "#3d4566" });
  }

  for (const o of map.objects) {
    const n = nodes.get(o.node);
    if (!n) continue;
    const towardCentre = Math.atan2(-n.x, -n.z);
    if (o.kind === "bench") {
      const rot = park ? Math.atan2(park.x - n.x, park.z - n.z) : towardCentre;
      add("bench", { x: n.x, y: 0, z: n.z, sx: 1, sy: 1, sz: 1, rotY: rot, color: "#c98a5a" });
    } else if (o.kind === "notice_board" || o.kind === "whiteboard") {
      add("boardStand", {
        x: n.x, y: 0, z: n.z, sx: 1, sy: 1, sz: 1, rotY: towardCentre,
        color: o.kind === "whiteboard" ? "#ffffff" : "#d9a066",
      });
    }
  }
  if (plaza) add("fountain", { x: plaza.x + 4, y: 0, z: plaza.z + 4, sx: 1, sy: 1, sz: 1, rotY: 0, color: "#e9dfcf" });
  if (park) add("pond", { x: park.x - 4.5, y: 0.03, z: park.z + 6, sx: 1, sy: 1, sz: 1, rotY: 0, color: "#7fd3ff" });

  return out;
}
