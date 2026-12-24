# Planet and Neon Harbour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The real agents live in a finished Neon Harbour on a new planet with six distinct sites.

**Architecture:** A generator writes a harbour map in the existing city format plus two optional records, `land` and `expansions`. The server gains only growth from prepared land. In the browser, one pure height function feeds a new `views/world/` scene, chosen when the map's `land.kind` is `harbour`.

**Tech Stack:** Python 3.12, FastAPI, React 19, TypeScript, Three.js 0.188, React Three Fiber 9, Vitest. No new packages.

**Spec:** docs/superpowers/specs/2026-12-24-living-world-design.md

## Order set by the owner (2026-12-24)

The mockup's world goes in first and looks as it did in the mockup. Tasks 6 to 9 are therefore done by moving
the mockup's code into `apps/web/src/views/world/`, not by restyling the old planet. Where this plan and the
mockup differ (curved streets, monorail, planet radius), the mockup wins. The owner's techniques follow as
stage 2 of the design, with their own plan.

## Global Constraints

- Changed 2026-12-24 at the owner's request: the harbour replaces `world/city.json`, and the living city in `var/city.json` moves onto it (after a backup). Where the tasks below speak of a separate map or port, this line wins.
- A map without `land`, or with an unknown `land.kind`, is drawn as the present city.
- No protocol changes, no downloads, no new packages.
- Harbour positions lie within ±235 m; sea level is -2 m, as today.
- Average walk between public places in the harbour ≤ 208 m (today 166 m in `world/city.json`, times 1.25).
- No straight street longer than 80 m.
- Intel UHD 770 with 20 agents: ≥ 50 fps at every height; ≤ 150 draw calls; ≤ 500,000 triangles in the harbour, ≤ 600,000 from space.
- Test servers for this work use port 8001, Vite port 5174 and their own files under `var/harbour/`; the running world on 8000 is left alone.
- Commit after each task on `feat/planet`. Commit messages end with the project's co-author line.

## Review Focus

- An agent stopped in the middle of a bridge, then selected: feet on the deck, camera at that height.
- A saved agent whose last place does not exist in the harbour: starts at the plaza, keeps money and needs.
- An agent asks for a street when all prepared land is used, or on a side with none left: a clear refusal, no money taken.
- The live city contains an unfinished building or street when it is converted: work done so far is kept.
- The browser gets a newer map with an unknown `land.kind`: the present city's look, not an empty screen.

## File structure

- `scripts/gen_harbour.py` → `world/harbour.json`; `scripts/move_city.py` converts a live city
- `server/agentworld_server/world/growth.py`: growth from prepared land beside the grid rule
- `apps/web/src/views/world/height.ts`: which height function a map uses
- `apps/web/src/views/world/harbour/ground.ts`: harbour heights and surfaces, no three.js
- `apps/web/src/views/world/look.ts`: shared cel look, dusk, night, windows, halos
- `apps/web/src/views/world/shapes.ts`: painted geometry helpers taken from the mockup
- `apps/web/src/views/world/harbour/*.tsx`: `Ground`, `Water`, `Towers`, `Landmarks`, `Quay`, `Traffic`, `HarbourScene`

---

### Task 1: Harbour ground

**Files:** Create `apps/web/src/views/world/height.ts`, `views/world/harbour/ground.ts`, `ground.test.ts`; modify `store/world.ts`

**Interfaces — Produces:**
- `interface HarbourLand { kind: "harbour"; shore: [number, number][]; canals: { width: number; line: [number, number][] }[]; bridges: { a: [number, number]; b: [number, number]; width: number; rise: number }[] }`; `CityMap.land?: { kind: string }`
- `bedAt(land, x, z): number` (ground without bridges), `walkAt(land, x, z): number` (what feet stand on)
- `heightFor(map: CityMap | null): (x: number, z: number) => number`

