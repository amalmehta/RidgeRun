# Graphics log

## 2026-12-27: the mountain

**The scene in words.** Ridge Run at 12:15 on a clear February day, about 2,900 m up. The sun stands 37° high in the south, behind you as you face the lake, so slopes tilting away from it go soft blue-grey. The snow is clean and lightly wind-textured. The detail that tells this place from others is the lake itself: deep blue, 1,000 m below, with its real shoreline and the white wall of the west shore behind it.

**Why 3D.** The point is to feel the shape of a real place while moving through it. A map or photo can't do that.

**Library.** Three.js with WebGPU, because it is quick to change and can be shared by link.

**Data.** USGS 3DEP 1 m lidar (CA_SierraNevada_B22) near the run and 1/3 arc-second elevation beyond; OpenStreetMap for the run's line.

**References.** Atmosphere: Bruneton and Neyret (2008), Hillaire (2020). Ground detail: Strugar's CDLOD (2009). Soft light: Ramamoorthi and Hanrahan (2001). No photograph of the run was compared side by side. That is still to do.

**How it was checked.**

- Heights against USGS's separate point service: 0.054 m RMS at 24 points.
- Lake area from the elevation data alone: 493 km², against about 496 km² published.
- Sky: bluest overhead, paler at the horizon, and 4 to 20% of all light on flat ground (tested).

**What changed after looking.**

1. The first render was grey. Raised the exposure and changed the tone curve, which had drained the blue from the sky.
2. Far snow was cream and the horizon slightly green. Added white balance, as a camera would.
3. Sparkles looked like confetti. Made them pixel-sized and faint.
4. The shoreline had stair-steps. The lake floor now deepens gradually instead of dropping 12 m at the edge.

**What still gives it away.** The snow has no drifts, tracks or groomer lines.

## 2026-12-27: the forest

**What it adds.** Scale, and the feel of a run cut through trees: the view opens and closes as it does on the mountain.

**Data.** Trees found one by one in the USGS lidar points (CA_SierraNevada_8_2022).

**What changed after looking.**

1. Close trees looked like cut paper. Branch edges are now cut into needles, and snow lies along the branch tops.
2. Trees further off faded to flat grey. Their snow is now patchy, one roll of the dice per branch.
3. Shadows smeared into stripes on the far ridge. They now stop at the edge of the detailed area.
4. A black spike stood over the forest. It was a stray laser echo, now filtered out.

**What still gives it away.** Every tree is the same narrow conifer.

## 2026-12-27: forest to the lakeshore

**What it adds.** The place itself. With forest on the valley floor and the far shore, the bare granite and high snow of the west-shore peaks stand out as they do in life.

**Data.** USDA Forest Service tree canopy cover, 2021 (National Land Cover Database), corrected with the lidar trees.

**What changed after looking.**

1. The valley forest was one flat dark slab. It now varies in depth of colour, an invented detail.
2. Drawing was too slow. Far trees are now thinned, and tree data is sent to the graphics card only when it changes.

**What still gives it away.** The town of South Lake Tahoe is missing: only its trees and clearings show.

## 2026-12-28: groomed snow, kinds of tree, the town

**What it adds.** Speed. Lines running away down the snow show where the run goes and how fast the ground is passing, which plain white could not. The town gives the drop below a scale.

**What changed after looking.**

1. The ski tracks looked like tyre marks. They are now narrower and closer together.
2. A groomer seam ran straight under the camera the whole way down. A pass now runs down the middle instead.
3. Pines in the middle distance were olive blobs. They now have as many rings of branches as the firs.
4. Trees stood inside lodges. Any tree in a building is now left out.

**What still gives it away.** Every groomed run is perfectly fresh, and buildings are bare boxes when seen close up.

## 2026-12-28: skiing, lodges, time of day, sound

**What it adds.** A body. Swinging through turns, quickening on the steep parts and hearing the wind make it a ski run rather than a flight. Low light shows the shape of the snow that midday flattens.

**What changed after looking.**

1. The low sun was a bare white dot. It now has a soft glare, set by eye.
2. The morning was too dark, as most of the run is still in shade at 8:30. Its exposure is raised.
3. Windows beside the lodge doors were cut in half. A window that would overlap the door is now left out.

