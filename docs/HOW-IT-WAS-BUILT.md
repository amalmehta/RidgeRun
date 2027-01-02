<!-- ProjectForge explainer at c7f2fe5 -->
# How Ridge Run was built

Ridge Run is a web page that moves a camera down a real ski run at Heavenly, Lake Tahoe. It is for anyone curious what a run looks like when rebuilt from survey data. One idea makes it work: the ground is a grid of measured heights, and everything else (the slope you see, the path you follow, where the lake shows) is worked out by asking that grid questions.

## Build history

```mermaid
flowchart TD
  A[Spec: a scene to move through, visuals first] --> B[Data check: lidar covers the run]
  B --> C[Decisions: plain snow with grain, lean toward the lake]
  C --> D[27 Dec 2026: first working version]
  D --> E[27 Dec 2026: faster drawing, height check corrected]
  E --> F[27 Dec 2026: smoother shoreline, map fixes, docs]
  F --> G[27 Dec 2026: the real forest, from lidar points]
  G --> H[27 Dec 2026: forest out to the lakeshore]
  H --> I[28 Dec 2026: groomed snow, kinds of tree, the town, steadier frames]
  I --> J[28 Dec 2026: skied ride, lodges, times of day, sound]
  J --> K[28 Dec 2026: chairlifts, other skiers, snowfall, phones]
  K --> L[28 Dec 2026: skiing it yourself, tracks, moguls, decks and lift lines]
  L --> N[28 Dec 2026: any run, timed gates, falls, livelier people, settling snow]
  N --> O[29 Dec 2026: ghosts, chairlift rides, replays, jumps, race links]
  O --> Q[29 Dec 2026: one switch, one-piece clothes, tilt and controllers, sooner start]
  Q --> R[29 Dec 2026: fuller trees, powder and ice, medals, course of the day]
  R --> S[30 Dec 2026: worn snow, snowboard, night]
  S --> T[30 Dec 2026: smaller download, headlamp, park, computer racers]
  T --> U[31 Dec 2026: sooner start, a cup, moving weather, lamp shadows]
```

- **Spec.** Asked for Heavenly's Ridge Run from USGS lidar, with a midday sky, the lake, far peaks and a camera on a traced path. No trees, moguls, physics or sound.
- **Data check.** The lidar covers the whole run. A line-of-sight test showed the camera would face away from the lake for most of the first 900 m.
- **Decisions.** Snow stays plain white with a faint invented grain. The camera turns up to 35° toward the lake when it is in sight.
- **First version.** Ground, lake, sky, ride and map all working.
- **Faster drawing.** Frame time at 1536 × 864 fell from 20.2 to 11.4 ms by reading only the terrain tiers in view. The height check had been asking in the wrong map datum, about 1.5 m off.
- **Fixes.** The shoreline lost its stair-steps, and the map frames the whole run.
- **Forest.** 132,633 trees found in the lidar points, each at its measured place and height. The turn toward the lake now waits for a gap in the trees.
- **Lakeshore.** Beyond the lidar, forest follows a national tree-cover map: planted trees for 1.8 km, then coloured ground to the horizon.
- **Finer detail.** Groomer lines and ski tracks follow the mapped runs, trees come in four kinds, and South Lake Tahoe has its buildings and roads. The hotel towers' heights come from the lidar.
- **Skiing it.** The ride swings through turns and follows the slope's steepness, with wind and ski sounds made from noise. Buildings by the run became lodges, and morning and near-sunset light joined midday.
- **Company, weather, phones.** Four chairlifts run on their mapped towers, 44 invented skiers keep clear of the ride, and it can snow. The page gained touch controls and was tried in Safari on a simulated iPhone.
- **Taking over.** You can steer, with speed worked out from the slope. Skis leave tracks and throw snow, black runs have invented moguls, and lodges and lifts have people at them.
- **Something to aim for.** Any of 24 runs can be ridden, with a timed slalom course down it. Hard hits mean a fall. People got better shapes, clothes and ways of skiing, and snow settles while it falls.
- **Racing and jumping.** Your best run comes back as a ghost, a link lets a friend race it, and four jumps score spins and grabs. You can ride a lift up and watch yourself.
- **Calmer and closer.** One switch and one card replaced a row of buttons. Clothes became single folded pieces that flap. You can steer by tilting a phone or with a controller.
- **Snow with character.** Trees got real branches, and pictures of themselves further off. Snow became packed, deep or icy underfoot. An automatic skier sets medal times, and each day has its own course. Browsers without WebGPU got a shorter way to draw.
- **Night, a board, worn snow.** Tracks became trenches in powder and scrapes on the hard. You can ride a snowboard, or go out by moonlight with the town lit below. The page now gets the graphics card ready while the data downloads.
- **Glow, a park, a crowd.** The download is a fifth smaller. A headlamp lights the night and lamps cast shadows. The jumps grew into a park with boxes, a rail, named grabs and combos. Five computer racers can line up beside you.
- **A cup, moving weather, honest lamps.** The ride no longer waits for the trees. Racers have names, three levels and a cup. Clouds shade the slopes and fog lies across the run. Trees and walls stop lamp light. The page had been showing through the edges of the trees; it no longer does.
- **A whole day.** The light can move from morning to night as you ride, with lamps coming on. The lake got gusts, shallows and cloud shadows. The map adds up your day and saves it as a picture.
- **Sweeping shadows, photos, lessons.** Hill shadows now creep across the slopes, worked out in the browser. Everything can be stopped for a photo from anywhere nearby. Five lessons teach the controls.

## Code map

