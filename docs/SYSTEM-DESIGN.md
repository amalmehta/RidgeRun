# System design

Ridge Run is a web page that rebuilds a real ski run from lidar and moves a camera down it. There is no server: every file is static.

```mermaid
flowchart TD
  usgs[USGS lidar and 10 m elevation] --> build[tools/build_terrain.py]
  osm[OpenStreetMap runs and lifts] --> build
  build --> data[public/data]
  points[USGS lidar points] --> find[tools/build_trees.py] --> data
  map30[Forest Service tree-cover map] --> tint[tools/build_cover.py] --> data
  streets[OpenStreetMap buildings and roads, lidar roof heights] --> pack[tools/build_town.py] --> data
  sun[Sun at three times of day] --> bake[tools/bake_sky.js] --> data
  data --> soon[early.js: asks at once] --> load[load.js, unpack.js: far ground first] --> terrain[terrain-data.js: heights]
  data --> cover[cover.js: forest beyond the lidar] --> forest
  cover --> scene
  data --> forest[forest.js: trees, shade, sight lines]
  forest --> trees[trees.js: drawing] --> scene
  forest --> path
  forest --> piste[piste.js: groomed snow] --> scene
  data --> town[town.js: buildings, roads] --> scene
  town --> lodge[lodge.js: lodges by the run] --> scene
  towers[OpenStreetMap lift towers, lidar heights] --> string[tools/build_lifts.py] --> data
  data --> lifts[lifts.js: chairlifts] --> scene
  lodge --> lifts
  path --> skiers[skiers.js: other people] --> scene
  forest --> skiers
  terrain --> moguls[moguls.js: bumps on black runs] --> terrain
  terrain --> free[free.js: steering] --> main
  forest --> free
  piste --> under[snow.js: packed, deep, icy] --> free
  under --> scene
  free --> medals[medals.js: times to beat, course of the day] --> main
  free --> marks[marks.js: tracks, spray, own skis] --> scene
  skiers --> marks
  lodge --> life[life.js: decks, guests, lift lines] --> scene
  lifts --> life
  places[places.json: names of peaks and towns] --> guide[guide.js: names what is in view]
  weather[weather.js: cloud and snowfall] --> scene
  dome[dome.js: the cloudy sky, painted bit by bit] --> clouds[clouds.js: drifting clouds, fog, wind] --> scene
  blocked[blocked.js: what stops a lamp's light] --> night[night.js: moon, stars, lamps] --> scene
  rivals[rivals.js: racers] --> cup[cup.js: points] --> main
  terrain --> scene[scene.js: ground, lake, sky]
  terrain --> path[path.js: camera move]
  map[map.js: clicked points] --> path
  path --> main[main.js: ride and controls] --> scene
  main --> sound[sound.js: wind and skis]
  terrain --> jumps[jumps.js: the park] --> terrain
  jumps --> free
  medals --> rivals[rivals.js: computer racers] --> main
  rivals --> skiers
  free --> tricks[tricks.js: scores] --> main
  ghost --> share[share.js: a run in a link] --> main
  skiers --> shadows[shadows.js: people's shadows] --> scene
  life --> shadows
  groomer[groomer.js: snow groomer] --> scene
  wild[wild.js: ravens, blowing snow] --> scene
  main --> ghost[ghost.js: best runs] --> you[you.js: you and your ghost] --> scene
  main --> watch[watch.js: outside camera, replay] --> scene
  town --> night[night.js: moon, stars, lamps] --> scene
```

## Parts

| Part | Job |
| --- | --- |
| `tools/cog.py` | Reads only the needed squares of a large USGS file over HTTP |
| `tools/build_terrain.py` | Crops, reprojects and packs elevation; finds the lake; bakes shadow and sky openness |
| `tools/lidar_points.py` | Reads the lidar points and boils them down to a map of canopy height |
| `tools/build_trees.py` | Finds each tree's place, height and crown width |
| `tools/build_cover.py` | Puts the tree-cover map on the far tier's grid |
| `tools/build_places.py` | Keeps the names, places and heights of peaks and towns |
| `tools/build_town.py` | Packs the town's buildings and roads; measures the hotel towers from lidar |
| `tools/build_lifts.py` | Packs the lifts' towers; measures their heights from lidar |
| `tools/bake_sky.js` | Works out the sky's colour for each time of day |
| `tools/check_terrain.py` | Compares shipped heights with a separate USGS service |
| `public/early.js` | Asks for the data before the program itself has arrived |
| `src/fetched.js` | Hands that data over, or fetches what isn't there |
| `src/load.js` | Loads the ground in two halves, the far view first |
| `src/unpack.js`, `src/unpack-worker.js` | Unpack elevation and plant the forest off the main thread, or on it where workers are blocked |
| `src/town-data.js` | Unpacks the town |
| `src/terrain-data.js` | Answers "how high is the ground here?" |
| `src/lake.js` | The lake's colour |
| `src/day.js` | The sun's path through a day, and what the light is like at any minute |
| `src/horizon.js` | How high the land stands toward a bearing, from every spot |
| `src/lessons.js` | The lessons' goals, what counts, and where they start |
| `src/photo.js` | The photo mode's camera and its limits |
| `src/log.js` | Adds up a day's runs, lifts and distance, and keeps its line |
| `src/forest.js` | Unpacks the trees; leaves out any on the path; shade formula; what hides the lake |
| `src/cover.js` | Plants trees beyond the lidar to match the cover map |
| `src/trees.js` | Draws four kinds of tree at falling levels of detail, and their shadow map |
| `src/piste.js` | How far along and to the side of a groomed run each spot is |
| `src/town.js` | Draws the town's buildings and its road picture |
| `src/lodge.js` | Shapes and draws the buildings by the run, and their shadows |
| `src/lifts.js` | Where each chair is; draws towers, ropes, chairs, riders and stations |
| `src/skiers.js` | Picks routes for other people and moves them down |
| `src/people.js` | The shapes, clothes and poses of skiers, snowboarders and guests |
| `src/cloth.js` | Grows one smooth surface round a set of limbs, for jackets and trousers |
| `src/runs.js` | Which mapped runs can be ridden, and how much of each |
| `src/gates.js` | Sets a slalom course down a path; times it; draws it |
| `src/ghost.js` | Writes down a timed run, keeps the best, and says who is ahead |
| `src/share.js` | Packs a run into a link, and checks one that arrives |
| `src/jumps.js` | Adds the park's jumps and ramps to the heights; says where its rails stand |
| `src/park.js` | Draws its boxes, rails, dye lines and flags |
| `src/tricks.js` | Names and scores each landing, and counts combos |
| `src/rivals.js` | Computer racers: their skill, mistakes, places at the start and in the race |
| `src/cup.js` | Three races against the same people, with points |
| `src/watch.js` | The camera behind you; films a run and picks where to replay it from |
| `src/you.js` | You from outside, and the see-through ghost |
| `src/free.js` | Skiing it yourself: slope, grip, air, collisions and falls |
| `src/lean.js` | A phone's tilt or a controller's sticks to steering; the buzz on landing |
| `src/marks.js` | Fresh tracks, snow spray and one's own skis |
| `src/moguls.js` | Adds bumps to the heights of steep black runs; their shadows |
| `src/life.js` | Decks, signs, ski racks, guests and lift lines |
| `src/shadows.js` | People's shadows, by the sun and by lamps, from how each one stands |
| `src/groomer.js` | The snow groomer's lane, driving and shape |
| `src/wild.js` | Ravens, and snow blowing off the ridges |
| `src/painted.js` | Joins boxes and bars into one shape, lit like the rest of the scene |
| `src/night.js` | Moonlight, stars, lamps, the headlamp, and the town's lights and glow |
| `src/blocked.js` | How far each lamp's light gets before a tree or a wall stops it |
| `src/weather.js` | The cloudy sky, and flakes that fall round the camera or blow along the ground |
| `src/clouds.js` | Clouds that drift, a bank of fog, and wind on the ridge |
| `src/dome.js` | Looks into the clouds and paints them on a dome, a strip per picture |
| `src/sound.js` | Makes wind and ski sounds from filtered noise |
| `src/guide.js` | Works out which peaks, towns and lifts are in view, and names them |
| `src/lod.js` | Picks which squares of ground to draw, and how finely |
| `src/path.js` | Clicked points to a smooth camera move: ski turns, pace and the turn toward the lake |
| `src/sky.js` | Light-scattering physics for the sky, haze and soft light |
| `src/scene.js` | Everything drawn on the graphics card |
| `src/sharpness.js` | Lowers or restores the pixel count, then far-off detail, to stay smooth |
| `src/map.js` | The trail map and path tracing |
| `src/main.js` | Page controls, settings and the frame loop |