**What still gives it away.** The lodges have no decks, signs or people, and no chairlifts hang over the run.

## 2026-12-28: chairlifts, skiers, snowfall

**What it adds.** Life, and scale: a person on the snow shows at once how big the trees and the slope are. Snowfall turns the same place into a different, closer one.

**Data.** Lift lines, towers and seats from OpenStreetMap. 34 of the 56 tower heights come from the lidar, which caught them as clearly as it did the trees.

**What changed after looking.**

1. Seven "lodges" stood on the ends of the lifts. They are the lifts' stations, and are now drawn as such.
2. The ropes glowed white at dusk. Their colour was fixed instead of lit.
3. The first snowfall was flat and dull, with hard edges between groomer passes. It is now brighter, with a little light from one side.

**What still gives it away.** Chairs hang perfectly still, everyone skis alike, and falling snow never settles on anything.

## 2026-12-28: skis, tracks, moguls, decks

![Skiing it yourself, with skis and poles in view](images/steer.jpg)

**What it adds.** You are now in the scene: skis ahead, tracks behind. Moguls make a black run look like one from far away.

**What changed after looking.**

1. The first gloves filled a sixth of the picture. They are now smaller and lower, and tilt with the view.
2. Spray vanished against white snow. There is now more of it, thrown higher and lit brighter.
3. Decks stood on air. They gained posts, side beams and stairs that reach the snow.

**What still gives it away.** Guests are plain figures with no faces or hands to speak of, moguls cast no shadows, and snow never settles.

## 2026-12-28: gates, falls, people, settling snow

![A timed gate on Ridge Run](images/gates.jpg)

**What it adds.** A course to follow gives the slope a scale and the eye somewhere to go. People now differ at a glance: a learner's wedge, a tuck, a snowboarder's stance.

**What changed after looking.**

1. The first collars looked like a duck's bill, and the goggles like a box. Both now wrap round the head.
2. The skis on the low side of a turn sank into the snow. Figures now rise as they lean.
3. Guests on the decks stood in a skier's crouch. They now stand straight.

**What still gives it away.** Faces are blank, and guests hardly move.

## 2026-12-29: ghost, outside views, chairlift ride

![Racing the ghost of an earlier run](images/ghost.jpg)

![A replay, filmed from beside the run](images/replay.jpg)

**What it adds.** You can now see yourself: beside your best run, from behind, and from the side of the slope. The ride up faces the lake.

**What changed after looking.**

1. A see-through skier showed its own insides. Now only its nearest surface is drawn.
2. On the chair, your own head blocked the view. From inside, only your legs are drawn.
3. The replay kept over a minute of standing still. It is now left out.
4. A fallen skier floated level above a slope. They now lie along it.

**What still gives it away.** A fallen skier's shadow is still that of someone standing, and faces are blank.

## 2026-12-29: jumps, shadows, life

![Spinning off one of the jumps](images/jumps.jpg)

![A groomer at work near sunset](images/groomer.jpg)

**What it adds.** A shadow parting from the skis is what makes a jump look high. Walkers, birds and blowing snow keep the scene moving when you stand still.

**What changed after looking.**

1. Shadows broke into dashes on uneven snow. The strip they are drawn on is now finer.
2. A shaded chin looked like a beard. Chins are gone; noses and mouths stayed.
3. The blowing snow could not be seen against snow. It now leaves only crests that stand against the sky.
4. The groomer hovered. It now sits into the snow.

**What still gives it away.** Clothes do not fold or flap, and eyes are always behind goggles.

## 2026-12-29: people up close

![A skier in a turn, up close](images/people.jpg)

**What it adds.** People can now stand near the camera: beside a chair, on a deck, or as yourself from outside.

**What changed after looking.**

1. Jackets and trousers were made of capsules with gaps between. Each is now one surface with the joins filled in.
2. The first sleeves pulled at the body like wings. Cloth now remembers how far down an arm it is.
3. Trousers poked through the jacket's hem. The hips are lower and the hem longer.
4. Trees stood in the decks of two lodges near town, hiding their guests. They are left out now.

**What still gives it away.** Hands are simple shapes, folds are only shading, and everyone has the same build.

## 2026-12-29: fuller trees, powder, ice

![Trees along the run](images/ride.jpg)

