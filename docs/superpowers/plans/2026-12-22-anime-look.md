# Anime 2.5D Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the heavy realistic 3D view with a smooth, cel-shaded anime city seen from a fixed 2.5D camera, built from an instanced modular kit, with anime characters and automatic quality tiers.

**Architecture:** An orthographic React Three Fiber scene renders instanced kit pieces and instanced character body parts with one shared toon material family plus inverted-hull outlines; the painted-style far background is an SVG layer behind a transparent canvas. Pure TypeScript modules (camera maths, quality controller, kit assembly, character rig, label selection) carry the logic and are unit-tested; React components only draw.

**Tech Stack:** React 19, React Three Fiber 9, drei, three 0.188, Zustand, vitest. `@react-three/postprocessing`/`postprocessing` are removed.

**Spec:** `docs/superpowers/specs/2026-12-22-anime-look-design.md`

## Global Constraints

- Orthographic camera, pitch 35°, yaw views 45°, 135°, 225°, 315°; zoom shows ~25 m to ~140 m across; pan by drag; rotate by Q/E or buttons; no free orbit.
- Cel shading: one shared 3-step toon gradient; outline ink `#2b2d42` by inverted hull.
- Palette: sky `#8ec9ff`→`#d9f1ff`, grass `#8fd17a`, road `#6c7384` with white markings, pavement `#efe3d0`; buildings pastel creams, mint, sky blue, coral.
- Quality tiers — Low: no real shadows, dpr 1, no bloom, no outlines on small props; Medium: one small shadow map, dpr 1.25, outlines; High: crisper shadows, bloom, dpr ≤ 2. Lit windows/lamps emissive on every tier; blob shadows for characters on every tier.
- Auto quality: measure average frame time over 3 s after load, then every 10 s; step down if < 50 fps (High→Medium) or < 40 fps (Medium→Low); never step up automatically; manual override wins.
- Budget with 50 agents at 1080p: ≤ 150 draw calls, ≤ 300k triangles (outlines included at the tier that uses them).
- Name tags only for selected, talking, or when zoomed in < 60 m across; at most 15 at once (nearest the view centre); place labels only when zoomed out.
- Indoor building fades to 25% opacity when the selected agent is inside it.
- Each agent has an invisible capsule hit target; buildings/props not clickable.
- No downloaded assets; whole-app JS < 450 KB gzipped.
- `city.json` buildings may carry optional `style` ∈ `cafe, library, tower, apartment, house, shop, civic`; default from place/id keywords; server ignores it.
- Branch `feat/anime-look` from `feat/agents-talking`.

## Review Focus

1. **Window resize / very narrow pane:** the ortho frustum follows the canvas aspect; nothing stretches. → Task 1 test `frustumFor keeps world scale on resize`.
2. **Agent count jumps (0 → 50 → 3):** instance buffers grow and shrink without stale ghosts at the origin. → Task 5 test `packCrowd hides unused instances`.
3. **Selected agent leaves (disconnect/reset):** camera stops following, card closes, building fade clears. → Task 6 test `fade target clears when selection disappears`.
4. **Quality flapping:** a short frame spike (tab switch) must not drop a tier. → Task 1 test `ignores samples while the page is hidden / single spikes`.
5. **Unknown building style in city.json:** falls back to the keyword default, never crashes. → Task 3 test `unknown style falls back`.

---

## File structure

```
apps/web/src/views/anime/
  camera.ts          + camera.test.ts       yaw angles, iso position, frustum, zoom clamp
  quality.ts         + quality.test.ts      tiers table, QualityController
  toon.ts                                   shared gradient map, toon/outline material factories
  SkyBackdrop.tsx                           SVG painted sky, clouds, mountains, sea, skyline (behind canvas)
  kit/assemble.ts    + assemble.test.ts     city.json -> instance lists per kit piece
  kit/pieces.ts                             geometries for kit pieces (boxes, roofs, awnings, trees, lamps…)
  kit/KitCity.tsx                           InstancedMesh per piece (+ outline instances)
  crowd/rig.ts       + rig.test.ts          per-agent pose -> body-part transforms; packCrowd
  crowd/AnimeCrowd.tsx                      instanced body parts, hit proxies, blob shadows
  labels.ts          + labels.test.ts       which name tags/place labels/bubbles to show; fade target
  Overlays.tsx                              DOM name tags, bubbles, place labels (selected set only)
  AnimeCity.tsx                             Canvas, ortho camera, controls, tiers, HUD
apps/web/src/App.tsx                        uses AnimeCity; rotate + quality controls
removed: apps/web/src/views/CityScene3D.tsx, views/scene/{Streets,Buildings,Props,Character,textures}.tsx/.ts
kept: views/scene/appearance.ts (palette may change), layout.ts (street geometry reused)
```