```mermaid
flowchart TD
  T[Terrain tools] --> D[Packed data]
  D --> H[Height lookup]
  H --> S[Scene]
  H --> P[Camera path]
  M[Trail map] --> P
  H --> F[Steering]
  F --> S
  P --> S
```

| Part | File | What it does |
| --- | --- | --- |
| Terrain tools | `tools/build_terrain.py` | Crops and packs elevation; bakes shadows |
| Sky | `src/sky.js`, `tools/bake_sky.js` | Works out sky and haze colours |
| Height lookup | `src/terrain-data.js` | Height of the snow at any point |
| Tree finder | `tools/build_trees.py`, `tools/lidar_points.py` | Finds each tree in the lidar points |
| Forest | `src/forest.js`, `src/cover.js`, `src/foliage.js`, `src/trees.js` | Shade, sight lines and drawing |
| Groomed snow | `src/piste.js` | Distance along and across each groomed run |
| Town | `src/town.js`, `tools/build_town.py` | Buildings and roads |
| Lodges | `src/lodge.js` | The buildings by the run, and their shadows |
| Lifts | `src/lifts.js`, `tools/build_lifts.py` | Towers, ropes, moving chairs and stations |
| Skiers | `src/skiers.js`, `src/people.js`, `src/cloth.js` | Other people, on routes that miss the ride, and how they and their clothes look |
| Runs | `src/runs.js` | Which mapped runs can be ridden |
| Timed gates | `src/gates.js` | The course, its clock and its poles |
| Steering | `src/free.js` | Slope, grip, air, collisions and falls |
| Tilt and controllers | `src/lean.js` | Phone angles, sticks and buttons to steering; the buzz on landing |
| Skis | `src/marks.js` | Fresh tracks, spray and your own skis |
| Loading | `src/load.js`, `src/unpack.js` | Far ground first, unpacked and planted with trees off the main thread |
| Ghost | `src/ghost.js` | Your best run, kept and raced again |
| Race link | `src/share.js` | Your run packed into an address |
| The park | `src/jumps.js`, `src/park.js`, `src/tricks.js` | Jumps, boxes and rails, and scores |
| Computer racers | `src/rivals.js`, `src/medals.js` | Who they are, how they steer, and your place |

| Shadows of people | `src/shadows.js` | Drawn from how each one stands |
| Life | `src/wild.js`, `src/groomer.js` | Ravens, blowing snow, the groomer |
| Outside view | `src/watch.js`, `src/you.js` | The camera behind you, replays, and how you look |
| Moguls | `src/moguls.js` | Bumps added to the height grid |
| Decks and queues | `src/life.js` | Decks, signs, racks and people standing about |
| Weather | `src/weather.js`, `src/clouds.js`, `src/dome.js` | Snowfall; clouds, fog and wind |
| Lamp shadows | `src/blocked.js` | How far each lamp's light gets |
| The cup | `src/cup.js` | Points over three races |
| Sound | `src/sound.js` | Wind and skis from filtered noise |
| Level of detail | `src/lod.js` | Chooses which squares of ground to draw |
| Camera path | `src/path.js` | Clicks to a smooth ride |
| Trail map | `src/map.js` | Draws the map; handles tracing |
| Scene | `src/scene.js` | Draws ground, lake and sky |
| Page | `src/main.js` | Ride, controls and settings |

## Concepts

```mermaid
flowchart TD
  G[Grid of heights] --> N[Slope and light]
  G --> L[Level of detail]
  G --> C[Curve plus height]
  G --> V[Line of sight]
  A[Scattered sunlight] --> N
```

- **Slope and light** (`src/scene.js`). Snow is bright where it squarely faces the sun and dimmer where it tilts away. The tilt comes from the height difference between neighbouring grid points.
- **Level of detail** (`src/lod.js`). Ground is drawn in squares, each twice the size of the last as they get further away. Corners slide between sizes as you approach, so nothing pops or cracks.
- **Curve plus height** (`src/path.js`). The path is a flat curve through your clicks. The height comes from the grid, smoothed, plus 1.7 m.
- **Line of sight** (`src/path.js`). March outward from the eye and remember the steepest ground so far. If the water is steeper than that, you can see it.
- **A way across the mountain** (`src/trip.js`). Runs become dots 12 m apart, joined downhill; lifts join bottom to top. The quickest chain of dots from start to finish is your trip.
- **What is in view** (`src/guide.js`). Follow the straight line from your eye to a mountain's top. If nothing on the way stands above it, the mountain can be seen, so it gets its name.
- **Scattered sunlight** (`src/sky.js`). Air scatters blue light more than red. The same rule colours the sky, the distant haze and the light in shadows.

## One click, traced

You press M, choose **Trace a new path**, and click on the map.

1. `src/map.js`, `listen`: the pointer lifts without dragging, so `toGround` turns the pixel into metres east and south, and the point is added.
2. `src/main.js`, `describe`: with two or more points, a draft `RidePath` gives the length and drop shown under the map.
3. `src/path.js`, `curveThrough`: when you press **Start from the top**, a smooth curve is drawn through every click.
4. `src/path.js`, `resample` and the `RidePath` constructor: the curve becomes one point per metre, each with snow height, eye height, heading, slope and lean.
5. `src/path.js`, `lakeFinder`: every 20 m, 90 sight lines look for water between the trees and set the turn toward the lake.
6. `src/main.js`, `frame`: each frame moves the ride forward and asks the path where the camera is.
7. `src/lod.js`, `select`, then `src/scene.js`, `render`: squares of ground are chosen around that spot and drawn.
