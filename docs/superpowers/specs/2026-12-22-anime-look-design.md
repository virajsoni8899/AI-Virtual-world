# Anime 2.5D look — design

Date: 2026-12-22 · Status: draft for approval
Builds on: `feat/agents-talking`. Direction approved by the owner: a live cel-shaded 3D city built
from a modular kit, a painted-style far background, anime characters, automatic quality settings —
because agents will later build and change locations, painted static scenes are ruled out.

## 1. Intent and why

The current realistic 3D view lags and doesn't match the anime style the owner wants. The city must
look like a bright anime world (reference: sunny Shinkai-style skies, cherry blossoms, clean
outlines) and run smoothly on ordinary laptops, phones excluded for now. Smoothness is the first
requirement: on the owner's PC (Intel UHD 770, no graphics card) it must hold 60 fps with 20
agents, and stay above 30 fps with 50.

## 2. Goals, non-goals, anti-goals

Goals
- **2.5D camera**: a fixed tilted (isometric-style) view with an orthographic lens. Pan by dragging,
  zoom with the wheel, rotate in 90° steps (Q/E or buttons). No free orbiting.
- **Anime shading**: cel-shaded (2–3 tone) materials with soft dark outlines on buildings,
  characters and props; bright pastel palette; cherry-blossom and round leafy trees; bloom only
  on lit windows and lamps.
- **Painted-style far background**: a sky gradient with drifting clouds and layered mountain and
  skyline silhouettes drawn in code, plus a distant sea band. It never moves with the city and costs
  almost nothing to draw.
- **Modular kit, all in code**: building blocks (floor sections, windows, shopfronts, awnings,
  roofs, signs), street pieces and props, rendered with instancing so repeated pieces cost one draw
  each. The starting city is assembled from the kit; the same kit is what agents will build with
  later.
- **Anime characters, in code**: stylised anime proportions (about 4 heads tall), big eyes, hair
  shapes, outfits from a per-agent palette; cel-shaded with outlines; walk, idle, sit and talk
  poses; name tag and speech bubble.
- **Automatic quality**: Low / Medium / High picked from the measured frame rate in the first
  few seconds and adjusted if it drops; a small selector to override. Low: no shadows, device pixel
  ratio 1, no bloom. Medium: one small shadow map, ratio 1.25. High: crisper shadows, bloom, ratio up
  to 2.
- Keep the existing builder features: click to follow, agent card, live feed, speech bubbles,
  2D map toggle.

Non-goals (this piece)
- Downloaded 3D models or textures, VRM avatars (planned next: builders uploading their own VRoid
  avatar — needs storage on the server and a licence check), mobile layout, day/night cycle,
  building by agents (piece 3).

Anti-goals
- Any frame-rate regression versus today on the owner's PC.
- A look that reads as realistic/grey rather than anime.
- Visual changes that alter world rules (positions, hearing, places stay as in `city.json`).

## 3. Constraints

- Web stack stays: React, React Three Fiber, drei, Zustand. The realistic scene files are
  replaced, not kept side by side.
- Zero external asset downloads (bundle grows by code only; target < 450 KB gzipped JS).
- Performance budget at 1080p on Intel UHD 770: ≤ 150 draw calls and ≤ 300k triangles for the full
  city with 50 agents (measured from `renderer.info`).

## 4. Approaches considered

1. **Cel-shaded 3D with an orthographic 2.5D camera, everything instanced — chosen.** Anime look,
  dynamic (agents can build later), cheapest to render.
2. Flat 2D isometric sprites. Smoothest, but needs drawn sprite sheets for every building piece
  agents might build and every character pose — not workable without an art team. Rejected.
3. Keep the perspective free-orbit camera and only restyle. Still renders far-away detail at full
  cost; doesn't give the 2.5D feel. Rejected.

## 5. Design details

- **Camera**: orthographic, 35° pitch; four views at yaw 45°, 135°, 225°, 315° (90° steps); zoom range shows ~25 m to ~140 m across;
  following a selected agent keeps the angle and zoom.