`lod.js`, `path.js`, `free.js`, `cloth.js`, `jumps.js`, `tricks.js`, `share.js`, `moguls.js`, `cup.js`, `blocked.js`, `forest.js` and `sky.js` know nothing about Three.js or the page, so they are tested directly in Node.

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

The turn toward the lake is worked out near the start before the ride begins, and for the rest of the path in small steps after. From a point every 20 m, 90 sight lines are marched across the terrain and trees to see where water is visible. The camera turns up to 35° that way, and not at all if the lake is behind.

## Skiing it

1. The path is woven up to 1.3 m to each side, one left and one right every 58 to 84 m. The steps above then run on the woven line, so eye height and clearance hold in the turns too.
2. Turns shrink wherever the curve already strays from the clicked points, so the camera stays within 2.9 m of them.
3. Speed follows the square root of the slope over 30 m, held between 0.68 and 1.35 times the chosen speed, and scaled so the whole ride takes as long as a steady one.

The turns and the speeds are invented: nobody's skiing was measured. Trees are cleared for both the woven and the straight line, so switching between them changes only the camera. A computer set to reduce motion starts with the steady glide.

## Skiing it yourself

1. 120 times a second, gravity pulls the skier down the slope under their skis. Rubbing and air slow them: left alone they settle near 50 km/h on a green slope and 80 on a blue.
2. Skis slide freely forward but resist going sideways, up to a limit. Steering turns the skis; past the limit they skid. Turning across the slope therefore slows you, as it should.
3. Where the snow drops away faster than gravity, the skier leaves it, and lands. The head rides on a spring, as if on bent legs.
4. Trees, towers, station legs, lodges, decks and people push back and take most of the speed. Skiing stops 45 m inside the edge of the detailed snow. Branches part around the camera, so that a skier in a tree can still see out.
5. Hitting something at over 6.5 m/s, or landing at over 8.5 m/s downward, means a fall: 1.7 s in the snow and 1.1 s getting up, facing downhill and away from what was hit. With reduced motion the view sinks but doesn't tip.
6. Relaxed steering turns at 0.72 of the usual force and never falls; lively turns at 1.3 times. Relaxed also feels powder and ice at 0.6 of their strength.

### Edges that grip and let go

1. An edge takes about half a second of steady turning to set. A set edge turns half as hard again as one just laid over, tips you further into the turn and lowers your head as your legs take the load.
2. Between turns your weight comes off the snow for a moment, so the skis grip and press less, then more as the next turn loads them.
3. Ask for more than the edge can hold and it lets go: the skis slide until you ease off, and grip is back in about a fifth of a second. The page says so the first time.
4. A set edge presses a deeper track. In powder the trench is deepest where you press hardest.

All of this is set by feel. It was tuned with the automatic skier so that the pace on most runs stays close to what it was; nobody has judged it by hand yet.

### Packed, deep and icy

`snow.js` makes one map, a spot every 4 m, of how deep and how icy the snow is. The skiing, spray, sound and picture all read it, so what looks icy is icy.

1. Within 13 m of a groomed run's middle the snow is packed. From 22 m out it is deep.
2. Ice lies in patches about 17 m across, only where a run or mogul field is steeper than 15%. The patches come from fixed noise, so everyone has the same ones. About 6% of Ridge Run is icy.
3. Powder slows a skier by up to 0.3 m/s² and a further 0.05 for each metre per second, delays turns and softens landings. Bare ice takes away up to 75% of the edges' hold and 40% of the brakes.
4. Each pass presses powder down by 30% and hardens a groomed spot a little, up to a limit. That is forgotten when the page closes, and at each race.

Where the runs are is mapped and the slope is measured. The rest is invented.

Gravity and the slopes are real. Grip, drag, turning and braking are set by feel. The other skiers stop behind you, but you can still ski into them.

## On a snowboard

A snowboard uses the same physics with six numbers changed. It is slower from edge to edge (1.7 times the delay), pivots less at low speed, and holds an edge a little less. Powder slows it about half as much. Pushing along the flat is weaker, as there are no poles. Braking turns the board across the hill. The numbers are set by feel.

You stand sideways, left foot first, and leave one line in the snow instead of two. Boards have their own best times, medals and ghosts, because the automatic skier's times on one would be unfair to the other. A friend's link says which they rode, and either can race the other.

## Steering by tilt or controller

- A phone reports two angles. The one thing asked of them is how far the screen's right edge sits below its left. That works lying flat, upright or turned on its side. The first 2° do nothing, and 24° is the hardest turn.
- Tilt is off until picked in Settings. iPhones ask for permission again on each visit, and only after a tap, so the first tap of a visit starts it.
- Controllers are read once a frame, in the browser's standard layout. Whatever was used last (keys, finger or controller) decides which words the hints use.
- Landings, knocks and falls buzz the phone or controller, harder for bigger ones, where the browser allows it.

## The switch and the card

What you are doing is one word: ride, ski, race or jumps (shown as Park). Starting again, picking a run, taking a lift and finishing all look at that word, so each carries on with the same thing. The park stands only beside Ridge Run, so on any other run it becomes ski. At the bottom, one card shows the result, one main button, and only the choices that work there.

## Clothes

1. A jacket is worked out as one surface at a set distance from the body and arms, with the joins between limbs filled in smoothly. Trousers are made the same way. So there is no gap at a shoulder or hip.
2. A grid of small cubes is laid over it. Each cube the surface passes through gets one corner, and neighbours are joined up (surface nets).
3. Each corner remembers which limb it follows and how far down an arm it is, so the cloth bends with the body.
4. Folds are ripples in the shading only, deepest where cloth bunches: elbows, hem, knees and over the boots. They run, and the cloth flutters, as its wearer moves over the ground.

## Choosing a run

Each named run is trimmed to its longest stretch at least 65 m inside the detailed snow, turned to run downhill, started from the highest spot in its first 100 m, and offered if at least 250 m are left. Pieces with the same name count as one run, the longest. That leaves 24. The map and the list offer the same ones.

## Trips from one place to another

The mapped runs become a net of places, one every 12 m, joined downhill. Runs join where they pass within 45 m, and a lift joins its bottom to its top and to runs near either end. Lifts whose end lies past the edge of the detailed snow join to runs up to 330 m away. Dijkstra's method then finds the quickest way that uses no run harder than you allow. If there is none, it looks again with harder runs, so it can say what would help.

The result is a list of parts, each a lift or a stretch of snow. Only the snow on mapped runs is skied: the few steps to or from a lift may climb, or leave the detailed snow, so the picture fades across them. Each part starts when the one before ends. Trips aren't kept between visits.

