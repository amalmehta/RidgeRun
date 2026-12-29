# Setup and use

You need Node 22 or later. Rebuilding the terrain also needs [uv](https://docs.astral.sh/uv/).

```bash
npm install
```

```bash
npm run dev
```

Open the address it prints in Chrome, Edge or Safari.

## Riding

| To | Do |
| --- | --- |
| Pause or play | Space |
| Look around | Drag, or the arrow keys |
| Jump along the run | Click or drag the slope profile at the bottom |
| Open the map | M |
| Open settings | ⌘, |

In Settings you can also choose:

- **Ski it:** turns and changes of speed, or a steady glide when off.
- **Wind and ski sounds:** off until you turn them on.
- **Time of day:** morning, midday or near sunset.

The controls fade after four seconds. Move the mouse to bring them back.

## Tracing your own path

1. Press M, then **Trace a new path**.
2. Click down the slope. Drag a point to move it; ⌘Z removes the last one.
3. Press **Ride this path**.

The path is kept in your browser. **Use the mapped Ridge Run** goes back to the original.

## Checks

| Command | What it does |
| --- | --- |
| `npm test` | Tests the ride, ground, trees, lodges, town, sky, times of day and sound |
| `npm run check-terrain` | Compares the shipped heights with a separate USGS service (needs internet) |
| `npm run terrain` | Rebuilds everything in `public/data` from the sources |