- [ ] **Step 1: Write failing tests** with a small land: a square island, one canal 10 m wide, one bridge with rise 2.5. Assert: land is 0; `bedAt` in the canal centre is -7 and `walkAt` there is -7; on the bridge centre `walkAt` is 2.5 ± 0.01; walking the bridge in 0.25 m steps never changes height by more than 0.25; beyond the shore `bedAt` is below -2; `heightFor` returns a function giving 0 for a map without `land` and for kind `"moon"`.
- [ ] **Step 2:** Run `corepack pnpm vitest run src/views/world/harbour/ground.test.ts` in `apps/web`; expect FAIL, module missing.
- [ ] **Step 3: Implement** the three functions. `shore` is a closed outline; a bridge is a smooth arch between `a` and `b`.
- [ ] **Step 4:** Run again; expect PASS. Commit "Harbour ground heights".

### Task 2: Harbour map

**Files:** Create `scripts/gen_harbour.py`, `world/harbour.json`, `server/tests/test_harbour_map.py`

**Interfaces — Produces:** `world/harbour.json`, accepted by `load_city`, with `land` as in Task 1, `expand_at`, no `roads` or `blocks`, and `expansions: [{ "id": "exp:<n>", "side": "n|e|s|w", "x", "z", "gate": "<existing node>", "nodes": [...], "edges": [...] }]` with at least 12 entries

- [ ] **Step 1: Write failing tests:** it loads; place, home, job, role and object ids equal those in `world/city.json`, and homes are in the same order; every place and home can be reached from `loc:plaza`; the average walk between public places is ≤ 208 m; no walk link crosses a canal except along a bridge; no walk link outside a building passes through one; no run of links within 5° of one direction is longer than 80 m; buildings do not overlap or stand in water; every expansion's `gate` exists, its new node ids are unused, and it lies on land.
- [ ] **Step 2:** Run `uv run pytest server/tests/test_harbour_map.py -q`; expect FAIL, file missing.
- [ ] **Step 3: Implement.** Main canal through the middle with one side canal; the bay with the Tide Gate to the south; plaza on the quay; market, café, mall, shops and plots a–c along the canals; offices, bank and town hall in the tower quarter; library, school, university, lab and hospital on the quiet west side; police by the main bridge; factory and warehouse at the east docks; park and field on the green north shore; homes above and behind the canal shops.
- [ ] **Step 4:** Run again, then the full server suite; expect PASS. Commit "A map for Neon Harbour".

### Task 3: Building streets on prepared land

**Files:** Modify `world/growth.py`, `world/sim.py` (`_building_view`, `_build`); test `server/tests/test_growth.py`

**Interfaces — Produces:** `can_grow(raw, side: str | None) -> bool`, `grow(raw, side: str | None, owner: str) -> Raw | None` (None: no room). Both use `raw["expansions"]` when present, otherwise `next_cell` and `start_street`. A finished expansion's id is added to `raw["opened"]`. Its site carries `"expansion": "<id>"` instead of `"cell"`.

- [ ] **Step 1: Write failing tests** on `world/harbour.json`: a paid street starts a site at the nearest free expansion on the chosen side; when finished, its nodes and links are in the map, its plot is empty and can be built on, and its id is in `opened`; two owners never get the same expansion; with every expansion used, `build` is refused with `INVALID_PARAMS`, the money is unchanged and `costs` has no `street`; the result survives saving and loading.
- [ ] **Step 2:** Run `uv run pytest server/tests/test_growth.py -q`; expect the new tests to FAIL and the old ones to PASS.
- [ ] **Step 3: Implement**; `sim.py` calls only `can_grow` and `grow`. New plots take the next free letter, as on the grid.
- [ ] **Step 4:** Run the full server suite and `uv run mypy`; expect PASS. Commit "Agents build streets on prepared land".

### Task 4: The living city moves in

**Files:** Create `scripts/move_city.py`, `server/tests/test_move_city.py`

**Interfaces — Produces:** `move(old: Raw, harbour: Raw) -> Raw`; command `uv run python scripts/move_city.py <old> <new>`, which refuses to overwrite an existing file

- [ ] **Step 1: Write failing tests:** starting from `world/city.json` with a finished café on plot a, a half-built house on plot b and one finished and one half-built street: names, owners, verbs, prices, jobs and `done_s` are equal afterwards; each old extra plot has a place with the same id on an opened expansion; the result loads and all places can be reached; `move` changes neither input; too few expansions raises an error naming the plot.
- [ ] **Step 2:** Run it; expect FAIL. **Step 3: Implement**, reusing `growth` to place buildings. **Step 4:** Run again; expect PASS.
- [ ] **Step 5:** Convert a copy of `var/city.json` to `var/harbour/city.json`; check by name that Rosa's Garden, The Copper Kettle and Finn's House are present with their owners, and that the checksum of `var/city.json` is unchanged. Commit "Move a living city into the harbour".