It uses mapped lifts and runs only. It knows nothing of opening hours, closures or snow.

## Timed gates

1. Gates stand 30 to 46 m apart along the straight path, closer on steeper snow, on alternate sides, up to 5.5 m off it. Each needs open snow for 9 m before and behind; where there is none, it moves in or is left out. The start and finish slide up to 60 m to find room.
2. Each step of the skier is a short line. Crossing a gate's own line between its poles passes it. Crossing within 40 m to the side misses it. Going through a later gate misses all those between.
3. The clock starts and stops at the exact point on the step where the line is crossed, so the time doesn't depend on the frame rate. A miss adds 3 s.

Best times are kept by run and number of gates, so a changed course starts afresh. The course is invented, and other skiers whose routes cross it are replaced, out of sight.

## Medals and the course of the day

1. An automatic skier races each course in the browser with the same physics, on the snow as groomed. It aims near each gate's inside pole, brakes for the turn after it, and follows the run where gates are far apart. Gold is 1.04 times its time, silver 1.18 and bronze 1.4, all rounded up to a second. Those shares are set by judgement.
2. A course depends on which trees the chosen path clears, so the list works each run out as if it were picked, then puts the woods back.
3. The course of the day comes from the date alone. The runs are shuffled for each round of 24 days. One without room for gates gives its day to the run half a round away. The date also sets which side the first gate is on, the spacing and where the start is.
4. During a race new snow is ignored, by the skis and by the ice in the picture, so a storm changes nobody's time.

Times from before there was powder and ice are kept, though the snow they were set on was slightly different.

## Racing a crowd

1. Up to five racers line up at the top of the run, in rows to your left and right. The middle is yours. Each crosses the starting line in a lane of their own, so nobody is in your way at the arch. They run on the skier's own physics, steered by the automatic skier that sets the medals. Each trusts their edges by a different amount, dares a different share of the speed, keeps a different distance from the poles, and is on skis or a snowboard.
2. They look 1.6 seconds ahead for trees and take the clear way nearest the one they want. They steer round anyone just ahead.
3. Now and then one makes a mistake: a late turn, or a fall. One who stops among the trees walks back to the run, straight through any branches. One who gets no nearer a gate in 45 seconds gives up.
4. Places go by time and penalties. While people are still on the way, the distance left counts at 12 m/s for everyone, so a place can change late. If your card shows a place that could still change, it says "so far".

5. Easy, medium and hard change three numbers for everyone: how much they trust their edges, how fast they dare to go, and how often they slip. They were set by trying them on the cup's runs. Trusting the edges more made racers slower, not faster, because they ran wide.
6. The card lists everyone in the order they reach the finish, penalties added, with the gap behind the first. People set off at once but cross the starting line at different moments, so your own clock can differ from the gap.

They never touch your best time, medals or ghost, though you can bump into each other.

### The cup

Three races: Powderbowl Run, Mombo and Maggie's, each with room for all six. A place earns 10, 7, 5, 3, 2 or 1 points. Points are given when you go on from the card, so anyone still on the way counts by how far they have to go. Level on points, more wins count, then more second places, then the last race. Each race is run once: starting again after the finish moves on. Picking another run, course or way to go ends the cup. Your best place for each level is kept.

## Racing your ghost

1. During a race, where you are is written down five times a second, to the decimetre. A finish faster than the ghost's replaces it. A first finish is always kept. Goes over 20 minutes are not.
2. Next time, the ghost starts when you do and skis the same line. Its heading, speed and lean are worked out from the places.
3. At each gate, your clock with penalties is compared with the ghost's there.

A six-minute run takes about 10 kB. Up to 30 courses are kept, the oldest dropped first. A ghost is ignored if the course's gates have changed or its ends don't match. A best time from before ghosts existed has none, so the first ghost there may be slower than it.

## Racing a friend by link

1. The run's name, its time at each gate and one place every 0.6 s are written as small whole numbers: how much each differs from where the last two pointed. Zipped, a five-minute run is about 1,100 characters.
2. That goes after the `#` in the address. Browsers do not send that part to the web server, so only whoever has the link can read it.
3. A link could come from anyone, so it is checked before use: its length, its unzipped size, that the numbers are in range, that nobody moves impossibly fast (over 67 m/s), and that its gates and ends match the course. Anything else is turned down with a message.
4. The places in between are drawn as a smooth curve.

The time in a link is what its sender says it is. Nothing stops someone from making one up.

## The park

1. Six jumps, 1.5 to 3.2 m tall, and three low ramps that lead onto boxes and a rail are added to the 1 m heights 16 to 22 m to the right of Ridge Run's middle, before trees are placed. They stand clear of the guided ride, of every tree, and of the gates of every run that passes near, so no course changed when the park grew.
2. In the air the skier is a thrown ball: gravity only. Steering turns the body at up to 7.4 radians a second. Let go and it finishes the nearest half turn. Brake, push and both together are three grabs.
3. A landing is judged by how far off straight the skis point. Forward or backward both count as straight. More than about 43° off is a fall, except with relaxed steering.
4. A turn begun before a natural bump does not become a spin: away from the jumps, steering has to be let go first.
5. A box or rail is a line in space. Anyone who comes within 0.75 m to its side, close to its top and going its way is on it: they follow the line, lose speed to gravity and a little friction, and leave its end as a jump. From below, it is solid.
6. Points come from half turns, grabs, time in the air, time on a rail (more when sideways) and how clean the landing was. A repeated trick earns half. Tricks that follow within seven seconds multiply, by 0.25 more each time, up to 3.

The park, the spin speed and the points are invented.

## Shadows of people

Each person is thirteen sticks between joints, posed the same way as the figure: skiing, turning, spinning, fallen, walking or standing. A strip of snow behind them asks, for each pixel, how close the line to the sun passes to any stick. They fade out between 220 and 320 m away.

At night the two brightest lamps on each person cast shadows the same way, up to 40 in all. A lamp is close, so the snow and the joints are both seen in perspective from it, and the shadow widens as it goes. It takes away that lamp's share of the light, whatever it falls on.

## Life on the mountain

- A guest or two at each lodge walks to and fro, on a line clear of trees and of the ride. On the decks, people talk with their hands.
- Ten ravens circle and drift after you.
- Snow blows off 15 ridge crests seen from the run, all chosen by hand. It stops while it snows.
- Near sunset a groomer works a lane beside the run at 11 km/h. The lane keeps clear of the ride, gates, jumps, trees and other skiers. It waits for anyone in front of it, and is solid.

## Seeing yourself

The camera behind you follows on a loose spring, stays above snow and branches, and swings round when you drag.

While you steer, ten moments a second are kept, for the last ten minutes. The replay leaves out standing about, then cuts the run into shots. For each, it tries places beside the run and takes one where snow and trees leave the skier in view. The side changes after four shots at most. Where there is no such place, that part is filmed from behind. Nothing of a replay is saved.

## Riding a chairlift

A lift is offered when its bottom station is within 330 m of the end of a run, or within 40 m of you while you steer. You sit in one of the chairs already on the rope, at its real place and speed. At the top the view rises 45 m to show the lake, and lists the runs that start within 400 m of the station.

## Tracks, spray and your own skis

