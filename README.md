# Ember Wash

![Two campers in folding chairs either side of a small campfire at night, the dog sitting beyond the flames, the dark line of a desert range with a saguaro on it behind them, and the Milky Way's core rising over the range among thousands of stars, red Antares to its right](media/milkyway.jpg)

A desert campfire built from kindling, made with [Daedala](https://github.com/metavert-io/daedala) and shown live in
three.js WebGPU. Two campers make camp on a sandy bench above a dry wash, in an invented upland desert of saguaros,
cholla and creosote. One builds a tinder bundle and a teepee of pencil-thick kindling; the other carries wood from the
pile. A match is struck and shielded, the fire is built up stick by stick, split by split, log by log, and burns through
fuel, air and heat piece by piece. The sun sets, the Earth's shadow rises in the east, night falls, and the Milky Way
stands over the south range while the campers roast hot dogs and the dog watches every move.

https://github.com/user-attachments/assets/44d41016-cc9f-4ce7-a301-2726b29ab02c

**See it live** at [demos.metavert.io/ember-wash](https://demos.metavert.io/ember-wash/), in a browser with WebGPU, and
more about it at [metavert.io/3dweb/ember-wash](https://metavert.io/3dweb/ember-wash).

**The evening** is a guided tour of about five minutes, time-lapsed between its beats and slow on the ones
that matter: the match, the first flames, a log going on, the Milky Way, the hot dogs, the late embers. **Explore** hands
you a free camera and the time of day, from the afternoon to the late embers, with the fire and the people where they are
at that moment. The timeline at the bottom jumps to any of the evening's events and fast-forwards at 4x, 16x or 60x.

## What is simulated

Made in the bakes:

| What | How |
|---|---|
| The basin and its ranges: fault blocks raised in strings of summits, over rock of uneven hardness, cut by rivers for four million years into ridges, gullies and bajadas | `heightfield`, `fieldwrangle` (the uplift), `streampower` (the stream-power law, sediment, creep and talus) |
| The camp's land: the bajada, the dry wash meandering past the camp between cut banks, the granite knolls, rain gullies feeding the wash; where water collects, where the rock is | `fieldwrangle`, `erode` |
| The plants: saguaro (ribs, areoles and spines, arms by age, corky feet, woodpecker holes), teddy-bear and chain-fruit cholla, prickly pear, ocotillo, barrel cactus, palo verde, mesquite, creosote bush and brittlebush; about 70,000 of them, placed by water, rock and competition between their roots (creosote's even spacing, wash trees along the gullies, young saguaros under nurse trees, cholla in colonies) | `desertplant`, `desertscatter`, `twig` and `bake` (the foliage atlas) |
| The fire: every piece of tinder, kindling, stick, split and log heated by radiation, the flames and the coals; drying, pyrolysis gas burning as flame where it meets air, char growing and glowing, coals burning through, pieces falling as what holds them burns away; heat release, flame height and colour, smoke and light over the evening, and the heat at any point (which browns the hot dogs) | `campfire` (`daedala/solvers/campfire`) |
| The campers: two people built from MakeHuman's CC0 base mesh, targets and system clothes (recoloured as our own garments), rigged and weighted; every move of the evening, picking, carrying, kneeling, placing, striking, shielding, blowing, sitting, roasting, performed by inverse kinematics against the fire lay and baked as keyframes | `daedala/character` (rig, IK, hands, task-level motion, clips, MakeHuman readers) |
| The dog: a body grown from shapes on its bones, its walk from the gait solver; it sits by the fire watching whoever is at work (its head following a working hand a little behind, turning to a sound in a quick bell-shaped turn and getting used to the kindling going on piece after piece), and trots over for a bite; in the tour's time-lapses its glances, blinks, ears, tail and panting keep to the time you see, not the story's | `daedala/character/dog`, `daedala/character/quadruped`, `daedala/solvers/body`, `daedala/solvers/gait` |
| The camp's own ground: a bench that rises and falls a few centimetres under the camp and up to 15 cm toward its edges, coppice mounds of sand caught round the shrubs (trailing downwind), shallow rills and crusted hollows, the bench rolling over toward the wash; level where the campers settled; the ring's floor dished and its sand banked round the stones | the camp's ground rules (`web/src/shared/camp.js`), set into the land by the land bake |
| The tent's rainfly pitched taut over the poles' arcs (pre-tension), draped over the inner tent, staked at its corners and guyed at its sides, breathing in the camp's breeze, its door rolled up | `cloth` (with `tension`), played back as a vertex animation (`vat`, normals at 16 bits) |
| The ring's granite stones; boulders and tors on the knolls, stones on the bench and cobbles in the wash (about 2,250, the far ones lightened) | `stone`, `reduce` |
| The chairs, cooler, lantern, water jug, roasting forks, hot dogs, buns and matches; the woodpile and the kindling heaps piece by piece | `generate` (the kit), `export` |

Live in the page:

| What | How |
|---|---|
| The sky by day, through twilight (the glow over the set sun, the Earth's shadow, the belt of Venus) to a moonless night | `daedala/nodes/sky`, `daedala/nodes/twilight` |
| Every star of the Yale Bright Star Catalogue where it stands at 32 degrees north on a late-summer evening, coloured by its B-V index and twinkling, with a fainter field and the Milky Way's glow, star clouds and dust lanes; constellation lines on request | `daedala/nodes/stars` |
| The flames as a ray-marched volume, the coals and the char glowing at their temperature, sparks and smoke rising in the breeze, the fire's flickering light and moving shadows | the fire's page module, from the `campfire` bake |
| The plants near the camera whole, with their spines; further off as instances, then as impostors; swaying in the breeze; light through leaves and spines | `daedala/desert`, `daedala/nodes/impostor` |
| The ground close up: packed desert stones standing in relief (a tile of angular, varnished stones marched through by the view ray and shadowed toward the sun or the fire), the silt's grain, wind ripples, crust in the hollows, litter under the shrubs, and the camp's own marks (boot prints along every walk of the evening, toes and knees where they crouch, the dog's paws and the hollow where it lay, the chairs' feet, a dragged log's furrow, ash blown downwind from the ring); further off the same stones' mean; pebbles, twigs and bark chips as meshes | the page (`web/src/desert`) |
| The tent's fabrics: ripstop, seams with their stitching and taping, the hem, the zips, the no-see-um mesh, the bathtub floor, stress creases, dust, light through the cloth; the props' materials: the water jug's plastic with the water inside, the chairs' weave and binding, the cooler's moulding, the lantern's frosted globe, the food under its film | the page (`web/src/desert`) |
| The sun through the air, the sky's light, the haze over the ranges, the ranges' own shadows at a low sun, and an exposure that meters the frame and adapts like an eye; the picture dithered before its 8 bits, so night's dark gradients fall off smoothly | the page, with `daedala/perf` for dynamic resolution |
| The tour's camera | `daedala/solvers/path` |

## Daedala features used

- **Ops in its scenes:** `heightfield`, `fieldwrangle`, `streampower`, `erode`, `desertplant`, `desertscatter`, `twig`,
  `bake`, `merge`, `campfire`, `stone`, `reduce`, `points`, `generate`, `export`, `cloth`, `vat`, `assert`.
- **Page nodes:** `daedala/nodes/sky`, `daedala/nodes/twilight`, `daedala/nodes/stars`, `daedala/nodes/impostor`,
  `daedala/nodes/vat`, `daedala/nodes/human`, `daedala/nodes/fur`, `daedala/nodes/ground`, `daedala/nodes/litter`,
  `daedala/nodes/sunshadow`.
- **Page modules:** `daedala/solvers/campfire`, `daedala/character/*`, `daedala/solvers/body`, `daedala/solvers/gait`,
  `daedala/solvers/path`, `daedala/desert`, `daedala/ground/relief`, `daedala/ground/marks`, `daedala/ground/stones`,
  `daedala/collide`, `daedala/perf`.

## Pictures

![Afternoon over the desert: a sandy bench dotted with creosote and saguaros, the small camp with its tent and chairs, and a long rugged range in haze to the south under a clear sky](media/afternoon.jpg)

The camp in the afternoon, the south range beyond.

![Golden hour looking west: saguaros and creosote standing against the low sun, their long shadows reaching across the sand](media/golden.jpg)

Golden hour, looking toward the sun.

![A camper kneeling at the ring of dark granite stones, bowed low over a teepee of thin sticks to blow on the tinder catching inside it, the chairs behind in low warm light](media/teepee.jpg)

The teepee, built by hand, and the tinder catching.

![Dusk looking east: the blue band of the Earth's shadow over a dark range, the pink belt of Venus above it, the two campers by the fire with a split for it, the lantern on the cooler and the dog watching](media/dusk.jpg)

Dusk: the Earth's shadow and the belt of Venus.

![Night by the fire: the two campers seated, roasting hot dogs on forks over the flames, the lantern on the cooler between them](media/hotdogs.jpg)

Hot dogs.

![The camp at night seen from the tent's door: the fire, the campers in their chairs, the dog and the lantern under the stars](media/tentview.jpg)

The camp from the tent.

![The same night sky with constellation lines drawn: the teapot of Sagittarius in the Milky Way's core and the hook of Scorpius with Antares](media/constellations.jpg)

The constellations, on request: Sagittarius and Scorpius over the south range.

## Run it

Requirements:

- Node 22.18 or newer;
- a GPU with WebGPU, for the bakes in Node and for the page (Chrome or Edge 113+, Safari 26+).

```sh
npm ci                            # Daedala comes from github:metavert-io/daedala
npm run daedala -- project trust  # Daedala runs a project's scenes and bakes only once you trust it
npm run bake:all                  # the desert, the props, the fire and the dog (about 4 minutes)
npm test                          # the scenes' 100 checks, and that no baked file is older than what it was baked from
npm run build                     # the page, into web/dist
npm run dev                       # http://127.0.0.1:5173
```

The campers' timeline (`web/public/data/actions.json`), the fire's gates (`fire/gates.json`), the camp's layout
(`camp.json`) and the campers' baked bodies and motion (`people/`, about 18 MB) are kept in the repository: they were
baked together, and the campers take a long bake and MakeHuman's assets to make again. `bake:all` makes the rest. The
bakes, in this order (times from one run from an empty cache):

| Bake | What it makes | Time | Writes |
|---|---|---|---|
| `npm run bake -- camp` | the ring's stones (camp.json is kept in the repository, and rewritten only if it changes) | 6 s | 1.7 MB |
| `npm run bake -- props` | the chairs, cooler, lantern, jug, forks, food, matches and tent; the rainfly's cloth run (12 s of breeze, draped over the inner tent) as a vertex animation | 27 s | 8.2 MB |
| `npm run bake -- land` | the ranges over four million years, the camp's land, the camp's ground, the ranges' horizons | 22 s | 10.0 MB |
| `npm run bake -- plants` | the foliage atlas and about 70,000 plants' places | 32 s | 3.4 MB |
| `npm run bake -- rocks` | a dozen granite stones and 2,250 places for them | 12 s | 0.5 MB |
| `npm run bake -- fire` | the whole evening's fire, piece by piece, its light and heat, the hot dogs' browning | 2.4 min | 6.4 MB |
| `npm run bake -- dog` | the dog's body and coat | 14 s | 6.6 MB |

- In all about 4 minutes and 37 MB in `web/public/data` (git-ignored but for the files above); Daedala's cache
  (`.daedala/`, about 230 MB) makes later bakes faster. The bakes download nothing besides the npm packages.
- `npm test` runs the scenes' 100 checks (the camp, the land, the plants, the rocks, the props and the tent, the fire, the
  campers' timeline and motion, the dog) and fails if any baked file is older than what it was baked from
  (`tools/check-data.mjs`): about 80 seconds after the bakes. `npm run build` builds the page into `web/dist`.
- To rebake the campers: `node tools/people/fetch-assets.mjs` fetches MakeHuman's CC0 assets into `local/` (about
  300 MB; it needs `git`, `curl` and `unzip`), then `npm run bake -- actions`, `npm run bake -- people` (it needs `cwebp`)
  and the fire again.
- To work against a Daedala checkout instead of the installed copy, set `DAEDALA_DIR=/path/to/daedala` for any of these.

In the page:

- **The evening:** the guided tour. Esc or a click on the scene leaves it.
- **Explore:** drag to look, W A S D to move, E and Q up and down, Shift faster, the wheel for speed.
- **The timeline** at the bottom: a tick for each event (from the campers' timeline, the fire's gates and the clock),
  previous and next (`[` and `]`), play and pause (K), speeds 1x 4x 16x 60x (1 to 4); click it to go anywhere.
- **The panel:** the time of day, captions, constellation lines.
- Address options: `?go=explore|tour`, `?t=` (story seconds; 0 is when the fire is begun), `?h=` (hour of the day),
  `?cam=x,y,z,tx,ty,tz`, `?shot` (no interface), `?layers=fire,people` (or `none`), `?noplants`, `?perf`, `?res=`
  (a fixed resolution scale), `?exp=` (a fixed exposure).

Tools (the browser ones need `npx playwright install chromium` once and the dev server running):

- `tools/shot.mjs <url> <out.png> [ms]`: a screenshot in headless Chromium.
- `tools/look.mjs <url> <dir> [name=t:x,y,z,tx,ty,tz ...]`: screenshots at story times and views.
- `tools/tourshots.mjs <url> <dir> --beats all`: a picture of each beat of the tour.
- `tools/perf.mjs <url>`: what a frame costs at the views that matter.
- `tools/fire/`, `tools/people/` and `tools/dog/`: the fire's, the campers' and the dog's bakes and their own tools;
  `web/fire-lab.html`, `web/people-lab.html`, `web/skin-lab.html` and `web/dog-lab.html` are their workbenches.
- The browser tools start Chromium with `--use-angle=metal`, which assumes macOS; `tools/people/film.mjs` also needs
  ImageMagick and ffmpeg.

## Credits

The campers are made from MakeHuman's CC0 assets, and the stars come from the Yale Bright Star Catalogue (public
domain). Everything else is made by the Daedala graphs in `scenes/` or drawn by the page's shaders: no photographs,
scans, recordings or downloaded models. The place, its ranges and its wash are invented. See [CREDITS.md](CREDITS.md).

## Licence

MIT, copyright Metavert LLC: see [LICENSE](LICENSE).

Made with Daedala and Claude Code.