- **Shading**: one shared toon gradient (3 steps) for all materials; outlines by the inverted-hull
  method on instanced meshes (a slightly larger back-face copy in dark ink colour), skipped for
  tiny props on Low.
- **Palette**: sky #8ec9ff→#d9f1ff, grass #8fd17a, road #6c7384 with white markings, pavement
  #efe3d0, buildings in pastel creams, mint, sky blue, coral; ink outline #2b2d42.
- **City assembly**: the same `city.json` (nodes, places, buildings, objects). Buildings become kit
  assemblies chosen by type (café: shopfront + awning + sign; library: columns + steps + stone;
  tower: glass bands; houses: pitched roofs, balconies). Trees, lamps, benches, fences instanced.
- **Characters**: one shared set of body-part geometries; per-agent colours through instance
  attributes, so 50 agents ≈ a dozen draw calls. Poses driven on the CPU from the same walk-cycle
  maths as today (tested).
- **Quality controller**: measures average frame time over 3 s after load and every 10 s after;
  steps down a tier if below 50 fps (High→Medium) or 40 fps (Medium→Low); never steps up on its
  own once lowered in a session (avoids flicker); manual override wins.
- **HUD**: an optional fps / draw-call readout (press F) for builders and for checking the budget.

- **Visual target**: the owner's reference image (sunny anime city: deep blue sky with big white
  clouds, mountains and a bridge in the distance, cherry blossoms, clean modern buildings, a plaza
  fountain, warm café). After the first pass (camera, shading, palette, sky, buildings — before
  characters) the owner reviews screenshots; adjustments happen before the character work.
- **Labels (builder's call)**: name tags, place labels and bubbles stay DOM overlays but only for
  agents that are selected, currently talking, or when zoomed in to < 60 m across; at most 15
  name tags at once (nearest to the view centre). Place labels show only when zoomed out.
- **Budget includes outlines (builder's call)**: the 150 draw-call / 300k-triangle budget is
  measured with outlines on at the tier that uses them (Medium/High); Low drops outlines on small
  props. Lit windows/lamps use an emissive colour on every tier; bloom only on High. Characters get
  a cheap blob shadow on every tier; real shadows only on Medium/High.
- **Building style (builder's call)**: `city.json` buildings may carry an optional `style`
  (`cafe`, `library`, `tower`, `apartment`, `house`, `shop`, `civic`); without it the style comes
  from the place or id keywords as today. The server loader ignores the field.
- **Indoor agents (builder's call)**: indoor buildings keep a glass ground floor; when a selected
  agent is inside, that building fades to 25% opacity so the agent is visible.
- **Picking (builder's call)**: each agent has an invisible capsule hit target (not drawn) for
  click-to-follow; buildings and props are not clickable.
- **Measuring (builder's call)**: fps is measured on the owner's PC in the browser pane with the
  window in view, using the HUD; draw calls/triangles come from `renderer.info`. `appearanceFor`
  and `buildLayout` may change (only the web app uses them).

## 6. Testing

- Unit tests (vitest): camera framing maths, quality controller decisions, kit assembly from
  `city.json` (instance counts, no overlap with streets), character instance attribute packing,
  palette per agent.
- Budget check: a dev-only page script logs `renderer.info` draw calls and triangles with the
  repo city and 50 fake agents; must be within §3. Recorded in the ledger with an fps reading
  from the owner's PC.
- Visual check in the browser: screenshots at Low and High.

## 7. Decided vs. left to the builder

Decided: everything above. Left to the builder: exact kit piece shapes and proportions within the
style, cloud animation, outline thickness, the tree and building variety.

## 8. Done

- The city looks anime (cel shading, outlines, pastel palette, painted-style sky) in a 2.5D view.
- 60 fps with 20 agents on the owner's PC at Medium or better; ≥ 30 fps with 50 agents at Low.
- All existing builder features still work; tests and CI green.