Every 1.3 m of skiing lays one piece of track: 3,000 for you, about 3.9 km, and 150 for each other skier. The oldest is replaced. A piece is a strip on the snow. In powder it is a trench up to 0.3 m deep; on packed snow, a shallow groove. Sliding sideways scrapes a wide band and piles snow along its outer side. The ground itself stays flat: the shader works out where the line of sight would meet a real trench, and whether its wall is in the way of the sun. A race starts with the groomers having been, so all tracks are wiped then. Up to 1,800 puffs of snow fly off the outside of turns, for just under a second each. Your skis are drawn 2.9 m ahead of the camera, further than real ones, or they would never be in view.

## Moguls

Steep runs that are never groomed (black, not through trees, and at least 15 m from a groomed run) get rounded heaps about 4.4 m apart and up to 0.95 m tall. They are added to the 1 m height grid while the page loads, before trees are placed, so the picture, the camera, the physics and everyone's feet agree. About 22 hectares have them. The average height of each slope stays as measured. A guided ride over them slows by up to half, and the camera feels part of each bump. The baked shadows don't know about them, so the page adds their shadows to the morning and evening shadow maps when each is first picked, by looking 14 m toward the sun. At midday the sun is too high for any. The ruts are also dimmed a little, as they see less sky.

## Time of day

There are three suns, all on 10 February: 8:30 (15° high), 12:15 (37°) and 16:50 (7°). Each needs its own shadow map of the land and its own sky, worked out ahead of time. Midday's come with the page. The others are 0.37 MB each, fetched when picked. The trees' and lodges' shadows are redrawn in the browser.

The camera's colour correction stays at its midday setting, so morning and evening light look warm. Exposure makes up part of the lost light, set by eye.

### A day that passes

1. The sun follows its real path on 10 February, worked out with NOAA's formulas. 8:30 to 18:15 passes in 12 minutes of riding.
2. Thirteen skies, for a sun from 37° high to 6° below the horizon, are worked out ahead of time: 0.33 MB, fetched when picked. The two nearest are mixed on the graphics card.
3. Hill shadows sweep. A spot is in shadow while the sun is lower than the horizon, seen from there. So a background worker finds the horizon's height from every spot, toward the sun's bearing, about every 20 minutes of the day. It uses the heights already on the page, so nothing is downloaded. The graphics card mixes two bearings and compares the result with the sun's height.
   - The far grid is done first, and each finer one starts from it, so fine ground only needs to look 60 m ahead.
   - The next bearing is ready before it is needed. It is copied in over a few pictures, in the place that doesn't show, to spread the work.
   - After a jump in time, work on bearings no longer needed is dropped, and the nearest is done first. The photo mode says when shadows are still on their way.
   - Halfway between two bearings it is least exact.
4. Tree shadows do move. Drawing them all at once took 88 ms, so a second map is drawn a slice at a time over 80 frames (160 on a phone). It then fades in over a second, and the two swap jobs.
5. Lamps come on as the sun nears the horizon. Once no sunlight is left, the moon takes over. It stands where the midday sun stood, so its shadows are known.

## Lessons

Each lesson counts one thing from the skier's own motion: changes of edge, metres to stop, metres on deep snow, metres on ice without skidding, jumps landed upright. The powder and ice lessons look along Ridge Run for the straight, clear way with the most of that snow, and start there. The ice lesson is on groomed snow, as in a race, so that new snow doesn't hide the ice.

## Photos

The ride stops being moved on, and a free camera draws the same scene. Time of day works as on a day that passes, at whatever minute the slider says. A saved photo is drawn once more, up to 3,840 pixels along its longer side (2,400 on a phone), and kept as a JPEG. On closing, the weather, the light and the settled snow go back to what they were.

## The lake

Nobody can see a single wave from kilometres away, so the lake is shaded by how rough each patch is.

1. Gusts drift across it in streaks along the wind. Rougher water mirrors sky from higher up, which is bluer and darker than the sky at the horizon.
2. The sun and moon glitter on waves tilted just right, by Cox and Munk's measurements of real seas (1954). From the run this never shows: in February both stay south of the lake, and the glitter falls on land. The sums stay in for anyone who moves the sun.
3. Shallows are paler, by the depth of the lake's invented floor.
4. Clouds shade it, as they shade the slopes.

## Your day

The log follows whoever is moving, rider or chair, and adds up the distance between pictures. A jump of over 40 m is taken for a fresh start, so it isn't counted. Ground that wavers by less than a metre adds nothing to metres down. The line has a point every 10 m. Past 12,000 points, every other one is dropped. What is stored is checked before it is used.

## Night

1. The moon stands where the sun does at midday, so the midday shadow maps serve again and nothing more is downloaded. Its light is a fiftieth of the sun's, far more than a real moon's. The camera makes up for most of that.
2. About 13,000 lights stand on the town's mapped buildings and roads. Which are lit, and their colours, are invented. Each is never smaller than about a pixel.
3. Up to eight lamps light the snow, people, trees, buildings, spray and falling flakes at once: the nearest of two on each lodge, the groomer's front and back lights, one on each of the three nearest racers, and the one on your helmet, which turns with your head.
4. Trees and walls stop a lamp's light. They stand upright, so for each lamp a small map is worked out on the processor: 512 directions round it by 24 from low to high, each holding how far off the first solid thing is, how far off the first branches are, and how much light is left behind them. A trunk or a lodge stops all of it. Branches let some by: more near the edge of a crown than through its middle, and unevenly, through made-up gaps about 20 cm wide. Trees more than 9 m behind the first branches are kept apart, so they only darken what is behind them; they let a quarter by. Every lit spot looks up its direction. Lodge lamps never move, so theirs are worked out once; your own is worked out for every picture, and those of others for every second one. The mountain is not drawn again for any lamp. Your own headlamp is by your eyes, so you see its shadows mostly when you watch from outside.
5. The town's lights are gathered into ten patches. Each adds a soft warm glow to the lake and the snow around it. How bright it is and how far it reaches are set by eye. There is no mirrored streak on the water, because from the run the town is in front of the lake, not behind it.
6. Stars are scattered at random. They are not the real sky.

## Lodges

Of the 18 buildings in or within 300 m of the lidar area, 7 stand on the ends of chairlifts and are drawn as their stations. The other 11 are drawn as timber lodges. Where each stands, its size and its direction are mapped. The roof, windows, door, chimney, colours and 7 m height are invented. Each lodge's shadow goes into the same map as the trees' shadows, so it falls across snow, trees and other lodges.

Where the ground and trees leave room, a lodge has a deck with rails, stairs, tables, a ski rack and a few guests. A handful of trees that would stand in a deck are left out. The sign over each door shows a mountain and no name, because none is known. All of this is invented.

## Chairlifts

1. OpenStreetMap gives four lifts near the run: their lines, every tower and the seats per chair. The highest lidar echo within 1.5 m of a tower gives its height. That worked for 34 of 56 towers (11 to 17 m). The rest lie outside the lidar or were missed, and use the usual height of their own lift.
2. The rope hangs from tower to tower with a small sag, pulled tighter on long spans so that riders' skis clear the snow. A chair's place is one number: how far it has gone round the loop. It goes up on the right, round the end wheel and down the other side.
3. A chair swings from its grip, most just after a tower. Towers hum as you pass, if sound is on. People wait in line at each bottom station.
4. Chairs run at 5 m/s, 29 m apart. Riders so far off that they would be about two pixels wide are left out.

No lift passes over the mapped run. The nearest tower stands 29 m from it, though the top station of Sky Express is 12 m from its start. Chairs cast no shadow; towers and stations do.

## Other skiers

