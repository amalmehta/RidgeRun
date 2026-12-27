# System design

Ridge Run is a web page that rebuilds a real ski run from lidar and moves a camera down it. There is no server: every file is static.

```mermaid
flowchart TD
  usgs[USGS lidar and 10 m elevation] --> build[tools/build_terrain.py]
  osm[OpenStreetMap runs and lifts] --> build
  build --> data[public/data]
  sun[Sun position] --> bake[tools/bake_sky.js] --> data
  data --> terrain[terrain-data.js: heights]
  terrain --> scene[scene.js: ground, lake, sky]
  terrain --> path[path.js: camera move]
  map[map.js: clicked points] --> path
  path --> main[main.js: ride and controls] --> scene
```

## Parts

| Part | Job |
| --- | --- |
| `tools/cog.py` | Reads only the needed squares of a large USGS file over HTTP |
| `tools/build_terrain.py` | Crops, reprojects and packs elevation; finds the lake; bakes shadow and sky openness |
| `tools/bake_sky.js` | Works out the sky's colour for the fixed sun |
| `tools/check_terrain.py` | Compares shipped heights with a separate USGS service |
| `src/terrain-data.js` | Unpacks the files; answers "how high is the ground here?" |
| `src/lod.js` | Picks which squares of ground to draw, and how finely |
| `src/path.js` | Clicked points to a smooth camera move, with the turn toward the lake |
| `src/sky.js` | Light-scattering physics for the sky, haze and soft light |
| `src/scene.js` | Everything drawn on the graphics card |
| `src/sharpness.js` | Lowers or restores the pixel count to stay smooth |
| `src/map.js` | The trail map and path tracing |
| `src/main.js` | Page controls, settings and the frame loop |

`lod.js`, `path.js` and `sky.js` know nothing about Three.js or the page, so they are tested directly in Node.

## From a grid of heights to a slope you can see

1. The lidar is a grid: one height per square metre.
2. The graphics card gets a flat sheet of triangles and lifts each corner to the height stored beneath it.
3. For every pixel, the slope at that spot is read from a second texture. The slope gives the direction the snow faces.
4. Brightness is how squarely that direction meets the sun, times whether the sun is visible there, plus soft light from the sky.

Step 3 uses the full 1 m detail even where the triangles are coarse, which is why distant snow still looks shaped.

## Keeping the camera on the run

1. A centripetal Catmull–Rom curve passes through every clicked point on the flat map.
2. The curve is resampled every metre, and the snow height is looked up at each.
3. That height is smoothed over about 5 m, the way legs absorb bumps, and eye height (1.7 m) is added.
4. Wherever a bump would bring the snow too close, the camera is lifted.

The turn toward the lake is worked out along the whole path when it loads. From a point every 20 m, 90 sight lines are marched across the terrain to see where water is visible. The camera turns up to 35° that way, and not at all if the lake is behind.

## Data

| Tier | Spacing | Covers | Source |
| --- | --- | --- | --- |
| near | 1 m | 2.5 × 2.1 km around the run | USGS 3DEP 1 m lidar, CA_SierraNevada_B22 |
| mid | 8 m | 12 × 12 km | USGS 3DEP 1/3 arc-second |
| far | 40 m | 84 × 76 km | The same, reduced |

Finer tiers fade into coarser ones over their last 80 m and 400 m. Heights are stored as misses from a flat-plane guess and gzipped. Positions are NAD83 / UTM zone 11N metres from a fixed origin.

A traced path and the settings live in `localStorage`. Nothing else is kept.

## Decisions

| Chosen | Passed over | Why |
| --- | --- | --- |
| Three.js with WebGPU, WebGL 2 as fallback | Native Metal | Faster to change, and a link can be shared |
| CDLOD (Strugar, 2009) | One big mesh | 5 million lidar points is too many triangles; this draws detail only near the camera |
| Slopes in a texture | Normals per vertex | Full detail at any distance, and slopes average correctly when shrunk |
| Shadows baked ahead of time | Live shadow maps | The sun never moves, and baked shadows reach 15 km without artefacts |
| Sky from scattering physics | A gradient or photo | The haze and the blue in shadows come from the same calculation, so they agree |
| Lake floor sloping down under a flat plane | A drawn shoreline | The real shoreline falls out of the terrain |
| Elevation profile as the scrubber | A plain progress bar | It shows the shape of the run and where you are on it |

The one non-obvious idea is the gaze that knows where the lake is. The obvious version points the camera straight ahead, which looks away from the lake for most of the first 900 m.

**Look.** Lettering (Overpass, drawn from US highway signs), the blue square and the thin inner border come from American trail signs. The map follows printed trail maps: relief lit from the north-west, green, blue and black runs, dashed lifts. Passed over: a dark glass panel with glowing controls.

**Whose work set the bar.** Filip Strugar for level of detail, Eric Bruneton for skies, Inigo Quilez for making terrain read as a place.

## Measured, worked out, invented

- **Measured:** heights, shoreline, lake level, sun position.
- **Approximate:** sky and haze, snow and water reflectance, air refraction (a 15% larger Earth). Exposure is set by eye.
- **Invented:** snow grain and sparkle. The haze is a third of the standard amount, for a clear winter day.

## Tested and measured

- `npm test`: path, level of detail (including cracks between squares), sky, unpacking, sharpness, and the real ride.
- On the real run: eye 1.33 to 2.08 m above the snow, at most 2.86 m from the mapped line, 156 s from top to bottom.
- Heights: 0.054 m RMS from USGS's point service at 24 points.
- Download: 11.1 MB.
- Drawing time per frame at 1536 × 864 on a Radeon Pro 5300M: 8.3 ms at 0.75 pixel density, 11.4 ms at 1.25, 17.9 ms at 2. Timed one frame at a time with the window hidden and the Mac busy, so it is an estimate; 60 fps allows 16.7 ms.

**Known limits.** Frame rate on screen has not been measured. Safari has not been tried. The mapped line may be a few metres off the real run.

## Privacy and security

There are no accounts, no personal data, no analytics and no third-party requests. The page's security policy allows only its own files. Saved paths are checked before use, since anything can be put in `localStorage`. The feedback link opens GitHub, where a person chooses what to send.

## Later steps, and what they would change

- **Trees, moguls, groomer lines:** drawn on top of `groundHeight`; moguls also change it, in both `terrain-data.js` and `scene.js`.
- **Carving physics:** replaces `Ride` in `path.js`. The physics can use `heightAt` directly.
- **Other times of day:** needs shadows and sky rebaked, or live shadows.
- **More runs:** the near tier would need to be split into tiles once it passes about 3 × 3 km.