**What changed after looking.**

1. The first far trees had bits of branch floating beside them. Each picture spilled into its neighbour, and now stops at its own edge.
2. Ice first covered whole slopes in strong blue. It is now smaller, greyer patches with ragged edges, smoothed where it is bare.
3. Without WebGPU the screen could flash black when the picture's sharpness changed. The size now changes before drawing, not after.
4. In powder the skis sink, so only their tips show.

**What still gives it away.** Branches seen from under a metre look flat, and tracks don't sink deeper in powder.

## 2026-12-30: night, worn snow, a snowboard

![Night, with South Lake Tahoe lit below](images/night.jpg)

![On a snowboard, in a turn](images/board.jpg)

**What it adds.** Snow now keeps a record of how you rode it. At night the eye goes to the town, which by day is easy to miss.

**What changed after looking.**

1. The first tracks could not be seen at all: the shader took a power of a negative number. The first banks of snow jumped from side to side; they now fade out and in.
2. The board's nose was jagged and too low to see. It is now cut in finer slices and drawn further ahead.
3. The first night was a flat blue with hardly a star. The sky is darker now and the snow brighter.

**What still gives it away.** Lamps cast no shadows, and the edge of a trench is flat when seen from ground level.

## 2026-12-30: a night that glows, the park, racers

![A headlamp at night](images/headlamp.jpg)

![Across a rail in the park](images/rail.jpg)

![Racing a crowd](images/crowd.jpg)

**What it adds.** A headlamp makes the night something to ski in rather than look at. The park gives the slope beside the run a purpose, and other racers give a race people in it.

**What changed after looking.**

1. The first headlamp could hardly be told from moonlight. It is now more than twice as strong and tipped further down.
2. Lamp shadows came out white on wooden decks, as they were painted in the colour of shaded snow. They now take light away from whatever they fall on. The moon's shadows on decks had the same fault and got the same cure.
3. The town's glow first turned the lake maroon: warm light over deep blue. It is now closer to grey.

**What still gives it away.** Trees and buildings cast no lamp shadows, so a headlamp shines straight through a trunk.

## 2026-12-31: moving weather, lamp shadows, a cup

![Above the fog](images/fog.jpg)

![Lodges by lamplight](images/lamps.jpg)

**What it adds.** The run changes as you go down it: sun, the shade of a cloud, then fog and out again. At night, light has edges.

**What changed after looking.**

1. In the first fog the trees were whiter than the fog itself. The page's background had been showing through their edges all along. Fixing that made them too dark by day, so their tips are frosted now, and a clear day looks as it did.
2. Inside the fog there was a clear blue strip at the horizon, and from outside it far trees stayed dark. Both are gone.
3. Snow blown along the ground was dark against the snow. The sun lights it now.
4. The results first gave each racer's own clock, so someone slower could stand above someone quicker. They give the gap behind the first.

**What still gives it away.** Clouds are flat, so they have no sides. Fog has a level top with no wisps. A crown stops all light or none, with no light coming through its branches.

## 2026-12-31: names, clouds with sides, light through branches

![The guide naming what is in view](images/guide.jpg)

![Clouds over a bank of fog](images/clouds.jpg)

**What it adds.** Press N and the view tells you what it is: peaks, towns, lifts and the lake. The map gives each run's steepness.

**What changed after looking.**

1. The lake first said how far off it was, which depended on the spot picked. It now gives its height above the sea.
2. One peak's mapped place stood 83 m from its mapped height on the measured ground. It is left out.
3. Far trees darkened the snow in front of them by lamplight. They now only darken what lies behind them.
4. Ground drawn with half the detail saved no time on a computer, so only phones have it.

**What still gives it away.** Clouds are still soft shapes, not billows. The gaps that let light through trees are made up, not those of the branches you see.

## 2026-12-31: colours against photographs, clouds that pile up, trips

![Before, and after](images/colours.jpg)

![Clouds near sunset](images/heaps.jpg)

![A trip on the map](images/trip.jpg)

**How the colours were set.** The page was compared with photographs taken around Heavenly on clear winter days. None are kept here or shown on the page. Values are red, green and blue, out of 255.

