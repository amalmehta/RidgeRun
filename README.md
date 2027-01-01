# Ridge Run

Glide down Ridge Run at Heavenly, Lake Tahoe, on ground rebuilt from real lidar, in your browser.

**[Ride it](https://amalmehta.com/RidgeRun/)**

![The view from Ridge Run over Lake Tahoe](docs/images/ride.jpg)

You swing down the run in linked turns, faster where it is steep, and turn gently toward the lake whenever it is in sight. Chairlifts turn overhead, and other people are out skiing. One switch picks what to do: **Ride**, **Ski**, **Race** or **Park**. **Ski** hands you the skis, or a snowboard if you pick one: steer, brake and pick your own line with the arrow keys, a game controller, one finger on a phone, or by tilting it. Settings has a steady glide instead, falling snow, drifting clouds with fog and wind, morning, sunset and moonlight, or a whole day that passes as you ride, and wind and ski sounds. The groomed snow is packed and quick, with ice on the steep parts; beside it lies deep powder that slows you, sprays high and keeps your trenches. The steep black runs beside it have moguls. **Race** puts a slalom course down the run, with bronze, silver and gold times to beat, and your best go comes back as a see-through skier. You can also race five computer skiers and snowboarders, at three levels, or take them on in a cup of three races. **Park** takes you to a line of jumps, boxes and a rail, for spins, grabs, slides and combos. At night you wear a headlamp, and trees and walls stop its light. The eye button watches from behind. Five short **lessons** teach turning, stopping, powder, ice and a first jump. The camera button stops everything, so you can fly round, change the light and weather, and save a photo. At the bottom, a card lets you go again, replay your run from beside the slope, ride a chairlift back up, or copy a link that lets a friend race you. The map (M) lists 24 runs to ride, from Maggie's to Pinnacles, along with your best times and a course of the day that is the same for everyone. Press N to name the peaks, towns, lifts and lake in view. Drag to look around, or click out your own path on the map, or plan a trip: pick a start and a finish, and it finds the lifts and runs between them, no harder than you like. **Your day** on the map adds up your runs, lifts, distance and top speed, draws where you went, and saves it as a picture. On a phone, drag and tap instead.

![Skiing it yourself, with the lake ahead](docs/images/steer.jpg)

![Racing the ghost of an earlier run](docs/images/ghost.jpg)

![Spinning off one of the jumps](docs/images/jumps.jpg)

![Seen from behind, in a turn](docs/images/outside.jpg)

![Up close, in a turn](docs/images/people.jpg)

![The card at the bottom of a race](docs/images/card.jpg)

![Riding a chairlift back up](docs/images/chair.jpg)

![Guests on a lodge's deck](docs/images/deck.jpg)

![A groomer at work near sunset](docs/images/groomer.jpg)

![The same place at 16:50, with long shadows across the groomed snow](docs/images/sunset.jpg)

![Another skier ahead, with the Canyon Express lift and the lake behind](docs/images/lift.jpg)

![A trip planned on the map, with a lift and a run](docs/images/trip.jpg)

![Clouds piling up near sunset](docs/images/heaps.jpg)

![Dusk on a day that passes, with the town's lamps coming on](docs/images/dusk.jpg)

![A day on the mountain, as saved from the map](docs/images/day.jpg)

![Taking a photo, with the time moved to dusk](docs/images/photo.jpg)

![Lessons, on a phone](docs/images/lessons.jpg)

![Night, with South Lake Tahoe lit below](docs/images/night.jpg)

![By headlamp, with the town below](docs/images/headlamp.jpg)

![On a snowboard, in a turn](docs/images/board.jpg)

![Across the rail in the park](docs/images/rail.jpg)

![Racing a crowd](docs/images/crowd.jpg)

![The same slope while it snows](docs/images/snow.jpg)

![Above the fog, with clouds shading the slopes](docs/images/fog.jpg)

![Lodges by lamplight](docs/images/lamps.jpg)

![The trail map, with Ridge Run in blue](docs/images/map.jpg)

**Real:** the ground (USGS lidar, one height per metre near the run), the peaks, the shoreline, the February sun at each time of day, where each of the 133,000 trees nearest the run stands, how tall it is and how wide, and where the lift towers stand.
**Approximate:** sky colour, haze and shadows, and the forest beyond 500 m from the run, which follows a map of tree cover rather than single trees.
**Invented:** the snow's surface (groomer lines, ski tracks, drifts, grain and sparkle), where the powder and ice lie and how they ski, the kind and shape of each tree and the snow on it, the ride's turns and changes of speed, the sounds, the snow, clouds, fog and wind, the lake's ripples, how fast a day passes, what passes a lesson, the moon, the stars, which lights are on and how far they reach, how a snowboard handles, the moguls, the park, the timed gates, the computer racers, how snow settles, snow blowing off the ridges, the ravens, the groomer, everyone on the mountain, the decks and signs, and the look of the lodges and lifts. The town's buildings are plain boxes: their outlines are mapped, and the hotels at Stateline have measured heights, but most other heights are guesses. Skiing it yourself uses real slopes and gravity, with grip and drag set by feel.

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

Elevation and trees: U.S. Geological Survey, 3D Elevation Program (public domain). Distant forest: USDA Forest Service tree canopy cover, 2021, from the National Land Cover Database (public domain). Runs, lifts, buildings, roads and the names of peaks and towns: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. Lettering: Overpass, under the SIL Open Font License.
