/** Turns city.json into instance lists for each modular kit piece. Pure: no three.js here.
 * The same pieces are what agents will build with later, so a building is just a recipe.
 * Style follows the owner's reference: cream/white walls, blue glass, red/blue/orange roofs,
 * framed windows, doors with steps, awnings, columns, roof units. */
import type { CityMap } from "../../../store/world";
import { BLOCK, type BuildingSpec, type Layout } from "../../scene/layout";

export const PIECE_KINDS = [
  "block",
  "windowBand",
  "windowFrame",
  "windowGlass",
  "door",
  "steps",
  "roofFlat",
  "roofGable",
  "roofUnit",
  "awning",
  "sign",
  "cross",
  "column",
  "pediment",
  "balcony",
  "glassFloor",
  "storefront",
  "canopy",
  "trunk",
  "hedge",
  "flowerBed",
  "lamp",
  "bench",
  "fountain",
  "pond",
  "boardStand",
  "car",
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

export const STYLES = ["cafe", "library", "tower", "office", "hospital", "mall", "apartment", "house", "shop", "civic", "police", "school", "lab", "factory", "warehouse"] as const;
export type BuildingStyle = (typeof STYLES)[number];

const BODY: Record<BuildingStyle, string> = {
  cafe: "#c4553f",
  library: "#f1e6cf",
  tower: "#5d97dc",
  office: "#5d97dc",
  hospital: "#f7f5f0",
  mall: "#f3e3c4",
  apartment: "#f6efe2",
  house: "#fbf3e4",
  shop: "#e9e3f8",
  civic: "#f4ead6",
  police: "#eef3fa",
  school: "#cf6a50",
  lab: "#f4f8fa",
  factory: "#d9c3a5",
  warehouse: "#b9c6d2",
};
const ROOF_FLAT: Record<BuildingStyle, string> = {
  cafe: "#7d3a2c",
  library: "#d8cbb0",
  tower: "#cfd8e3",
  office: "#cfd8e3",
  hospital: "#d9dde3",
  mall: "#c9c2b5",
  apartment: "#c9c2b5",
  house: "#e05a4f",
  shop: "#b9aef5",
  civic: "#d8cbb0",
  police: "#2f5fb3",
  school: "#8a4334",
  lab: "#9fd0d8",
  factory: "#8d8f98",
  warehouse: "#5f7f9c",
};
const SHOP_WALLS = ["#ffd9c2", "#cfe8ff", "#fff0b8", "#d8f0cf", "#f3d3e6"];
const HOUSE_ROOFS = ["#e05a4f", "#3d6fd6", "#f08a3c"];
const GLASS = "#7fb4e6";
const GLASS_LIT = "#ffe9a8";
const CANOPY = ["#ffb7d0", "#7cc26a", "#8fd17a", "#ffc8dc", "#6fb85e"];
const FLOOR_H = 3.2;
const GROUND_FLOOR_H = 3.6;

export function styleOf(b: BuildingSpec): BuildingStyle {
  if (b.style && (STYLES as readonly string[]).includes(b.style)) return b.style as BuildingStyle;
  if (b.place === "loc:cafe") return "cafe";
  if (b.place === "loc:library") return "library";
  const id = b.id.toLowerCase();
  if (id.includes("tower")) return "tower";
  if (id.includes("office")) return "office";
  if (id.includes("hospital")) return "hospital";
  if (id.includes("mall")) return "mall";
  if (id.includes("flat") || id.includes("apartment")) return "apartment";
  if (id.includes("house")) return "house";
  if (id.includes("hall") || id.includes("civic")) return "civic";
  return "shop";
}

const FRONT: Record<string, number> = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };

/** y-rotation of the side with the door; without one, the side facing the city centre. */
function frontOf(b: BuildingSpec): number {
  if (b.front && b.front in FRONT) return FRONT[b.front];
  if (Math.abs(b.x) > Math.abs(b.z)) return b.x < 0 ? Math.PI / 2 : -Math.PI / 2;
  return b.z < 0 ? 0 : Math.PI;
}

