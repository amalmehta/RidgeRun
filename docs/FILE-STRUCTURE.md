# What's where

```
index.html            the page
src/
  main.js             starts the app; ride, controls, settings
  fetched.js          data that was asked for early, or a fresh download
  load.js             downloads the data, far ground first
  unpack.js           unpacks elevation and trees
  unpack-worker.js    does that off the main thread
  scene.js            ground, lake, sky and haze on the graphics card
  lake.js             the lake's colour: gusts, glitter, shallows, cloud shadows
  day.js              a day that passes: the sun's path and the light at any minute
  horizon.js          how high the hills stand toward the sun, for shadows that sweep
  horizon-worker.js   does that off the main thread
  forest.js           where trees stand; shade and sight lines
  cover.js            the forest beyond the lidar, from the tree-cover map
  piste.js            where the runs are groomed
  town-data.js        unpacks South Lake Tahoe's buildings and roads
  town.js             draws them
  lodge.js            the buildings beside the run, as timber lodges
  lifts.js            chairlifts: towers, ropes, moving chairs, stations
  skiers.js           other people skiing, clear of the ride
  people.js           what skiers, snowboarders and guests look like
  cloth.js            one-piece jackets and trousers round a body
  runs.js             which mapped runs can be ridden
  gates.js            the timed slalom course and its clock
  medals.js           times to beat, the automatic skier, and the course of the day
  rivals.js           computer racers
  ghost.js            your best run, kept and raced again
  share.js            a run packed into a link, and read back
  jumps.js            the park's jumps and ramps, added to the ground; where its rails stand
  park.js             their dye lines and flags
  tricks.js           names and scores each landing
  cup.js              three races with points
  watch.js            the camera behind you, and filming a replay
  you.js              yourself from outside, and the ghost
  free.js             skiing it yourself: slope, grip, air, collisions, falls
  lean.js             steering by tilting a phone or with a controller
  marks.js            fresh tracks, snow spray, your own skis
  snow.js             where it is packed, deep or icy, and wears
  moguls.js           bumps on the steep black runs, and their shadows
  life.js             decks, signs, ski racks, guests, lift lines
  shadows.js          people's shadows, by the sun and by lamps
  groomer.js          the snow groomer, near sunset and at night
  wild.js             ravens, and snow blowing off the ridges
  painted.js          boxes and bars for lifts and people, and their paint
  night.js            moonlight, stars, lamps, your headlamp and the town's lights and glow
  blocked.js          how far a lamp's light gets before trees and walls
  weather.js          grey sky, falling snow, and snow blown along the ground
  clouds.js           piled-up clouds, fog and wind
  dome.js             the cloudy sky, painted a strip at a time
  foliage.js          branches, needles and the snow on them
  trees.js            draws trees: whole close by, as pictures further off
  terrain-data.js     height at any point
  lod.js              which squares of ground to draw
  path.js             clicked points to camera move; ski turns, pace, turn toward the lake
  sky.js              light-scattering physics
  tone.js             bright light to screen colours
  sound.js            wind, skis, thumps and gates, made as they play
  sharpness.js        pixels drawn, to stay smooth
  map.js              trail map: choosing runs, tracing and planning trips
  lessons.js          ski lessons: goals, and where each starts
  photo.js            the photo mode's free camera
  log.js              your day: runs, lifts, distance, top speed, where you went
  trip.js             finds a way from a start to a finish, by lifts and runs
  guide.js            names the peaks, lake, towns and lifts in view
  style.css
tools/
  build_terrain.py    USGS and OpenStreetMap to public/data
  build_places.py     names of peaks and towns to public/data
  build_trees.py      finds each tree in the lidar points
  build_lifts.py      lift towers and their heights to public/data
  build_town.py       buildings and roads to public/data
  build_cover.py      tree-cover map to public/data
  lidar_points.py     reads the lidar points
  bake_sky.js         sky colours for each time of day to public/data
  check_terrain.py    accuracy check against a separate service
  cog.py              partial reads of large elevation files
public/
  early.js            asks for the data before the program arrives
  icon.svg
  data/               what the browser downloads
test/                 run with npm test
docs/
```
