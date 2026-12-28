# Ridge Run

Glide down Ridge Run at Heavenly, Lake Tahoe, on ground rebuilt from real lidar, in your browser.

**[Ride it](https://amalmehta.com/RidgeRun/)**

![The view from Ridge Run over Lake Tahoe](docs/images/ride.jpg)

The camera follows the run and turns gently toward the lake whenever the lake is in sight. Drag to look around, or press M to click out your own path on the map.

![The trail map, with Ridge Run in blue](docs/images/map.jpg)

**Real:** the ground (USGS lidar, one height per metre near the run), the peaks, the shoreline, the midday February sun, and where each of the 133,000 trees nearest the run stands, how tall it is and how wide.
**Approximate:** sky colour, haze and shadows, and the forest beyond 500 m from the run, which follows a map of tree cover rather than single trees.
**Invented:** the snow's fine grain and sparkle, and the shape of each tree and the snow on it. There are no moguls or groomer lines yet.

Shipped heights differ from USGS's own point service by 0.05 m (RMS) at 24 points along the run.

## Run it

```bash
npm install && npm run dev
```

It needs a browser with WebGPU, such as a recent Chrome, Edge or Safari, and falls back to WebGL 2.

- [Setup and controls](docs/INSTRUCTIONS.md)
- [System design](docs/SYSTEM-DESIGN.md)
- [What's where](docs/FILE-STRUCTURE.md)
- [Graphics log](docs/VIZ-LOG.md)

## How it was built

[The full story, with one real input traced through the code](docs/HOW-IT-WAS-BUILT.md).

## Sources

Elevation and trees: U.S. Geological Survey, 3D Elevation Program (public domain). Distant forest: USDA Forest Service tree canopy cover, 2021, from the National Land Cover Database (public domain). Runs and lifts: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. Lettering: Overpass, under the SIL Open Font License.
