# What's where

```
index.html            the page
src/
  main.js             starts the app; ride, controls, settings
  scene.js            ground, lake, sky and haze on the graphics card
  forest.js           where trees stand; shade and sight lines
  cover.js            the forest beyond the lidar, from the tree-cover map
  piste.js            where the runs are groomed
  town.js             South Lake Tahoe's buildings and roads
  trees.js            tree shapes, snow and shadows on the graphics card
  terrain-data.js     unpacks elevation; height at any point
  lod.js              which squares of ground to draw
  path.js             clicked points to camera move; turn toward the lake
  sky.js              light-scattering physics
  sharpness.js        pixels drawn, to stay smooth
  map.js              trail map and tracing
  style.css
tools/
  build_terrain.py    USGS and OpenStreetMap to public/data
  build_trees.py      finds each tree in the lidar points
  build_town.py       buildings and roads to public/data
  build_cover.py      tree-cover map to public/data
  lidar_points.py     reads the lidar points
  bake_sky.js         sky colours to public/data
  check_terrain.py    accuracy check against a separate service
  cog.py              partial reads of large elevation files
public/
  icon.svg
  data/               what the browser downloads
test/                 run with npm test
docs/
```