| | Photographs | Before | Now |
| --- | --- | --- | --- |
| Sky, high up | 43, 86, 144 and 35, 70, 123 | 28, 75, 131 | 41, 80, 134 |
| Lake | 35, 71, 111 | 19, 83, 144 | 35, 83, 139 |
| Forest | 92, 93, 92 and 121, 116, 115 | 79, 88, 88 | 88, 95, 94 |

Snow already matched, so it was left alone. Cameras differ, so this is a nudge toward the photographs, not a match.

**What changed after looking.**

1. Most of the difference came from one step: turning bright light into screen colours took the haze out of dark things. It now leaves part of it in.
2. Needles first came out too brown, so half that change was taken back.
3. The first piled-up clouds had terraces and combs along their edges. The view now follows the large heaps only, and the small ones are painted on.
4. The sun's disc shone through thick cloud. It no longer does.
5. A trip's start or finish could hide under the map's buttons. The map now makes room for all of it.

**What still gives it away.** The lake is still bluer than in the photograph. Near the edge of a cloud overhead, faint doubled lines can show. A phone looks at clouds in fewer places, so theirs are softer.

## 2026-12-31: a lake with wind on it, a day that passes, a day to keep

![The lake, with gusts and pale shallows](images/water.jpg)

![Dusk, with the lamps coming on](images/dusk.jpg)

![A day, as saved](images/day.jpg)

**What changed after looking.**

1. The first shallows were too thin to see. They now reach as far as the lake's invented floor slopes.
2. Cloud shadows barely showed on the water, as most of what one sees there is mirrored sky. The water's own colour now darkens more under them.
3. Tree shadows drawn in slices first came out jagged in WebGPU. The map was being read by the rules of the empty picture it had replaced.
4. The lake's measured colour had hardly moved, so blue was taken out of the deep water. It is now about halfway to the photographs.

**What still gives it away.** Hill shadows fade between known times instead of sweeping. The sun's glitter never falls on the lake as seen from the run. The lake is still a little bluer than in photographs.

## 2026-12-31: shadows that sweep, photos, lessons

![Hill shadows at 8:40, 10:00, 16:00 and 16:30](images/sweep.jpg)

![The photo mode](images/photo.jpg)

![Lessons on a phone](images/lessons.jpg)

**What changed after looking.**

1. Hill shadows used to keep one outline and fade. Now the outline itself moves.
2. The first way of finding the horizon took 3.2 s of processor time per bearing. Going row by row, and looking less far over fine ground, brought it to 1.9 s.
3. Timing suggested that a passing day doubled the drawing time. Timed apart, the main picture took as long as ever (5.3 ms) and a slice of tree shadows a fraction of that. The timer probably counted the gap between the two, so nothing was changed.

**What still gives it away.** Between two bearings a shadow's edge can be a little off, most late in the day.

## 2027-01-01: clouds with depth, fuller trees, smoother skis

![Clouds before, left, and now](images/dome.jpg)

![Pines before, left, and now](images/limbs.jpg)

**What changed after looking.**

1. Clouds used to be one bent sheet, and sliced near the edges. Now they are looked into, and bulge and curl.
2. That first left a woven grain in their shading, and burnt-out white tops in the morning. Both are gone.
3. Pines looked like ferns: each branch was one flat spray. Now limbs carry sprays to both sides.
4. The first such trees made a picture take about half as long again. Trees now change to pictures at 42 m, not 60 m, with sharper pictures and plainer shapes beyond 18 m.
5. Dashes floated in the sky over far trees. Each tree's picture was catching a sliver of the next one on its sheet.
6. The skis' tips came in steps. Each ski is now one smooth shape.

**What still gives it away.** Clouds close overhead are a little soft. Gloves and sleeves are plain. Far forest still looks speckled.

## 2027-01-01, later: greener hillsides, real gloves

![A far hillside before, left, and now](images/hillside.jpg)

![Glove and sleeve before, left, and now](images/glove.jpg)

**What changed after looking.**

1. Far hillsides were grey and sparkled. The frost meant for the tips of needles covered whole trees there. It now wears off with distance.
2. The glove was a ball with a thumb. It now has four fingers round the grip, a cuff and a strap.
3. The first folds in the sleeve were straight rings, which looked like a stack of tyres. They now slant round it and are deepest underneath.

**What still gives it away.** Clouds close overhead are still a little soft.