There are 44, all invented. About a quarter are learning (slow, wide turns, skis in a wedge), 38% are easy-going, 14% quick and low, and about a quarter ride snowboards. One shape for skiers and one for snowboarders is bent on the graphics card: deeper in a turn, shoulders facing down the hill, arms moving. Jackets, trousers, helmets and skis are picked by each person's own number. When a path is chosen, each is given a mapped green or blue run, a line to one side of its middle, and turns of their own. The route is then cut wherever it would pass within 3.6 m of anywhere the ride can go, or through a tree, building or tower. The longest piece left is what they ski. So on the guided ride nobody has to dodge you: their routes never meet yours. When you steer, they stop behind you. Among themselves, each slows for anyone ahead. Someone who reaches the bottom waits there, and starts again only when both ends of their route are over 350 m from you.

## Snowy weather

1. The clear sky's light on level ground is added up. 42% of it is spread evenly over the sky, mostly greyed, with a trace of sun left to shape the snow.
2. The air takes 3.9/700 of the light per metre, so things fade out by about 700 m.
3. Up to 9,000 flakes (4,000 on a phone) fill a 26 m box that travels with the camera. Each is drawn as the streak it would leave in 1/70 s, so riding fast makes them fly at you.

4. While it falls, one number climbs from 0.12 to 1 over about two minutes. It whitens everything that faces up, deepens the snow on lodge roofs by up to 0.3 m, and fills in groomer lines and old tracks. Real snow would take hours. Clear weather takes it all away at once.

It works with each time of day, and nothing extra is downloaded.

## Clouds, fog and wind

A third choice of weather. All of it is invented, nothing is downloaded, and it changes neither the snow nor how you ski, so times still compare.

1. **Clouds** come from one map of piled-up heaps, big ones carrying smaller ones, made in the browser a piece at a time once everything else is in. It lies 4,300 m above the sea and drifts at 14 m/s with the usual wind. A block of round billows eats into the heaps' sides, at two sizes, so they bulge and curl. Their feet stay flat.
   - Looking into clouds properly is slow: 56 looks along each line of sight (36 on a phone), and from each of those four more toward the sun. So it isn't done for every picture. The whole sky is painted on a dome 2,048 dots across (1,024 on a phone), one strip of 128 per picture.
   - There are two domes. One shows while the other is painted, and then they trade places over 1.6 seconds. In between, the sky is shifted to where the clouds have drifted to.
   - If the camera jumps, the next dome is hurried along. If the sun does, all of it is painted at once.
   - Each line of sight starts at a slightly different depth, or the looks would show as layers. That leaves a fine grain, so the shading is averaged over a few dots. The outline is not.
   - The ground looks up at the same map toward the sun, so a cloud and its shadow belong together.
2. **Fog** lies across the middle of the run you are on, about a tenth of its drop deep, and drifts up and down. Its thickness follows 1/cosh² with height, because that adds up exactly along any line of sight: no steps are needed. At its thickest you see about 130 m. It is only counted within 1,100 m of you, so the lake still shows over it from the top. Less sun reaches the snow below it. Its top rises and falls with the same map of lumps, which leaves wisps; within 20 m of you it is left level, so that the view doesn't flicker. On a phone it is level everywhere: with wisps, a simulated iPhone took 63 s to bring in everything, and without them 18 s.
3. **Wind** depends on how far you stand above the land 120 m around you, and comes in gusts. It is heard, thickens the snow blowing off the crests, and sends grains along the ground past you.

How much sun and air each surface gets is worked out at its corners, not at every pixel.

## Starting up

1. A tiny script asks for the data straight away, while the main program is still downloading.
2. The graphics card needs seconds to get ready to draw the land and trees on a first visit. That starts as soon as the program is there, with blank ground and a forest of no trees, and goes on while the data arrives.
3. The far ground, lake and sky come first. They make a still picture from 45 m above the start of the run, facing the lake. The path is worked out meanwhile, not after.
4. The fine ground, trees and town download meanwhile, and are added in short steps so the page still answers.
5. The ride starts when the path is ready and that picture has been drawn. It no longer waits for the trees: on a first visit they grow in a few seconds later, with their shadows, and nothing can be hit before then. The graphics card takes its jobs in order, so the trees are asked for only after the first picture. 
6. Everything else arrives while you ride, a group at a time. What everyone sees comes first: your own skis, town, lodges, lifts and other skiers. What few need comes last: gates, the ghost, lamp shadows, groomer, falling snow, birds. If you ask for one of those, it comes at once. Each is made ready by the graphics card before it is shown. Nothing can be hit before it can be seen.
7. Most of that wait is the graphics card's programs being made, so things share them: all people wear one, and lifts, gates, signs and the groomer share a few. Each thing's own place and colour is handed over as numbers instead. A first visit makes 31 instead of 52.

The trees are planted in the background while the ground downloads. That used to hold up the page for over a second.

If the graphics chip is taken away during any of this, the page says so and offers to load again.

## Phones

- On a small touch screen, close trees have fewer sprays on their branches, and trees change to pictures at 75% of the usual distance, from smaller pictures, and fewer pixels are drawn. The ground loses its finest detail at half the distance, clouds are painted with half the dots across, and fog lies level.
- Held upright, the view widens from top to bottom so that at least 38° shows from side to side, up to 74° in height.
- On any device set to reduce motion, pausing the ride also stops the lifts, the skiers and the snow.
- The screen is kept awake while the ride moves. If the phone takes the graphics chip away in the background, the page says so and offers to load again.

## The guide

Off until you turn it on. It names the peaks, towns, lifts and lake in view.

1. `build_places.py` keeps 196 peaks and 27 towns from OpenStreetMap, with the peaks' mapped heights. A peak more than 60 m above or below the measured ground at its place is left out: one of the two must be wrong.
2. For each place, a line is followed from your eye to its top. If the ground or a tree stands above the line, or the earth's curve hides it, it isn't named. Four of the places inside the picture are checked for each frame.
3. The names worth most come first: the lake, near lifts, towns, then high or near peaks. Up to seven are shown, four on a phone. Each takes the lowest free row over its place, and none lies over another.
4. In falling snow or fog, only things within 500 m are named.

On the map, each run's difficulty, length, drop, average steepness and steepest 50 m are shown. The difficulty is OpenStreetMap's. The figures come from the measured ground inside the detailed snow, so they can be lower than those of the whole run.

## Sound

Two streams of noise are filtered as they play. Wind gets louder and higher with speed. The skis hiss with speed, and more in a turn, and scrape when they slide sideways. A hit or hard landing is a short burst of low noise, a fall a longer one, and the gates are single soft notes. There are no recordings to download.

## Finding and drawing the trees

1. The 2022 lidar holds about 7 points per square metre here. Subtracting the ground from each gives height above ground.
2. The highest point in each half metre makes a canopy map. Every peak at least 2.5 m tall that stands clear of taller neighbours is a tree.
3. The canopy is divided among the peaks like land among river basins. Each share gives a crown width, held between 10% and 30% of the tree's height.
4. Anything within 1 m of the area's edge is dropped, since crowns cut off there leave false peaks. Anything within 6 m of a lift line is left out, since cables, chairs and towers look like trees to the lidar. A few hundred real trees may go with them. So are lone stray echoes, and tall things that rarely split a laser pulse, such as roofs and rock.

The points line up with the scene's ground to 0.01 m sideways and 0.06 m in height. Trees touching at the top can merge into one, and small ones under big ones are missed, so 132,633 is likely an undercount.

Shadows are drawn once per path into a half-metre map that stores how high the shade reaches above the snow. One map then shades both the snow and any branch below that height.

A tree whose branches come within 0.8 m of the camera's path is left out for that ride. None stands on the mapped run.

## The forest beyond the lidar

The lidar trees stop about 500 m from the run. Past them, the only guide is a map giving the share of each 30 m square under trees.

