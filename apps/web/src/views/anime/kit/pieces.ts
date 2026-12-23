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
    painted(at(new THREE.BoxGeometry(0.5, 0.25, 0.5), 0, 4.25, 0), "#fff3b0"),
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

function awning(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.rotateX(0.35);
  return g;
}

/** Pieces modelled at real size (instance scale ≈ 1) with their own vertex colours. */
export const SHAPED: ReadonlySet<PieceKind> = new Set(["lamp", "bench", "fountain", "pond", "boardStand"]);
/** Outlined on every tier. */
export const OUTLINE_LARGE: ReadonlySet<PieceKind> = new Set(["block", "roofFlat", "roofGable", "canopy", "trunk", "column"]);
/** Outlined only when the tier allows small-prop outlines. */
export const OUTLINE_SMALL: ReadonlySet<PieceKind> = new Set(["awning", "sign", "balcony", "lamp", "bench", "boardStand", "fountain"]);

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