---

### Task 1: Camera and quality logic

**Files:** create `views/anime/camera.ts`, `camera.test.ts`, `quality.ts`, `quality.test.ts`.

**Interfaces (produced):**
- `YAWS_DEG = [45, 135, 225, 315] as const`; `PITCH_DEG = 35`.
- `isoOffset(yawIndex: number, distance = 200): [number, number, number]` — camera position relative to target.
- `frustumFor(viewWidthM: number, aspect: number): { left; right; top; bottom }` (ortho half-extents in metres).
- `clampViewWidth(w: number): number` to [25, 140].
- `type Tier = "low" | "medium" | "high"`; `TIERS: Record<Tier, { dpr: number; shadows: boolean; shadowMap: number; outlinesSmall: boolean; outlines: boolean; bloom: boolean }>`.
- `class QualityController { constructor(start: Tier); sample(frameMs: number, visible: boolean): void; tick(nowMs: number): Tier; override(t: Tier | null): void; readonly tier: Tier }`.

- [ ] **Step 1: Failing tests:** yaw 45 offset has equal +x/+z and positive y with pitch 35° (`atan(y/√(x²+z²)) ≈ 35°`); `frustumFor(100, 2)` → width 100, height 50; `frustumFor keeps world scale on resize` (aspect 0.5 → height 200, width 100); clamp 10→25, 999→140; controller: at 30 fps for 3 s from high → medium, then 35 fps after 10 s → low; never back up at 60 fps; override wins; `ignores samples while the page is hidden / single spikes` (one 500 ms frame among 60 fps does not drop).
- [ ] **Step 2:** `corepack pnpm --filter web test` → FAIL.
- [ ] **Step 3:** Implement (controller uses the median frame time of the window, ignores `visible=false` samples).
- [ ] **Step 4:** test → PASS.
- [ ] **Step 5:** Commit `feat(web): 2.5D camera maths and automatic quality controller`.

### Task 2: Toon look, sky backdrop and the 2.5D canvas

**Files:** create `toon.ts`, `SkyBackdrop.tsx`, `AnimeCity.tsx` (camera, pan/zoom/rotate controls, ground + streets from `layout.ts` with toon materials, HUD toggled by F); modify `App.tsx` (City view uses `AnimeCity`; rotate ⟲ ⟳ buttons; quality select Auto/Low/Medium/High).

**Interfaces:** `toonGradient(): THREE.DataTexture` (3 steps, nearest filter); `toonMaterial(color: string, opts?: { emissive?: string; transparent?: boolean }): THREE.MeshToonMaterial` (cached per key); `outlineMaterial(): THREE.MeshBasicMaterial` (ink, `side: BackSide`); `useWorld` gains `yawIndex: number`, `rotate(dir: 1 | -1)`, `quality: Tier | "auto"`, `setQuality`.

- [ ] **Step 1: Failing tests** (`world.test.ts`): `rotate(1)` cycles 0→1→2→3→0, `rotate(-1)` from 0 → 3; `setQuality("low")` stored.
- [ ] **Step 2:** test → FAIL. **Step 3:** implement store additions, then the visuals (canvas `gl={{ alpha: true, antialias: tier!=="low" }}`, orthographic camera driven by `isoOffset`/`frustumFor`, `MapControls`-style pan without rotation; wheel zoom changes view width).
- [ ] **Step 4:** test, typecheck, lint, build pass; browser check: ground, streets and sky render; Q/E rotates.
- [ ] **Step 5:** Commit `feat(web): toon materials, painted sky backdrop and 2.5D camera`.

### Task 3: Modular kit city (instanced)

**Files:** create `kit/assemble.ts`, `assemble.test.ts`, `kit/pieces.ts`, `kit/KitCity.tsx`; modify `world/city.json` (add `style` to the 8 buildings) and confirm `server` tests still pass.

**Interfaces:** `type PieceKind = "block" | "windowBand" | "roofFlat" | "roofGable" | "awning" | "sign" | "column" | "balcony" | "glassFloor" | "tree" | "sakura" | "lamp" | "bench" | "fountain" | "pond" | "boardStand"`; `interface PieceInstance { x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number; color: string; emissive?: boolean; building?: string }`; `assembleCity(map: CityMap, layout: Layout): Record<PieceKind, PieceInstance[]>`; `styleOf(b: BuildingSpec): BuildingStyle`.

