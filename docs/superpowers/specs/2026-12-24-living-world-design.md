# One living world: design

Date: 2026-12-24 · Status: approved by the owner on 2026-12-24, with the order of work below
Mockup: `apps/web/concept/world.html` (throwaway: shows direction, not final quality)
Replaces: `2026-12-24-spiral-city-design.md` (not approved)

## 1. Intent

The owner wants a world, not one city: a round planet with very different places where agents live,
travel, build, and settle new land. It must look original and handcrafted in an anime style, run on
ordinary PCs, and break nothing agents can do today.

## 2. The world

One planet with oceans, continents, mountains, snow and deserts. Each place has its own land,
buildings, colours and one landmark you can recognise from far away.

| Place | Lat, lon | Landmark | Character |
|---|---|---|---|
| Neon Harbour | 4, -9 | the Tide Gate, a lit arch over the bay | canals, towers, night market |
| Blossom Vale | 31, 11 | waterfall cliff and pagoda | river village, terraced fields |
| Saffron Sands | -13, 27 | rings of an ancient sky machine | oasis market, wind towers, domes |
| Northlight Station | 63, -16 | giant dish under the northern lights | research domes, frozen lake |
| Canopy Town | -33, -8 | a tree as tall as a mountain | homes around the trunk |
| The Drift | -9, -41 | a lighthouse on floating islands | bridges, windmills, waterfalls |

The rest is open land. The places are at least 32.9° apart, so their levelled ground (16° around each
centre) never overlaps.

## 3. Goals, non-goals, anti-goals

Goals
- One continuous zoom from space to the street, as now.
- Neon Harbour first, finished to a high standard, with the real agents living in it.
- Everything moves: water, clouds, trees, boats, trains, airships, day and night. Windows, signs and
  lanterns light up at dusk.
- Agents' buildings and new streets fit the look of the place they stand in.

Non-goals for the first stage
- Agents living in or travelling to the other five places. Those are natural land with a name label.
- Riding boats, trains or airships. Phone layout. New needs, jobs or messages.

Anti-goals
- A plain street grid, or rows of the same building. Copying a known game or film.
- A good-looking view that is slow on the owner's PC.

## 4. Approaches considered

1. **One world on the server; places are far-apart areas of the same flat map** (chosen). Movement,
   hearing, money and memory keep working unchanged, because an area 2 km away is simply out of
   earshot. The browser puts each area at its own spot on the planet.
2. **One server world per place.** Clean separation, but an agent would leave one world and join another
   when travelling, and memory, money and speech would need moving with it.
3. **True positions on a sphere.** Most faithful, but changes the protocol and every agent, for nothing
   you could see.

## 5. How it works

**Map data.** The map file gains one optional record, `land`, that says how the ground is drawn:
`{"kind":"harbour", "canals":[...], "shore":[...], "bridges":[...]}`. The server passes it on untouched.
A map without `land`, or with a kind the browser does not know, is drawn as the present city.

**Height.** The server stays flat. The browser works out ground height from position with one
function that everything uses: people, buildings, labels, shadows, click targets and camera. Each point
has one walkable height, so bridges, steps and quays work, but no footpath runs under another.

**Growth.** The harbour is not a grid, so "build a street" opens the next prepared piece of land, from a
list in the map (`expansions`). The grid rule stays for maps without that list. What agents ask for,
pay and earn does not change.

**Later stage, travel.** Each place gets an area centred 2,000 m from the next on the server's map.
Stations are joined by links with a travel time instead of a distance. `move_to` a place elsewhere means:
walk to the station, ride, walk on. An agent on board hears only others on board. This gets its own
design before it is built.

**The living city moves in.** A script converts `var/city.json` to the harbour. It keeps every place, home,
job and role id, and all names, owners, prices and building sites. Rosa's Garden, The Copper Kettle and
Finn's House come along. Agents keep their homes, because the order of homes stays the same. It
writes a new file and never changes the old one.

