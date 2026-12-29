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
| Go back to the top | R, or **Back to the top** at the bottom of a run |
| See yourself from behind, or go back to your own eyes | V, or **See yourself** |
| Open the map | M |
| Open settings | ⌘, |

### Skiing it yourself

Press **Ski it yourself**, above the play button. The same button gives the ride back.

| To | Keys | Touch |
| --- | --- | --- |
| Steer | ← → or A D | Hold, and slide sideways |
| Brake | ↓ or S | Pull down |
| Push off, or tuck when fast | ↑ or W | Push up |

Turning across the slope slows you down too. Drag with a mouse to look around. You can ski anywhere in the detailed snow, about 2.5 × 2.1 km; trees, towers, lodges and people are solid. Hit one hard, or land hard, and you fall; you are up again in about three seconds. Clicking the slope profile puts you back on the run.

### Timed gates

1. Press **Set timed gates**, then **Ski it yourself**.
2. Ski through the start. The clock runs until the finish.
3. Pass between the two flags of each gate. A miss adds 3 seconds.

Your best time for each run stays in your browser. So does the line you took: next time, a see-through skier rides it beside you, and each gate shows how far ahead or behind you are. Moving along the slope profile starts the race again.

### Racing a friend

1. Finish a timed run. At the bottom, press **Challenge a friend**. The link holds your best run on that course.
2. Send them the link. On a phone, the share sheet opens; elsewhere the link is copied.
3. They open it and choose to race. Your see-through skier starts when they do.

The link holds the whole run, so it is about 1,100 characters long. It works for named runs, not for a path of your own. If the course has changed since, the page says so.

### Jumps

Press **Ski it yourself**, then **Go to the jumps**. Four jumps stand beside Ridge Run, each bigger than the last.

| To | Do |
| --- | --- |
| Go further | Tuck on the way in |
| Spin | Hold left or right in the air. Let go to straighten up |
| Grab your skis | Hold brake in the air |

Land straight, forward or backward. Land sideways and you fall, unless steering is relaxed. A full turn needs one of the two biggest jumps. Doing the same trick again earns half. Your best total stays in your browser.

### At the bottom of a run

- **Watch your run** replays the last run you skied yourself, filmed from beside the slope. Click the slope profile to jump through it. Esc stops it.
- **Ride … up** appears where a mapped lift starts nearby. Drag to look around on the way. **Skip to the top** ends the ride early. At the top, pick a run that starts there.

While skiing you can also take a lift from within 40 m of its bottom station.

### Phones and tablets

On a phone or tablet, use the buttons instead of keys. Drag with one finger to look around. On the map, pinch to zoom and tap to place points. The screen stays on while the ride is moving.

In Settings you can also choose:

- **Guided ride swings through turns:** turns and changes of speed, or a steady glide when off.
- **Steering, when you ski it yourself:** relaxed (gentle, and you never fall), balanced or lively.
- **Wind and ski sounds:** off until you turn them on. Includes landings, falls, scraping skis and the gates.
- **Time of day:** morning, midday or near sunset.
- **Weather:** clear, or snowing with grey light and short views. Snow builds up on roofs, decks, stairs and branches over about two minutes.

The controls fade after four seconds. Move the mouse, or tap, to bring them back.

## Choosing a run

Press M, then click a run on the map or pick one from the list, and press **Ride from the top**. Only the parts of runs inside the detailed snow are offered, so some start or end short of the real ones.

## Tracing your own path

1. Press M, then **Trace a new path**.
2. Click down the slope. Drag a point to move it; ⌘Z removes the last one.
3. Press **Ride from the top**. **Cancel** gives up on it.

The path is kept in your browser. It stays in the list as **A path of your own** until you trace another.

## Checks

| Command | What it does |
| --- | --- |
| `npm test` | Tests loading, ghosts, race links, jumps and tricks, the groomer, walkers and birds, replays, the ride, ground, trees, lodges, lifts, other skiers, steering, falls, runs, timed gates, tracks, moguls, decks and lift lines, town, sky, times of day, weather and sound |
| `npm run check-terrain` | Compares the shipped heights with a separate USGS service (needs internet) |
| `npm run terrain` | Rebuilds everything in `public/data` from the sources |