function hash(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface Side {
  ox: number; // offset of the face centre from the building centre
  oz: number;
  len: number; // face width
  rot: number; // rotation so +z points out of the face
}

function sides(b: BuildingSpec): Side[] {
  return [
    { ox: 0, oz: b.d / 2, len: b.w, rot: 0 },
    { ox: 0, oz: -b.d / 2, len: b.w, rot: Math.PI },
    { ox: b.w / 2, oz: 0, len: b.d, rot: Math.PI / 2 },
    { ox: -b.w / 2, oz: 0, len: b.d, rot: -Math.PI / 2 },
  ];
}

export function assembleCity(map: CityMap, layout: Layout): Record<PieceKind, PieceInstance[]> {
  const out = Object.fromEntries(PIECE_KINDS.map((k) => [k, [] as PieceInstance[]])) as Record<
    PieceKind,
    PieceInstance[]
  >;
  const add = (kind: PieceKind, p: PieceInstance) => out[kind].push(p);
  let seed = 1;
  let houseNo = 0;
  let shopNo = 0;

  for (const b of layout.buildings) {
    const style = styleOf(b);
    const glassy = style === "office" || style === "tower";
    const wall = style === "shop" ? SHOP_WALLS[shopNo++ % SHOP_WALLS.length] : BODY[style];
    const base = style === "cafe" || style === "library" ? GROUND_FLOOR_H : 0;
    const height = Math.max(b.h, base + FLOOR_H);
    const front = frontOf(b);
    const nx = Math.sin(front);
    const nz = Math.cos(front);
    const half = Math.abs(nx) > 0.5 ? b.w / 2 : b.d / 2;
    const across = Math.abs(nx) > 0.5 ? b.d : b.w;
    const atFront = (out_: number, along = 0) => ({ x: b.x + nx * (half + out_) + nz * along, z: b.z + nz * (half + out_) - nx * along });
    const tag = { building: b.id };

    if (base > 0) {
      add("glassFloor", { x: b.x, y: base / 2, z: b.z, sx: b.w, sy: base, sz: b.d, rotY: 0, color: "#cfe9f7", ...tag });
    }
    add("block", { x: b.x, y: base + (height - base) / 2, z: b.z, sx: b.w, sy: height - base, sz: b.d, rotY: 0, color: wall, ...tag });

    const floors = style === "warehouse" ? 0 : Math.max(1, Math.floor((height - base) / FLOOR_H));
    for (const s of sides(b)) {
      for (let f = 0; f < floors; f++) {
        const y = base + 1.8 + f * FLOOR_H;
        if (glassy) {
          // curtain wall: white floor bands over the blue glass body
          add("windowBand", {
            x: b.x + s.ox * 1.004, y: y + 1.35, z: b.z + s.oz * 1.004, sx: s.len * 1.01, sy: 0.22, sz: 0.1, rotY: s.rot,
            color: "#f4f7fb", ...tag,
          });
          continue;
        }
        const n = Math.max(1, Math.floor(s.len / (style === "factory" ? 4 : 2.9)));
        for (let i = 0; i < n; i++) {
          const t = (i - (n - 1) / 2) * (s.len / n);
          const isDoor = f === 0 && s.rot === front && Math.abs(t) < s.len / n / 2 && base === 0;
          if (isDoor) continue; // the door goes here
          const px = b.x + s.ox + Math.cos(s.rot) * t + Math.sin(s.rot) * 0.06;
          const pz = b.z + s.oz - Math.sin(s.rot) * t + Math.cos(s.rot) * 0.06;
          add("windowFrame", { x: px, y, z: pz, sx: 1.4, sy: 1.7, sz: 0.12, rotY: s.rot, color: "#ffffff", ...tag });
          add("windowGlass", {
            x: px + Math.sin(s.rot) * 0.04, y, z: pz + Math.cos(s.rot) * 0.04, sx: 1.1, sy: 1.4, sz: 0.1, rotY: s.rot,
            color: hash(seed++) < 0.15 ? GLASS_LIT : GLASS, ...tag,
          });
        }
      }
    }
    if (style === "apartment") {
      for (let f = 1; f < floors; f++) {
        const p = atFront(0.5);
        add("balcony", { x: p.x, y: f * FLOOR_H + 0.6, z: p.z, sx: across * 0.6, sy: 0.3, sz: 1.0, rotY: front, color: "#ffffff", ...tag });
      }
    }

    // door + steps on the front
    {
      const wide = style === "mall" || glassy || style === "hospital" || style === "police";
      const big = style === "warehouse" || style === "factory";
      const d = atFront(style === "mall" ? 0.2 : 0.08);
      add("door", { x: d.x, y: big ? 1.9 : 1.15, z: d.z, sx: big ? 4.5 : wide ? 2.4 : 1.4, sy: big ? 3.8 : 2.3, sz: 0.15, rotY: front, color: big ? "#7d8794" : wide ? "#5b93c9" : "#8a5a3c", ...tag });
      const st = atFront(0.45);
      if (!big && style !== "library" && style !== "civic") add("steps", { x: st.x, y: 0.12, z: st.z, sx: 2.6, sy: 0.24, sz: 0.9, rotY: front, color: "#e6ddd0", ...tag });
    }

    if (style === "house") {
      add("roofGable", { x: b.x, y: height, z: b.z, sx: b.w + 0.8, sy: 2.6, sz: b.d + 0.8, rotY: 0, color: HOUSE_ROOFS[houseNo++ % HOUSE_ROOFS.length], ...tag });
      // garden hedge along the front, with a gap for the path to the door
      const len = across / 2 - 1.3;
      for (const s of [-1, 1]) {
        const g = atFront(1.6, s * (1.3 + len / 2));
        add("hedge", { x: g.x, y: 0.45, z: g.z, sx: len, sy: 0.9, sz: 0.6, rotY: front, color: "#5faf5a", ...tag });
      }
    } else if (style === "warehouse") {
      const alongX = b.w >= b.d;
      add("roofGable", {
        x: b.x, y: height, z: b.z, sx: (alongX ? b.w : b.d) + 0.6, sy: 2.4, sz: (alongX ? b.d : b.w) + 0.6,
        rotY: alongX ? 0 : Math.PI / 2, color: ROOF_FLAT.warehouse, ...tag,
      });
    } else {
      add("roofFlat", { x: b.x, y: height + 0.2, z: b.z, sx: b.w + 0.4, sy: 0.4, sz: b.d + 0.4, rotY: 0, color: ROOF_FLAT[style], ...tag });
      const units = glassy || style === "hospital" || style === "mall" || style === "lab" ? 2 : style === "factory" ? 0 : 1;
      for (let u = 0; u < units; u++) {
        add("roofUnit", {
          x: b.x + (u - (units - 1) / 2) * 3, y: height + 0.9, z: b.z - b.d * 0.15, sx: 1.8, sy: 1.1, sz: 1.4, rotY: 0, color: "#b8bec7", ...tag,
        });
      }
    }

    if (style === "factory") {
      for (const s of [-1, 1]) {
        add("column", {
          x: b.x + s * b.w * 0.28, y: height + 3.5, z: b.z - b.d * 0.25, sx: 2.2, sy: 7, sz: 2.2, rotY: 0, color: s < 0 ? "#c9584a" : "#e8dccb", ...tag,
        });
      }
    }
    if (style === "police" || style === "school" || style === "shop") {
      const sg = atFront(0.14);
      const paint = style === "police" ? "#2f5fb3" : style === "school" ? "#fff6e0" : "#7a5bd0";
      add("sign", { x: sg.x, y: style === "shop" ? 5.6 : height - 1.1, z: sg.z, sx: across * 0.45, sy: 0.9, sz: 0.16, rotY: front, color: paint, ...tag });
    }
    if (style === "shop") {
      const aw = atFront(0.75);
      add("awning", { x: aw.x, y: 3.1, z: aw.z, sx: across * 0.85, sy: 0.22, sz: 1.4, rotY: front, color: "#ffffff", ...tag });
    }
    if (style === "hospital") {
      const c = atFront(0.12);
      add("cross", { x: c.x, y: height - 1.6, z: c.z, sx: 1, sy: 1, sz: 1, rotY: front, color: "#ffffff", ...tag });
      const cn = atFront(1.0); // white entrance canopy
      add("balcony", { x: cn.x, y: 2.9, z: cn.z, sx: 3.6, sy: 0.2, sz: 1.8, rotY: front, color: "#ffffff", ...tag });
    }
    if (style === "mall") {
      const sf = atFront(0.1);
      add("storefront", { x: sf.x, y: 2.1, z: sf.z, sx: across * 0.86, sy: 3.6, sz: 0.14, rotY: front, color: "#9cc9ee", ...tag });
      const aw = atFront(0.9);
      add("awning", { x: aw.x, y: 4.2, z: aw.z, sx: across * 0.8, sy: 0.25, sz: 1.6, rotY: front, color: "#ffffff", ...tag });
      const sg = atFront(0.12);
      add("sign", { x: sg.x, y: height - 1.2, z: sg.z, sx: across * 0.4, sy: 1.0, sz: 0.15, rotY: front, color: "#e9874d", ...tag });
    }
    if (style === "cafe") {
      const aw = atFront(0.8);
      add("awning", { x: aw.x, y: 3.1, z: aw.z, sx: across * 0.8, sy: 0.25, sz: 1.6, rotY: front, color: "#ffffff", ...tag });
      const sg = atFront(0.1);
      add("sign", { x: sg.x, y: 4.3, z: sg.z, sx: across * 0.5, sy: 0.9, sz: 0.15, rotY: front, color: "#3b2f4a", ...tag });
    }
    if (style === "library" || style === "civic") {
      const colH = style === "library" ? GROUND_FLOOR_H : 4.2;
      for (let i = 0; i < 6; i++) {
        const t = (i - 2.5) * (across * 0.15); // an even count leaves the doorway open
        const p = atFront(0.7, t);
        add("column", { x: p.x, y: colH / 2, z: p.z, sx: 0.55, sy: colH, sz: 0.55, rotY: 0, color: "#fffaf0", ...tag });
      }
      const pd = atFront(0.7);
      add("pediment", { x: pd.x, y: colH, z: pd.z, sx: across * 0.86, sy: 1.6, sz: 1.4, rotY: front, color: "#fffaf0", ...tag });
      const st = atFront(1.7);
      add("steps", { x: st.x, y: 0.15, z: st.z, sx: across * 0.8, sy: 0.3, sz: 1.2, rotY: front, color: "#e6ddd0", ...tag });
      if (style === "library") {
        const sg = atFront(0.1);
        add("sign", { x: sg.x, y: colH + 2.2, z: sg.z, sx: across * 0.5, sy: 0.8, sz: 0.15, rotY: front, color: "#5b4636", ...tag });
      }
    }
  }

  layout.trees.forEach(({ x, z }, i) => {
    const s = 0.85 + hash(i + 99) * 0.45;
    add("trunk", { x, y: 1.2 * s, z, sx: 0.32, sy: 2.4 * s, sz: 0.32, rotY: 0, color: "#8a5a3c" });
    add("canopy", { x, y: 3.6 * s, z, sx: 2.8 * s, sy: 2.5 * s, sz: 2.8 * s, rotY: hash(i) * 6.28, color: CANOPY[Math.floor(hash(i + 7) * CANOPY.length)] });
  });
  for (const l of layout.lamps) {
    add("lamp", { x: l.x, y: 0, z: l.z, sx: 1, sy: 1, sz: 1, rotY: l.rot, color: "#3d4566" });
  }

  const one = { sx: 1, sy: 1, sz: 1, rotY: 0 };
  for (const f of map.features ?? []) {
    const s = f.scale ?? 1;
    if (f.kind === "fountain") {
      add("fountain", { x: f.x, y: 0, z: f.z, sx: s, sy: s, sz: s, rotY: 0, color: "#e9dfcf" });
      for (let k = 0; k < 8; k++) {
        const a = ((k + 0.5) * Math.PI) / 4;
        const r = 3.2 * s + 1.3;
        add("flowerBed", { x: f.x + Math.sin(a) * r, y: 0.2, z: f.z + Math.cos(a) * r, sx: 2.8, sy: 0.4, sz: 0.9, rotY: a, color: k % 2 ? "#ff8fb8" : "#ffd35c" });
      }
    } else if (f.kind === "pond") {
      add("pond", { x: f.x, y: 0.03, z: f.z, sx: s, sy: 1, sz: s, rotY: 0, color: "#7fd3ff" });
    } else if (f.kind === "police_car" || f.kind === "ambulance") {
      add("car", { x: f.x, y: 0, z: f.z, ...one, color: f.kind === "ambulance" ? "#ffffff" : "#3f7be0" });
    }
  }

  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  for (const o of map.objects) {
    const n = nodes.get(o.node);
    if (!n) continue;
    // face the middle of the block the object stands in
    const rot = Math.atan2(Math.round(n.x / BLOCK) * BLOCK - n.x, Math.round(n.z / BLOCK) * BLOCK - n.z);
    if (o.kind === "bench") {
      add("bench", { x: n.x, y: 0, z: n.z, ...one, rotY: rot, color: "#c98a5a" });
    } else if (o.kind === "notice_board" || o.kind === "whiteboard") {
      // a step behind the spot where people stand to read it
      add("boardStand", {
        x: n.x - Math.sin(rot) * 1.2, y: 0, z: n.z - Math.cos(rot) * 1.2, ...one, rotY: rot,
        color: o.kind === "whiteboard" ? "#ffffff" : "#d9a066",
      });
    }
  }

  return out;
}