### Task 5: Everyone stands on the ground

**Files:** Modify `anime/crowd/rig.ts`, `AnimeCrowd.tsx`, `anime/Overlays.tsx`, `anime/Sites.tsx`, `planet/PlanetCamera.tsx`; test `rig.test.ts`, `planet/view.test.ts`

**Interfaces — Consumes:** `heightFor`. **Produces:** `partTransforms` accepts `y` with `x` and `z`; `groundAt(dir, frame, height)` exported from `PlanetCamera.tsx`

- [ ] **Step 1: Write failing tests:** with `y: 2.5` every body part is 2.5 m higher than with `y: 0`; `groundAt` above a bridge is 2.5 m higher than above flat land; with a zero height function it returns today's value.
- [ ] **Step 2:** Run both files; expect FAIL. **Step 3: Implement**: bodies, shadow blobs, click targets, name tags, bubbles, sites and camera all use `heightFor(map)`.
- [ ] **Step 4:** Run the whole web suite; expect PASS. Commit "Agents stand on the ground's height".

### Task 6: A planet with six sites

**Files:** Modify `planet/terrain.ts`, `planet/nature.ts`, `planet/Planet.tsx`, `planet/scatter.ts`, `Greenery.tsx`, `AnimeCity.tsx`, `Overlays.tsx`; test `terrain.test.ts`, `scatter.test.ts`

**Interfaces — Produces:** `DISTRICTS` with ids `harbour`, `blossom`, `desert`, `snow`, `canopy`, `isles`, names and positions from the spec, and `settled: boolean` (only `harbour`); `biomeAt(dir): { desert: number; jungle: number; snow: number; blossom: number }`, each 0..1. `CITY_CENTRE` becomes the harbour's position.

- [ ] **Step 1: Write failing tests:** every pair of sites is more than twice `BLEND_ANGLE` apart; the five land sites are above sea level and the ground 60 m around The Drift's centre is sea; land covers 25–45 % of the planet; `biomeAt` at each site's centre is above 0.8 for its own biome and below 0.2 for the others; no trees in the desert's heart except palms.
- [ ] **Step 2:** Run; expect FAIL. **Step 3: Implement**: colours change per pixel, trees by biome (round, blossom, pine, palm, jungle). Labels for unsettled sites read "Blossom Vale · not settled yet".
- [ ] **Step 4:** Run the web suite; expect PASS. Look at the globe and at each site by day and night; the present city still works on its new spot. Commit "A planet with six sites".

### Task 7: Harbour ground, water and light

**Files:** Create `views/world/look.ts`, `look.test.ts`, `harbour/Ground.tsx`, `Water.tsx`, `HarbourScene.tsx`; modify `AnimeCity.tsx`, `planet/Planet.tsx`, `apps/web/vite.config.ts` (server address from `AW_SERVER`, default as now)

**Interfaces — Produces:** `sceneFor(map): "harbour" | "city"`; `nightAt(sunDotUp: number): number` (0 day, 1 night); materials `solid()`, `leaf()`, `cloth()`, `tower()`, `glow()`; `<Halos points />`; `<HarbourScene map tier hidden />`

- [ ] **Step 1: Write failing tests:** `sceneFor` gives `"city"` without `land` and for an unknown kind; `nightAt(0.3)` is 0, `nightAt(-0.3)` is 1, and it never rises as the sun climbs; every ground vertex equals `bedAt` within 0.01.
- [ ] **Step 2:** Run; expect FAIL. **Step 3: Implement** from the mockup's shaders: quay walls, paving that follows the streets, canals and bay with foam, waves and reflected sky. The planet's own ground is lowered under the harbour only while the harbour scene is shown.
- [ ] **Step 4:** Run; expect PASS. Start the test server (`AW_CITY_PATH=world/harbour.json`, port 8001) with three residents. Check: agents cross bridges on the deck, never walk on water, and can be clicked and followed.
- [ ] **Step 5:** Commit "Harbour ground, water and light". **Show the owner live.**