1. **To 1.8 km past the lidar area**, single trees are planted at random until each spot has the density the map asks for. Each borrows its size from a random lidar tree. There are about 406,000. They cast no shadows of their own; the snow among them is darkened evenly instead.
2. **Beyond that**, the ground is coloured as forest. The lower the angle you look from, the more the crowns hide the snow, so the share of dark colour depends on the view. The two overlap over 700 m.

The map reads low: where it says 30%, the lidar found 45% of the ground under branches. Both cover the area around the run, so the lidar sets the correction. The two agree square by square with a correlation of 0.68.

Past 1.4 km only every second tree is drawn, and past 2.6 km every fourth, each wider to match. 

## Drawing one tree

1. `foliage.js` grows four kinds: fir, pine, spire and dead. Each is a trunk with limbs, and each limb carries sprays of needles to both sides and one at its end, cut from one drawn picture. Snow lies on the upper sides.
2. When the page starts, each kind is photographed from 8 sides: once for what it is made of, once for which way each bit faces. That lets a picture be lit by any sun and gather snow like the tree itself.
3. Within about 42 m a tree is drawn whole. Beyond, it is one flat picture turned to the camera. Over the last 30% of the distance one fades into the other.

The thin tips of the branches are white with frost. Far off this wears away, between 60 and 420 m: tips and gaps run together there, so whole trees counted as tips and the hillsides turned grey. How see-through a tip is decides only how many of a pixel's samples it covers; it is kept out of the finished picture, which is solid. Before, the page's own pale background showed through every tree. By day that passed for snow; at night it glowed, and in fog the trees came out whiter than the fog.

## Colours and edges

Each surface works out its final screen colour itself, with WebGPU as well as without. Before, WebGPU drew raw light into a second picture and turned all of it into screen colours afterwards. That cost a pass over every pixel, and it smoothed edges in the wrong order: a dark branch against bright snow was mixed as light first, so the bright side won and the edge stayed jagged.

## Without WebGPU

The drawing is the same, by the same route. Trees change to pictures at 80% of the usual distance, and a desktop starts at 1.25 pixels per point instead of 1.5.

## Keeping frames even

1. Every tree's numbers stay on the graphics card in one texture. A frame sends only a list of which trees to draw, 0.3 to 0.4 MB at a time instead of 2.2 MB.
2. That list is made for a view 10° wider than the screen, so it stays good until the camera has moved 4 m or turned about 3°.
3. The next list is started halfway there and built over several frames. If the view swings fast, the rest is finished at once, so no tree goes missing.
4. On a computer with a fine screen and WebGPU, the auto setting starts at 1.5 pixels per point. It times how long the graphics card is busy, and goes up to 2 if that picture should fit with room to spare. It comes back if pictures slow down, if more than about one in eight comes late, or if the card is nearly always busy, and then waits four times as long before trying again.
5. When frames come too slowly, fewer pixels are drawn. If that isn't enough, distant trees thin out sooner and less snow falls, in two steps. A step that doesn't help is taken back.
6. People too far off to be about two pixels wide are not drawn.
7. Trees over 18 m away have straight, flat sprays, which takes about a fifth to a third of the faces.
8. At night, one test rules out every spot that no lamp can reach.
9. Lists of people, chairs, puffs and tracks are only sent to the graphics card when they have changed, and only the part in use.

## Groomed snow

1. For every 4 m near a green or blue run, `piste.js` stores how far down the run the spot is and how far to its side.
2. The shader turns those two numbers into slopes: fine ridges, a seam every 5.5 m between groomer passes, and pairs of ski grooves that wind down the run. Slopes change the light, not the ground.
3. Each mark fades out before it is finer than a pixel, so nothing shimmers.
4. Snow under trees, around buildings, on black runs and where two runs meet is left ungroomed, with long low wind drifts instead.

The runs' lines are mapped. The 26 m groomed width and every mark are invented.

## The town

OpenStreetMap gives about 9,300 buildings and the main roads. It has gaps, so some houses are missing. Each building is one plain box, shrunk to its outline's area. In the middle of Stateline, roof heights come from the lidar, and a hotel tower is split from the low casino around it. The tallest is 63 m. Elsewhere, most heights are a usual one for the building's size. The dark road picture is 8 m per dot.

## Data

| Tier | Spacing | Covers | Source |
| --- | --- | --- | --- |
| near | 1 m | 2.5 × 2.1 km around the run | USGS 3DEP 1 m lidar, CA_SierraNevada_B22 |
| mid | 8 m | 12 × 12 km | USGS 3DEP 1/3 arc-second |
| far | 40 m | 84 × 76 km | The same, reduced |

Finer tiers fade into coarser ones over their last 80 m and 400 m.

Heights are stored as misses from a flat-plane guess and gzipped. They are rounded to steps of 0.01 m near the run, 0.08 m in the middle and 0.4 m far off, and sky light to 128 steps. That tilts the ground by about a fifth of a percent, too little to see, and brings the data from 12.6 to 10.0 MB.

Positions are NAD83 / UTM zone 11N metres from a fixed origin.

Town: OpenStreetMap, December 2026, with USGS lidar heights at Stateline.

Tree cover: USDA Forest Service, 2021, in steps of 5% on the far tier's grid.

A traced path, the chosen run, best times, ghosts and the settings live in `localStorage`. Nothing else is kept.

## Decisions

| Chosen | Passed over | Why |
| --- | --- | --- |
| Three.js with WebGPU, WebGL 2 as fallback | Native Metal | Faster to change, and a link can be shared |
| CDLOD (Strugar, 2009) | One big mesh | 5 million lidar points is too many triangles; this draws detail only near the camera |
| Slopes in a texture | Normals per vertex | Full detail at any distance, and slopes average correctly when shrunk |
| Real trees from lidar points | Trees scattered by rule | The forest edges and gaps are Ridge Run's own |
| Shadows baked ahead of time | Live shadow maps | They reach 15 km without artefacts. A day that passes works out its own |
| Sound made from noise | Recordings | Nothing to download or license, and it follows the speed smoothly |
| Sky from scattering physics | A gradient or photo | The haze and the blue in shadows come from the same calculation, so they agree |
| Lake floor sloping down under a flat plane | A drawn shoreline | The real shoreline falls out of the terrain |
| A tone curve that keeps a little of the haze | Three.js's neutral curve as it is | That curve takes out the faint light over dark things, which made the lake and forest darker and richer than in photographs |
| Elevation profile as the scrubber | A plain progress bar | It shows the shape of the run and where you are on it |

The one non-obvious idea is the gaze that knows where the lake is. The obvious version points the camera straight ahead, which looks away from the lake for most of the first 900 m.

**Look.** Lettering (Overpass, drawn from US highway signs), the blue square and the thin inner border come from American trail signs. The map follows printed trail maps: relief lit from the north-west, green, blue and black runs, dashed lifts. Passed over: a dark glass panel with glowing controls.

**Whose work set the bar.** Filip Strugar for level of detail, Eric Bruneton for skies, Inigo Quilez for making terrain read as a place.

## Measured, worked out, invented

