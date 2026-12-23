/** Draws the assembled kit: one InstancedMesh per piece kind, plus ink outlines (inverted hull). */
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { CityMap } from "../../../store/world";
import type { Layout } from "../../scene/layout";
import type { TierSettings } from "../quality";
import { outlineMaterial, toonMaterial } from "../toon";
import { PIECE_KINDS, assembleCity, type PieceInstance, type PieceKind } from "./assemble";
import { OUTLINE_LARGE, OUTLINE_SMALL, SHAPED, TINTED, pieceGeometry } from "./pieces";

/** Big shapes cast shadows; hundreds of window panes and door frames do not need to. */
const CASTS: ReadonlySet<PieceKind> = new Set(["block", "roofFlat", "roofGable", "canopy", "trunk", "column", "pediment", "hedge", "fountain", "car", "awning"]);
const OUTLINE_M = 0.09; // outline thickness in metres for unit pieces
const tmp = new THREE.Object3D();
const col = new THREE.Color();

function materialFor(kind: PieceKind): THREE.Material {
  if (kind === "glassFloor") return toonMaterial("#cfe9f7", { transparent: true, opacity: 0.35 });
  if (kind === "windowBand") return toonMaterial("#ffffff");
  if (kind === "windowGlass" || kind === "storefront") return toonMaterial("#ffffff", { emissive: "#1d3550" });
  if (SHAPED.has(kind) || TINTED.has(kind)) return toonMaterial("#ffffff", { vertexColors: true });
  return toonMaterial("#ffffff");
}

function Instances({
  kind,
  items,
  outline,
  shadows,
  hidden,
}: {
  kind: PieceKind;
  items: PieceInstance[];
  outline: boolean;
  shadows: boolean;
  hidden: ReadonlySet<string>;
}) {
  const main = useRef<THREE.InstancedMesh>(null);
  const ink = useRef<THREE.InstancedMesh>(null);
  const shaped = SHAPED.has(kind);

  useLayoutEffect(() => {
    items.forEach((p, i) => {
      const gone = p.building !== undefined && hidden.has(p.building);
      tmp.position.set(p.x, p.y, p.z);
      tmp.rotation.set(0, p.rotY, 0);
      tmp.scale.set(gone ? 0 : p.sx, gone ? 0 : p.sy, gone ? 0 : p.sz);
      tmp.updateMatrix();
      main.current?.setMatrixAt(i, tmp.matrix);
      main.current?.setColorAt(i, col.set(shaped ? "#ffffff" : p.color));
      if (ink.current) {
        if (shaped) tmp.scale.multiplyScalar(1.06);
        else tmp.scale.set(gone ? 0 : p.sx + OUTLINE_M * 2, gone ? 0 : p.sy + OUTLINE_M * 2, gone ? 0 : p.sz + OUTLINE_M * 2);
        tmp.updateMatrix();
        ink.current.setMatrixAt(i, tmp.matrix);
      }
    });
    for (const m of [main.current, ink.current]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [items, outline, shaped, hidden]);

  if (!items.length) return null;
  const geo = pieceGeometry(kind);
  return (
    <>
      <instancedMesh
        ref={main}
        args={[geo, materialFor(kind), items.length]}
        castShadow={shadows && CASTS.has(kind)}
        receiveShadow={shadows}
      />
      {outline && <instancedMesh ref={ink} args={[geo, outlineMaterial(), items.length]} />}
    </>
  );
}

export function KitCity({
  map,
  layout,
  tier,
  hidden = new Set<string>(),
}: {
  map: CityMap;
  layout: Layout;
  tier: TierSettings;
  hidden?: ReadonlySet<string>;
}) {
  const kit = useMemo(() => assembleCity(map, layout), [map, layout]);
  return (
    <group>
      {PIECE_KINDS.map((kind) => (
        <Instances
          key={kind}
          kind={kind}
          items={kit[kind]}
          shadows={tier.shadows}
          hidden={hidden}
          outline={tier.outlines && (OUTLINE_LARGE.has(kind) || (tier.outlinesSmall && OUTLINE_SMALL.has(kind)))}
        />
      ))}
    </group>
  );
}
