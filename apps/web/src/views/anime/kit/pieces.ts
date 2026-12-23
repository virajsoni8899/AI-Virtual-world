/** Geometry for each kit piece. "Unit" pieces are 1×1×1 and sized per instance; "shaped" pieces
 * are modelled at real size with baked vertex colours (lamp, bench, fountain, ...). */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { PieceKind } from "./assemble";

function painted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) {
    const m = out.getAttribute("position").count;
    const cc = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) cc.set([c.r, c.g, c.b], i * 3);
    out.setAttribute("color", new THREE.BufferAttribute(cc, 3));
    return out;
  }
  out.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return out;
}

function at(g: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  g.translate(x, y, z);
  return g;
}

function gableRoof(): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  g.rotateY(Math.PI / 2); // ridge runs along x
  return g;
}

function canopy(): THREE.BufferGeometry {
  const a = new THREE.IcosahedronGeometry(0.5, 1);
  const b = at(new THREE.IcosahedronGeometry(0.34, 1), 0.32, -0.12, 0.1);
  const c = at(new THREE.IcosahedronGeometry(0.32, 1), -0.3, -0.1, -0.12);
  const d = at(new THREE.IcosahedronGeometry(0.28, 1), 0.05, 0.3, -0.05);
  return mergeGeometries([a, b, c, d].map((g) => g.toNonIndexed()), false);
}

function lamp(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(at(new THREE.CylinderGeometry(0.06, 0.09, 4.2, 6), 0, 2.1, 0), "#3d4566"),
    painted(at(new THREE.SphereGeometry(0.32, 12, 8), 0, 4.35, 0), "#fff6c2"),
  ]);
}

function bench(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(at(new THREE.BoxGeometry(1.8, 0.1, 0.5), 0, 0.48, 0), "#c98a5a"),
    painted(at(new THREE.BoxGeometry(1.8, 0.4, 0.08), 0, 0.8, -0.24), "#c98a5a"),
    painted(at(new THREE.BoxGeometry(0.1, 0.48, 0.5), -0.75, 0.24, 0), "#3d4566"),
    painted(at(new THREE.BoxGeometry(0.1, 0.48, 0.5), 0.75, 0.24, 0), "#3d4566"),
  ]);
}

function fountain(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(at(new THREE.CylinderGeometry(3, 3.2, 0.6, 24), 0, 0.3, 0), "#e9dfcf"),
    painted(at(new THREE.CylinderGeometry(2.7, 2.7, 0.08, 24), 0, 0.58, 0), "#7fd3ff"),
    painted(at(new THREE.CylinderGeometry(0.3, 0.45, 1.8, 10), 0, 1.4, 0), "#f4ede2"),
    painted(at(new THREE.CylinderGeometry(1, 0.6, 0.25, 16), 0, 2.3, 0), "#e9dfcf"),
    painted(at(new THREE.ConeGeometry(0.6, 1.1, 12), 0, 2.95, 0), "#bfe9ff"),
  ]);
}

function pond(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(at(new THREE.CylinderGeometry(2.3, 2.3, 0.1, 28), 0, 0.02, 0), "#b9ad9a"),
    painted(at(new THREE.CylinderGeometry(1.9, 1.9, 0.12, 28), 0, 0.05, 0), "#7fd3ff"),
  ]);
}

function boardStand(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(at(new THREE.BoxGeometry(0.1, 2, 0.1), -1, 1, 0), "#5a3d26"),
    painted(at(new THREE.BoxGeometry(0.1, 2, 0.1), 1, 1, 0), "#5a3d26"),
    painted(at(new THREE.BoxGeometry(2.2, 1.2, 0.08), 0, 1.5, 0), "#ffffff"),
  ]);
}

/** Red-and-white striped awning, tilted down towards the street. */
function awning(): THREE.BufferGeometry {
  const stripes = 7;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < stripes; i++) {
    const s = new THREE.BoxGeometry(1 / stripes, 1, 1);
    s.translate(-0.5 + (i + 0.5) / stripes, 0, 0);
    parts.push(painted(s, i % 2 ? "#ffffff" : "#e8473e"));
  }
  const g = mergeGeometries(parts);
  g.rotateX(0.35);
  return g;
}

function cross(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(at(new THREE.BoxGeometry(2.0, 2.0, 0.12), 0, 0, 0), "#ffffff"),
    painted(at(new THREE.BoxGeometry(0.55, 1.6, 0.16), 0, 0, 0.04), "#e8473e"),
    painted(at(new THREE.BoxGeometry(1.6, 0.55, 0.16), 0, 0, 0.04), "#e8473e"),
  ]);
}

/** Classical triangular gable over columns: triangle faces front and back (±z). */
function pediment(): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  return g;
}

/** Small cartoon car (body takes the instance colour; windows and wheels stay dark/blue). */
function car(): THREE.BufferGeometry {
  const parts = [
    painted(at(new THREE.BoxGeometry(3.6, 0.8, 1.6), 0, 0.65, 0), "#ffffff"),
    painted(at(new THREE.BoxGeometry(2.0, 0.65, 1.45), -0.2, 1.35, 0), "#ffffff"),
    painted(at(new THREE.BoxGeometry(2.05, 0.45, 1.5), -0.2, 1.38, 0), "#5f87b0"),
  ];
  for (const [x, z] of [[1.15, 0.8], [1.15, -0.8], [-1.15, 0.8], [-1.15, -0.8]]) {
    const w = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 12);
    w.rotateX(Math.PI / 2);
    parts.push(painted(at(w, x, 0.34, z), "#222428"));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

/** Pieces modelled at real size (instance scale ≈ 1) with their own vertex colours. */
export const SHAPED: ReadonlySet<PieceKind> = new Set(["lamp", "bench", "fountain", "pond", "boardStand", "cross", "awning"]);
/** Vertex-coloured pieces that still take a per-instance tint (the car body colour). */
export const TINTED: ReadonlySet<PieceKind> = new Set(["car"]);
/** Outlined on every tier. */
export const OUTLINE_LARGE: ReadonlySet<PieceKind> = new Set(["block", "roofFlat", "roofGable", "canopy", "trunk", "column", "pediment", "hedge"]);
/** Outlined only when the tier allows small-prop outlines. */
export const OUTLINE_SMALL: ReadonlySet<PieceKind> = new Set(["awning", "sign", "balcony", "lamp", "bench", "boardStand", "fountain", "car", "roofUnit", "steps", "cross"]);

const cache = new Map<PieceKind, THREE.BufferGeometry>();

export function pieceGeometry(kind: PieceKind): THREE.BufferGeometry {
  const hit = cache.get(kind);
  if (hit) return hit;
  let g: THREE.BufferGeometry;
  switch (kind) {
    case "roofGable":
      g = gableRoof();
      break;
    case "column":
      g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
      break;
    case "trunk":
      g = new THREE.CylinderGeometry(0.42, 0.5, 1, 6);
      break;
    case "canopy":
      g = canopy();
      break;
    case "awning":
      g = awning();
      break;
    case "cross":
      g = cross();
      break;
    case "pediment":
      g = pediment();
      break;
    case "car":
      g = car();
      break;
    case "lamp":
      g = lamp();
      break;
    case "bench":
      g = bench();
      break;
    case "fountain":
      g = fountain();
      break;
    case "pond":
      g = pond();
      break;
    case "boardStand":
      g = boardStand();
      break;
    default:
      g = new THREE.BoxGeometry(1, 1, 1);
  }
  g.computeVertexNormals();
  cache.set(kind, g);
  return g;
}