- **Measured:** heights, shoreline, lake level. The sun's position at each time is calculated.
- **Approximate:** sky and haze, snow and water reflectance, air refraction (a 15% larger Earth). Exposure is set by eye.
- **Measured in 2022:** each tree's place, height and crown width.
- **Approximate:** the amount of forest beyond the lidar area, from the cover map. Which spot each tree stands on is invented.
- **Mapped:** building outlines, roads, the runs' lines, and the lifts' lines, towers and seats.
- **Measured for 34 of 56 lift towers:** their height.
- **Measured for 175 buildings at Stateline, guessed for most others:** building heights.
- **Invented:** the moon, the stars and which lights are on at night; how a snowboard handles; where powder and ice lie and how they ski; medal times; moguls; the park and what tricks earn; the computer racers, their names and levels; the clouds, fog and wind; the headlamps and how far lamps and the town's glow reach; the ravens, blowing snow and groomer; the timed gates; falls; how fast snow settles; decks, signs and queues; grip and drag when steering; ski turns, changes of speed and sounds; the lodges' and lifts' looks and the lifts' speed; everyone skiing or riding a lift; the snowy weather; groomer lines, ski tracks, drifts, grain and sparkle; the kind and shape of each tree and the snow on it; building colours. Broad crowns are more often drawn as pines and slim ones as spires, but no species was measured. The haze is a third of the standard amount, for a clear winter day.

## Tested and measured

- `npm test`: path, level of detail (including cracks between squares), sky, unpacking, sharpness, and the real ride.
- On the real run, skied: eye 1.30 to 2.09 m above the snow, at most 2.89 m from the mapped line, 48 to 83 km/h, 155 s from top to bottom. A steady glide takes 156 s.
- Starting, against the version before, in turns, four goes each, on a 25 Mbit/s line made for the test and with nothing ready on the graphics card: first picture after 2.8 to 3.8 s, against 4.9 to 7.3; the ride after 5.9 to 6.8 s, against 9.1 to 13.4. On a return visit both took about 2 to 3 s, bar one old start of 5.6.
- Frames at 1280 × 657 with WebGPU, at three places, two goes each: 9.2 to 11.4 ms, against 8.3 to 9.9 for the version before. At night, one go: 10.3 to 11.1 ms.
- Frames at 640 × 480, at three places on the run, against the version before: 11.3, 11.4 and 8.8 ms against 11.0, 10.0 and 8.6 with WebGPU; 66, 56 and 37 against 53, 49 and 35 with WebGL 2. One pass each, not taken in turns.
- A scripted skier clears all four jumps at every steering setting. With the jumps in place it finished 21 of the 22 courses heading straight for each gate; on Skyline Trail that still leads into a tree, as before.
- Reduced motion: through a full spin the view turned at most 0.013 radians in a frame, while the body turned 0.24.
- WebGL 2 with the new trees and shorter way: 40 to 41 ms a frame at three places, at the 1280 × 960 it now starts with, against 52 to 75 ms at 1536 × 1152 before. Same window, but measured at different moments on a very busy Mac, so the share due to each change isn't known. WebGPU took 14 to 17 ms with the new trees.
- With the files on the same Mac, the ride started 3.4 s after the first half of the data arrived with WebGL 2 and 3.2 s with WebGPU. One run each; not yet measured on the live site.
- The automatic skier finishes all 22 courses, and the course worked out for each run in the list matched the one it gets when picked, on all 24. The list of bests filled in 4 to 8 s on a busy Mac.
- Heights: 0.054 m RMS from USGS's point service at 24 points.
- Download: the data files came to 12.6 MB and are now 10.0 MB. A packer written for the purpose (rANS coding) brought them to 8.4 MB, but unpacking took over three times as long and the ride started no sooner, so it was dropped.
- Start, on a line held to 25 Mbit/s and a very busy Mac, with the version before opened at the same moment. First visit, four pairs: 17.9, 17.2, 14.7 and 8.6 s, against 17.0, 15.9, 14.6 and 8.4 before. Return visit: 12.6, 5.0, 3.9 and 3.4 s, against 6.5, 5.6, 3.9 and 4.8. So the smaller download has not been shown to start the ride sooner; the Mac's other work decides it here.
- Frames at 1280 × 657 with WebGPU, in turns with the version before, at three places, twice: 10.7 to 13.4 ms by day against 10.3 to 12.7, and 12.0 to 14.0 at night against 11.3 to 13.2. That is about 0.4 ms more by day and 0.7 at night.
- Racers: with a rider going about gold pace among them, all five finished each of the five runs tried from the final line-up, roughly from gold to a little slower than bronze; on the shortest run, Milky Way Bowl, they were slower. All five together take 0.2 to 0.5 ms a frame.
- The park: a scripted skier reached all nine parts and slid both boxes and the rail without a fall, on skis and on a snowboard, at every steering setting.
- Download in the version before that: about 12.1 MB, and 0.37 MB for each other time of day picked.
- Turns, lodges and new light: no slowdown that stands out from the noise. In turns with the version before, a typical frame took 10 to 14 ms against 10 to 17 ms, on a very busy Mac.
- Lifts, skiers and snowfall add about 1 ms per frame, timed by switching them on and off in turn: 13.7 ms without, 14.7 with, 14.8 in snowfall (1300 × 975, window hidden, busy Mac).
- Steering, tracks, spray, decks and queues add about 0.4 ms to a typical frame (17.2 to 17.6 ms) and 2 ms to the slowest tenth (22.0 to 24.3), switched on and off in turn at 1540 × 1150 on a busy Mac. The steering itself takes about 0.01 ms.
- A scripted skier steering down Ridge Run took 212 s, at 43 km/h on average, and hit one thing.
- WebGL 2, at 1305 × 979 on a very busy Mac, three places on the run, two passes: 80, 65 and 47 ms a frame, then 84, 69 and 47, against 109, 91 and 81, then 128, 98 and 82 before. It now stores depth the other way round (nearest is 1), so the card can skip pixels hidden behind others. Where a browser can't do that, it falls back to the old way. WebGPU took 29, 25 and 16 ms on the same Mac.
- Planting the forest holds the page for about 0.17 s, against 1.66 s before; the rest runs in the background. Every tree lands in the same place.
- Return visit on the same busy Mac: the ride started after 6.2 to 17.6 s in eight goes, against 16.5 s before in one. The spread is what else the Mac was doing, so how much sooner it starts is still to be measured on a quiet one, as is a first visit.
- A pretend controller and a pretend phone sensor drove every control. No real controller or phone has been tried.
- Gates, better-shaped people and settling snow: no slowdown that stands out from the noise. Taken in turns with the version before at 1500 × 1000, a typical frame took 80.7 against 81.1 ms, then 177.1 against 174.7, on a Mac busy with other work (the same page took 14.4 ms in a quieter moment).
- A scripted skier raced all 22 courses and finished every one. It missed two gates, both on High Five, and took 257 s down Ridge Run. On Skyline Trail it had to follow the run between gates; heading straight for the next one took it into a tree. On every run offered, no trunk stands in a gate, the start or the finish. Ski Ways Glades and Backstroke have no room for a course.
- Setting up gates takes about 0.2 s, and changing run about 1.1 s.
- On the mapped run, no other skier's route comes within 3.6 m of the ride. In five simulated minutes, two skiers passed through each other once, 926 m from the camera.
- Safari on a simulated iPhone 17 Pro (iOS 26.5): loads, rides, turns sideways, and settings, snowfall, pinch, tracing and a saved path all work by touch. Steering with one finger works too.
- Sound at 60 km/h peaks at about a quarter of full scale, and is silent standing still.
- Tree shadow map: within 0.13 m of the tested formula, including at the edges of the area.
- Turn toward the lake with trees: 7.7° on average, against 7.2° from exact tree shapes; at most 3° apart.
- Drawing time per frame at 1536 × 864 and 1.25 pixel density on a Radeon Pro 5300M: typically 9 to 10 ms, with the slowest 3% at 12 to 18 ms. The version before was 7 ms, with the slowest 3% at 19 to 43 ms. Both were timed in turns, one frame at a time, with the window hidden and the Mac very busy; 60 fps allows 16.7 ms.
- Starting, from files on the same Mac: a first picture after 1.2 s, and the ride after 6.3 and 7.1 s. The version before showed nothing until the ride began, after 7.2 and 8.9 s. A real download adds its own time to both.
- Not drawing people too far off to see: a frame with few pixels (640 × 400) takes 3.0 ms on average, against 3.6 for the version before. With the least far-off detail it takes 2.5. At 1920 × 1200 the two versions took about the same, 11 to 13 ms, before that change.
- A scripted skier's race of 5:55 took 10.4 kB to keep. Choosing the shots for its replay took 0.17 s.
- In WebGL 2 the ghost, falls, replay and lift look the same as in WebGPU.
- The controls don't overlap at 320 × 640, 375 × 812, 667 × 375, 768 × 1024, 812 × 375, 950 × 700 or 1280 × 800, while riding, steering, at the bottom, in a replay, on a lift and at its top.