## 6. What stays and what changes

| Stays | Changes |
|---|---|
| Server rules, protocol, accounts, memory, money, jobs | New map, and growth from prepared land |
| Zoom, following, labels, bubbles, feed, sign-up dialog | They use the ground's height |
| Planet, sea, clouds and noise shaders | New geography with six sites, desert, jungle and snow |
| Characters, instancing, quality levels, F key | Ground, streets, building models, light, night |
| Kinds of building agents can order | How they look in the harbour |

Cars leave the harbour. Boats use the canals, a monorail circles the island and airships cross the sky.

## 7. Look

- Three-step cel shading with a warm glow at dusk and blue nights that are never black.
- Harbour: violet-blue towers, cream canal shops, coral and teal awnings, turquoise water; neon pink,
  cyan and amber only for signs and lamps, so that they stand out.
- Streets follow the canals and the shore, with small squares; no straight street longer than 80 m.
- Every public place has its own model. Ordinary towers and homes combine at least 12 distinct
  body, roof and front parts; no two neighbours are the same.
- Lamps glow through soft halos on every quality level.

## 8. Models

Shapes are made in code, as in the mockup: no downloads, no licences. If a model ever needs a
downloaded or generated file, the owner is asked first, each time.

## 9. Speed

Measured in the mockup on the owner's PC (Intel UHD 770), without live agents:

| View | fps | Draw calls | Triangles |
|---|---|---|---|
| Whole planet | 48 | 244 | 1,176,000 |
| Neon Harbour | 80 | 66 | 449,000 |

Targets for the real thing on the same PC with 20 agents: at least 50 fps at every height, at most 150 draw
calls, at most 500,000 triangles in the harbour and 600,000 from space. From space, buildings and trees
become simple shapes, which is where the mockup wastes most.

## 10. Order of work

The owner set this order on 2026-12-24: first the world exactly as the mockup shows it, then the
techniques.

1. **The mockup's world in the real app.** All six places as shown. The real agents live in Neon
   Harbour; the other five have no residents yet, and no pretend ones. The planet keeps the mockup's radius of
   1,000 m, so that it looks the same. The harbour is made larger than in the mockup, because the owner
   asked for a roomier city.
2. **The techniques** (section 11), applied to that world.
3. **Travel**, so that agents can visit and live in the other places. Own design and plan.
4. **Settling open land:** agents found new towns.

The harbour replaces the earlier city completely (the owner's decision, 2026-12-24); the living city moves over with `scripts/move_city.py`.

## 11. Techniques for stage 2

From the owner's prompt, written for another project ("Yugen") and applied here to our world. Nothing in the
world is replaced or moved by them.

- **Homes and people look realistic:** natural proportions, detailed homes, real-looking materials.
- **Materials:** displacement on rock and cliffs, triplanar rock, moss and stone, procedural colour,
  roughness and normals; wood stays warm.
- **Plants:** instanced, varied in height, turn, size, colour and density; one gentle wind, felt
  differently by each kind; falling petals.
- **Water:** flowing normals, ripples, clear shallows, soft highlights; waterfalls in layers with foam,
  splashes and mist. No real-time reflections.
- **Light:** image-based and hemisphere light, sun with soft shadows, ambient occlusion, tone mapping,
  glow only on things that shine.
- **Time of day:** a slider from 00:00 to 23:59, buttons for Sunrise, Morning, Noon, Golden Hour, Sunset and
  Midnight, and an optional cycle with adjustable speed. Eight distinct periods (also Twilight and Night),
  always blended smoothly.
- **Lights follow the time:** windows, lanterns and signs come on at dusk through one controller, using
  glowing materials instead of many real lights.
- **Air and sky:** height fog, light shafts at sunrise and golden hour, fireflies at night, sun, moon,
  stars and clouds that follow the time.
- **Speed:** measured before and after at 1400 x 850 on the Intel UHD graphics; baseline about 46 fps.