### Task 8: Buildings and the Tide Gate

**Files:** Create `views/world/shapes.ts`, `shapes.test.ts`, `harbour/buildings.ts`, `buildings.test.ts`, `Towers.tsx`, `Landmarks.tsx`

**Interfaces — Produces:** `recipe(b: BuildingSpec, seed: number): Part[]` with `Part = { shape: string; x: number; y: number; z: number; rot: number; size: [number, number, number]; colour: string; lit: boolean }`

- [ ] **Step 1: Write failing tests:** every building in the map has a recipe; each stays inside its footprint plus 1.5 m of eaves; its door faces the building's `front`; no two buildings within 30 m have the same recipe; at least 12 distinct shapes are used for ordinary buildings; the same map gives the same city; painted shapes contain no invalid numbers.
- [ ] **Step 2:** Run; expect FAIL. **Step 3: Implement** the Tide Gate and one model of its own for each public building; windows light up at dusk; the building around a selected indoor agent turns see-through, as today.
- [ ] **Step 4:** Run; expect PASS. Look at every public building from the street and from above, by day and night. Commit "Buildings and the Tide Gate". **Show the owner live.**

### Task 9: Life along the canals

**Files:** Create `harbour/quay.ts`, `quay.test.ts`, `Quay.tsx`, `traffic.ts`, `traffic.test.ts`, `Traffic.tsx`

**Interfaces — Produces:** `quayProps(map): Prop[]`; `boatAt(route, seconds)`, `trainAt(route, seconds)`: `{ x, y, z, heading }`

- [ ] **Step 1: Write failing tests:** no prop is within 0.9 m of a walk link or in the water; boats stay at least 1 m from canal walls and fit under every bridge; the monorail clears every building by 2 m and passes through none; positions move smoothly, at most 0.5 m per 1/30 s for boats.
- [ ] **Step 2:** Run; expect FAIL. **Step 3: Implement** shops with awnings and signs, lanterns, stalls, benches, trees, piers, boats, monorail and whale-shaped airships. Signs carry invented marks, no real brands or writing.
- [ ] **Step 4:** Run; expect PASS. Commit "Life along the canals". **Show the owner live.**

### Task 10: What agents build

**Files:** Modify `anime/Sites.tsx`, `harbour/buildings.ts`, `Ground.tsx`; test `buildings.test.ts`

- [ ] **Step 1: Write failing tests:** each kind in `KINDS` (garden, playground, house, shop, reading room, café, street) has a harbour look; an expansion is paved only when its id is in `opened`; a site for an expansion is drawn at its position.
- [ ] **Step 2:** Run; expect FAIL. **Step 3: Implement.** **Step 4:** Run; expect PASS.
- [ ] **Step 5:** On the test server, let a scripted agent with enough money build a café and a street; watch both rise and open without reloading the page. Commit "Agents' buildings in the harbour style".

### Task 11: Speed, then the real residents

**Files:** Modify `anime/quality.ts`, `HarbourScene.tsx`, `Planet.tsx`, `Greenery.tsx`; create `anime/quality.test.ts`

- [ ] **Step 1: Write failing test:** `detailFor(alt: number)` gives `"full"` below 260 m, `"simple"` up to 1,500 m and `"dots"` above.
- [ ] **Step 2:** Run; expect FAIL. **Step 3: Implement** the three detail levels and skip whatever is behind the planet's curve. Run; expect PASS.
- [ ] **Step 4: Measure** with 20 agents, 20 s each, at the street, canal, whole harbour and space, by day and by night. Record the numbers in the spec. Expected: the Global Constraints. Fix any miss before going on.
- [ ] **Step 5:** Run all server, package and web tests, type checks, linters and schema checks; expect clean.
- [ ] **Step 6:** Start the converted city (`var/harbour/city.json`) with copies of `var/world.db` and `var/memory` and the five residents (`--url`, `--memory`). Check that they keep their money, homes and memories, talk, eat, work and sleep for 15 minutes without errors in the server log.
- [ ] **Step 7:** Commit "Neon Harbour is ready". **Show the owner live and ask whether to make it the default.**