**Known limits.** Frame rate on screen has not been measured, and nothing has been tried on a real phone. In Low Power Mode, Safari on a Mac draws 30 pictures a second. The mapped line may be a few metres off the real run.
- Start, first visit, on a line held to 25 Mbit/s with nothing ready on the graphics card, in turns with the version before, twice: the ride began after 7.0 and 7.0 s, against 10.3 and 9.7. Trees stood 7.6 s later in one run. In that run no picture took longer than 0.37 s. Earlier, on a much busier Mac with both open at once, return visits took the same time as before.
- Frames at 1280 × 657 with WebGPU, in turns with the version before, at three places, three times, middle values: 11.6 ms on a clear day against 11.5; 13.3 with clouds, fog and wind; 14.4 on a clear night against 13.4; 16.9 on a night with clouds and fog. The last is just over what 60 pictures a second allow.
- Frames with WebGL 2 at 1088 × 558: 25 ms by day and 30 at night, against 27 and 31 before; 26 and 30 with the new weather. Measured before the last change to how tree edges are drawn.
- Racers' levels, on the cup's three runs, from the simulation: easy 49 to 53, 77 to 97 and 110 to 117 s; medium 41 to 43, 70 to 78 and 90 to 92; hard 38 to 41, 64 to 72 and 82 to 87. The gold, silver and bronze times are 43/48/57, 67/76/90 and 81/91/108. On the first and last run, easy was tried with a pace very slightly slower than the one kept.
- A scripted skier raced a whole cup in the page at phone size, jumping to each finish; the points, the final table and the kept place were right. It also skied two of the three races from the top.
- Frames at 1280 × 657 with WebGPU against the version before, opened in the other order: 13.6 ms by day against 14.0, 15.6 with weather against 15.9, 14.9 at night against 15.2, and 17.8 on a night with weather against 17.3. The page opened last always comes out quicker, so they count as equal.
- With edges that grip and let go, the automatic skier finishes every course on skis and on a board. Most paces moved by less than 7%, but Double Down, a mogul run, went from 35 to 45 s. Medal times follow. Best times from before are kept.
- Safari on a Mac loads and rides without errors. On a simulated iPhone 17: by day and on a night with weather, upright and sideways, with place names, and a race started and steered by touch. One earlier build lost its picture there on a night with weather, on a very busy Mac. The lighter clouds and fog came after that, and it has not happened since, in two goes; what set it off isn't known for certain.
- First visit with nothing ready on the graphics card, against the version before, one after the other on a very busy Mac, one run each: riding after 7.1 and 7.0 s; lifts, people and town in after 36.8 s against 87.7; 25.8 s of processor time spent making graphics programs, against 62.7.
- Night with the new clouds and fog, WebGPU, against the version before in the same run: 18.2 ms a frame against 23.6 (best 17.3 against 19.5), on a very busy Mac. In an earlier pair, 18.8 against 19.9. That is still over the 16.7 ms that 60 pictures a second allow.
- Trips: every one tried in the tests goes down on snow, keeps to the difficulty chosen and stays on the detailed snow. In the page, trips were ridden and skied, jumping to the end of each part, with WebGPU, and skied at phone size with WebGL 2.
- On a simulated iPhone 17 the page loaded, rode the whole run, and kept its picture for 40 s on a night with the new clouds and fog.
- Going to the start of a race held a simulated iPhone's page for about 2.4 s each time. It is now 0.2 s, or two holds of 0.4 and 0.2 s the first time, as what one can run into is listed only once.
- Frames at 2160 × about 1300 with WebGPU, the graphics card's own time, in turns with the version before, on a busy Mac: 15.4 ms on a cloudy night against 17.2, and 12.6 on a clear day against 13.6. The lake and the passing day add nothing that stands out from the noise.
- A day that passes, at an iPhone's size on a heavily loaded Mac, over 25 swaps of hill shadows: a picture takes 6.4 ms of script while a swap is under way and 4.9 ms otherwise (middle values). The slowest 1% took 65 ms or more against 47, so most long waits there come from the busy Mac. Not yet measured on a quiet one, or on a phone.
- Hill shadows against the maps baked by separate code, at 8:30 and 16:50: under 0.5% of spots differ (up to 1.5% with the quicker way phones use). Halfway between two bearings, against the exact answer: 0.8% of spots near the run are wrong in mid-morning, and 3.8% late in the afternoon.
- One bearing takes about 1.9 s of processor time in the background, and about 1.2 s the quicker way, about once every 25 s of riding. On a very busy Mac each took 6 to 8 s or more to come, and after a jump in time the shadows were wrong until then.
- At an iPhone's size, drawn by this Mac's graphics card with WebGPU: 4.8 ms on a clear day and 5.6 on a cloudy night. This says what costs most, not how fast a phone is.
- A scripted skier passed all five lessons in the page.
- With clouds of real depth, fuller trees and no pass over the whole screen, a picture at 2160 × about 1300 takes about as long as in the version before. Three goes in turns, on a very busy Mac: 8.5, 9.3 and 15.2 ms on a clear day against 9.1, 11.7 and 13.9; 13.1, 13.5 and 12.8 with moving weather against 11.9, 14.3 and 12.4. At an iPhone's size the goes differed too much to tell them apart.
- With less frost far off and new gloves and sleeves, against the version before, two goes in turns: 9.1 and 8.9 ms on a clear day against 9.1 and 9.0; 14.0 and 12.9 with moving weather against 14.5 and 12.1.
- The auto setting going up to 2 pixels per point was seen in the page only with the graphics card reported as free. On the busy Mac it was built on, it rightly stayed at 1.5.
- Data sent to the graphics card per picture, in one check: 60 kB, against 737 kB before.
- One strip of the cloudy sky takes about 0.4 ms of the graphics card's time, and the whole dome 11 to 19 ms.
- While the domes trade places, the sky never changed by more than 0.08 of 255 from one picture to the next, against 0.07 typically.
- The lake at midday, in the spot measured before: 34, 75, 125, against 35, 83, 139 before and 35, 71, 111 in a photograph.
- The day log was ridden, skied and taken up a lift in the page, at desktop and phone size. Pausing, loading again, a new day and both delete buttons work. This version has not been tried on a simulated or real iPhone.

## Privacy and security

There are no accounts, no personal data, no analytics and no third-party requests. The page's security policy allows only its own files. Saved paths, ghosts and days are checked before use, since anything can be put in `localStorage`. The feedback link opens GitHub, where a person chooses what to send.

## Later steps, and what they would change

- **More times of day:** add one to `OTHER_TIMES` in `tools/build_terrain.py`, rebuild, and add it to the page's list. A day that passes needs none of them.
- **Runs further out:** the near tier would need to be split into tiles once it passes about 3 × 3 km.
