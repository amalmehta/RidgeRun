# Ridge Run

Glide down Ridge Run at Heavenly, Lake Tahoe, on ground rebuilt from real lidar, in your browser.

**[Ride it](https://amalmehta.com/RidgeRun/)**

![The view from Ridge Run over Lake Tahoe](docs/images/ride.jpg)

You swing down the run in linked turns, faster where it is steep, and turn gently toward the lake whenever it is in sight. Chairlifts turn overhead, and other people are out skiing. Press **Ski it yourself** to take over: steer, brake and pick your own line with the arrow keys, or with one finger on a phone. Settings has a steady glide instead, falling snow, morning and sunset light, and wind and ski sounds. The steep black runs beside it have moguls. **Set timed gates** puts a slalom course down the run. Your best go comes back as a see-through skier to race. **See yourself** watches from behind, and at the bottom you can replay your run from beside the slope, or ride a chairlift back up. After a timed run, **Challenge a friend** copies a link that holds your run, for them to race. **Go to the jumps** takes you to four built jumps, for spins, grabs and points. The map (M) lists 24 runs to ride, from Maggie's to Pinnacles. Drag to look around, or click out your own path on the map. On a phone, drag and tap instead.

![Skiing it yourself, with the lake ahead](docs/images/steer.jpg)

![Racing the ghost of an earlier run](docs/images/ghost.jpg)

![Spinning off one of the jumps](docs/images/jumps.jpg)

![Seen from behind, in a turn above the lake](docs/images/outside.jpg)

![Riding Sky Express back up, with the lake behind](docs/images/chair.jpg)

![A skier in a tuck](docs/images/skiers.jpg)

![Guests on a lodge's deck, beside a lift station](docs/images/deck.jpg)

![A groomer at work near sunset](docs/images/groomer.jpg)

![The same place at 16:50, with long shadows across the groomed snow](docs/images/sunset.jpg)

![Another skier ahead, with the Canyon Express lift and the lake behind](docs/images/lift.jpg)

![The same slope while it snows](docs/images/snow.jpg)

![The trail map, with Ridge Run in blue](docs/images/map.jpg)

**Real:** the ground (USGS lidar, one height per metre near the run), the peaks, the shoreline, the February sun at each time of day, where each of the 133,000 trees nearest the run stands, how tall it is and how wide, and where the lift towers stand.
**Approximate:** sky colour, haze and shadows, and the forest beyond 500 m from the run, which follows a map of tree cover rather than single trees.
**Invented:** the snow's surface (groomer lines, ski tracks, drifts, grain and sparkle), the kind and shape of each tree and the snow on it, the ride's turns and changes of speed, the sounds, the snowy weather, the moguls, the jumps, the timed gates, how snow settles, snow blowing off the ridges, the ravens, the groomer, everyone on the mountain, the decks and signs, and the look of the lodges and lifts. The town's buildings are plain boxes: their outlines are mapped, and the hotels at Stateline have measured heights, but most other heights are guesses. Skiing it yourself uses real slopes and gravity, with grip and drag set by feel.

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

Elevation and trees: U.S. Geological Survey, 3D Elevation Program (public domain). Distant forest: USDA Forest Service tree canopy cover, 2021, from the National Land Cover Database (public domain). Runs, lifts, buildings and roads: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. Lettering: Overpass, under the SIL Open Font License.