- [ ] **Step 1: Failing tests:** every building yields ≥1 `block` and one roof; café yields `awning` + `sign`; library yields ≥4 `column`; tower uses glass colours; `unknown style falls back` (style "spaceship" → keyword default); no `tree`/`lamp` instance inside a building footprint or on a road strip; total instance kinds ≤ 16 (draw-call guard).
- [ ] **Step 2:** FAIL. **Step 3:** implement assembly + one `InstancedMesh` per kind with `instanceColor`, plus an outline `InstancedMesh` per large kind (blocks, roofs, trees) — small kinds outlined only when `TIERS[tier].outlinesSmall`.
- [ ] **Step 4:** test/typecheck/lint/build; `uv run pytest server -q` still passes; browser check.
- [ ] **Step 5:** Commit `feat(web): instanced modular kit city`.

### Task 4: Look checkpoint

- [ ] **Step 1:** Screenshots at default zoom (two yaws) and zoomed in; record draw calls/triangles from the HUD in the ledger.
- [ ] **Step 2:** Show the owner; apply requested colour/shape adjustments before Task 5 (ledger each change).

### Task 5: Anime characters (instanced)

**Files:** create `crowd/rig.ts`, `rig.test.ts`, `crowd/AnimeCrowd.tsx`; remove `views/scene/Character.tsx`.

**Interfaces:** `PARTS = ["head","hairShort","hairLong","hairBun","eyes","torso","hips","upperArmL","upperArmR","lowerArmL","lowerArmR","thighL","thighR","shinL","shinR"] as const`; `partTransforms(agent: AgentView, pose: Pose, heading: number, nowMs: number): Record<Part, { x; y; z; rx; ry; rz; s } | null>` (hair variants return `null` when not that style); `packCrowd(agents: AgentView[], capacity: number): { count: number; visible: boolean[] }`; anime palette via `appearanceFor(id)` (skin, hair colour/style, outfit top/bottom, eye colour, height ~4 heads tall).

- [ ] **Step 1: Failing tests:** head centre ≈ 4× head radius above ground ×height (4-heads proportion); walking pose swings thighs opposite; sitting lowers hips by 0.45 m; only one hair part non-null per agent; `packCrowd hides unused instances` (50 → 3 agents leaves 47 hidden, none at origin visible).
- [ ] **Step 2:** FAIL. **Step 3:** implement: one `InstancedMesh` per part (toon material, per-instance colour) + outline for head/hair/torso; invisible capsule hit proxy per agent for click-to-follow; blob shadow instanced quads.
- [ ] **Step 4:** test/typecheck/lint/build; browser check with live agents.
- [ ] **Step 5:** Commit `feat(web): instanced anime characters`.

### Task 6: Labels, bubbles, indoor fade, follow

**Files:** create `labels.ts`, `labels.test.ts`, `Overlays.tsx`; modify `AnimeCity.tsx`.

**Interfaces:** `visibleTags(agents: AgentView[], opts: { selected: string | null; nowMs: number; viewWidthM: number; center: { x: number; z: number }; max?: number }): string[]` (max default 15); `showPlaceLabels(viewWidthM: number): boolean` (true when ≥ 60); `fadeTarget(map: CityMap, agents: Record<string, AgentView>, selected: string | null): string | null` (building id).

- [ ] **Step 1: Failing tests:** selected and talking agents always included; others only when zoomed in < 60 m; capped at 15 nearest the centre; place labels only ≥ 60 m; `fade target clears when selection disappears` and is the café building when the selected agent's place is `loc:cafe`.
- [ ] **Step 2:** FAIL. **Step 3:** implement; follow camera pans (keeps yaw/zoom).
- [ ] **Step 4:** test/typecheck/lint/build; browser check.
- [ ] **Step 5:** Commit `feat(web): smart labels, speech bubbles, indoor fade and follow`.

### Task 7: Tiers wired, old scene removed, budget measured

**Files:** modify `AnimeCity.tsx` (QualityController → dpr/shadows/outlines/bloom; bloom via drei-free emissive boost on High only), `package.json` (remove `@react-three/postprocessing`, `postprocessing`), delete old scene files; add `apps/web/src/dev/stress.ts` (dev-only: adds 50 fake agents to the store when `?stress=50`).

- [ ] **Step 1:** Build; record gzipped JS size (< 450 KB).
- [ ] **Step 2:** Open `/?stress=50` in the browser pane with the window in view: record fps per tier, draw calls, triangles (≤ 150 / ≤ 300k). If over budget, merge static pieces per kind or drop outlines on small kinds, re-measure.
- [ ] **Step 3:** Full web checks + server/sdk/example pytest + e2e; commit `perf(web): quality tiers wired; remove realistic scene`.

### Task 8: Review and push

- [ ] Final whole-branch review (fresh reviewer), fix Critical/Important with tests, update `docs/STATUS.md`, push `feat/anime-look`.
