// Starts the app and connects the scene, the ride, the map and the controls.
import './style.css';
import { Day, ENDS, PACE, STARTS, clockTime, unpackSkies } from './day.js';
import { growForest } from './forest.js';
import { FEEL, FreeSki, GEAR, solids } from './free.js';
import { PENALTY, Race, clock, setCourse } from './gates.js';
import { Ghosts, Tracer, compare, fits, ghostAt, pack, unpack as unpackGhost } from './ghost.js';
import { Tilt, readPad, shake } from './lean.js';
import { SPEED as LIFT_SPEED, liftsFrom, runsFrom } from './lifts.js';
import { fetched, letGo as dropEarly } from './fetched.js';
import { loadGround } from './load.js';
import { DayLog, dateOf, summed } from './log.js';
import { courseOfTheDay, medalFor, pace, targets, withoutOldDays } from './medals.js';
import { TrailMap, dayPicture } from './map.js';
import { LIMITS, joinUp, placeNear, planTrip, spotsOf, tell } from './trip.js';
import { Guide, gather } from './guide.js';
import { CRUISE, Ride, RidePath, lakeFinder, resample, steepness, wrap } from './path.js';
import { listRuns } from './runs.js';
import { EARTH_CURVE, RidgeScene } from './scene.js';
import { Sharpness } from './sharpness.js';
import { loadSky } from './sky.js';
import { Sound } from './sound.js';
import { gunzip, unpackSuns } from './terrain-data.js';
import { loadTown } from './town-data.js';
import { HOME, PUSH } from './jumps.js';
import { Tally } from './tricks.js';
import { fromHash, holdsRace, toHash } from './share.js';
import { LESSONS, Lesson, bestStart } from './lessons.js';
import { FreeCamera, ZOOM } from './photo.js';
import { LEVELS, Rivals } from './rivals.js';
import { Cup, POINTS, RUNS as CUP_RUNS } from './cup.js';
import { Film, Follower, filmRun, track } from './watch.js';

const $ = (id) => document.getElementById(id);
const RAD = Math.PI / 180;
const LOOK = { yaw: 110 * RAD, pitch: 25 * RAD };
const TOUCH = matchMedia('(pointer: coarse)').matches; // a finger, not a mouse
const SMALL = TOUCH && Math.min(screen.width, screen.height) < 900; // phones and tablets have less to draw with
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULTS = { speed: Math.round((CRUISE * 3.6) / 5) * 5, ski: !calmMotion, guide: false, lean: true, grain: true, sound: false, tilt: false, steering: calmMotion ? 'relaxed' : 'balanced', gear: 'skis', gates: false, crowd: 'none', headlamp: true, outside: false, time: 'midday', weather: 'clear', quality: 'auto' };
const STORE = 'ridge-run';
const SHORTEST = 100; // metres
const BRIGHTER = { morning: 1.6 }; // set by eye: most of the run is still in shade at 8:30
const OPENING_HEIGHT = 45; // metres above the start, for the picture shown while the trees arrive
const GLIDE_BACK = 1.6; // seconds for the camera to move across to the guided ride
const PUSH_OFF = 3; // metres per second to start with, so that the first turn answers at once
const STICK = 80; // pixels a finger slides for the hardest turn
const AT_THE_BOTTOM = 12; // metres from the end of a run at which it counts as finished
const TO_THE_LIFT = 330; // metres from the end of a run to a lift that can be taken back up
const BESIDE_LIFT = 40; // metres from a lift's bottom at which it can be boarded partway down a run
const HEAD_OVER_SEAT = 0.95; // metres
const STEP_BACK = 0.9; // seconds for the camera to move out behind the skier, or in again
const HARD_TURN = 5 * RAD; // lean at which the skis are loudest
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The camera's pitch. Looking partly along the slope keeps both the snow ahead and the far mountains in frame. */
const tilt = (slope, aside, more) => clamp(slope * 0.55 * Math.cos(aside) - 0.02 + more, -70 * RAD, 60 * RAD);
const metres = (v) => `${Math.round(v).toLocaleString('en-US')} m`;
const km = (v) => `${(v / 1000).toFixed(2)} km`;

function readStore(tier, runs) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
    const settings = { ...DEFAULTS };
    if (Number.isFinite(saved.speed)) settings.speed = clamp(saved.speed, 20, 90);
    for (const k of ['ski', 'guide', 'lean', 'grain', 'sound', 'tilt', 'headlamp', 'outside']) if (typeof saved[k] === 'boolean') settings[k] = saved[k];
    if (calmMotion) settings.ski = false; // can still be turned on for this visit
    if (['morning', 'midday', 'sunset', 'night', 'day'].includes(saved.time)) settings.time = saved.time;
    if (Object.hasOwn(LEVELS, saved.crowd)) settings.crowd = saved.crowd;
    else if (saved.crowd === true) settings.crowd = 'medium'; // from before there was a choice
    if (['clear', 'snow', 'moving'].includes(saved.weather)) settings.weather = saved.weather;
    if (['auto', 'sharp', 'fast'].includes(saved.quality)) settings.quality = saved.quality;
    if (Object.hasOwn(FEEL, saved.steering)) settings.steering = saved.steering;
    if (Object.hasOwn(GEAR, saved.gear)) settings.gear = saved.gear;
    const run = runs.find((r) => r.name === saved.run) ?? runs[0];
    // Best times, by run and the number of gates it had, so that a changed course starts afresh.
    const best = {};
    if (saved.best && typeof saved.best === 'object') for (const [k, v] of Object.entries(withoutOldDays(saved.best, courseOfTheDay(new Date(), runs).key)).slice(-100)) if (Number.isFinite(v) && v > 5 && v < 36000) best[k] = v;
    const good = Array.isArray(saved.path) && saved.path.length > 1 && saved.path.length < 2000 &&
      saved.path.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && tier.inset(...p) > 10) &&
      resample(saved.path, 1).length >= SHORTEST;
    const tricks = Number.isFinite(saved.tricks) && saved.tricks > 0 && saved.tricks < 1e6 ? Math.round(saved.tricks) : 0;
    const cups = Object.fromEntries(Object.keys(LEVELS).map((level) => [level, saved.cups?.[level]]).filter(([, place]) => Number.isInteger(place) && place > 0 && place < 7));
    return { learned: new Set(Array.isArray(saved.learned) ? LESSONS.map((l) => l.id).filter((id) => saved.learned.includes(id)) : []), settings, cups, mine: good ? saved.path : null, own: good && saved.own !== false, run, best, tricks };
  } catch {
    return { learned: new Set(), settings: { ...DEFAULTS }, cups: {}, mine: null, own: false, run: runs[0], best: {}, tricks: 0 };
  }
}

const LOG = `${STORE}-day`; // where the log of one's day is kept
/** What is stored there, or null. Private windows can refuse storage; then it just isn't remembered. */
const stored = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // as above
  }
};
const forgetStored = (key) => {
  try {
    localStorage.removeItem(key);
  } catch {
    // as above
  }
};

const checking = import.meta.env.DEV || new URLSearchParams(location.search).has('check'); // ?check opens the scene to the console
let lost = false; // whether the graphics chip dropped the picture
let failed = false; // whether starting up went wrong
let trouble = 'load'; // tells the error screen what start-up was busy with: 'load' or 'draw'
const pause = new MessageChannel();
/** Lets the browser draw and answer between two long pieces of work. A timer would be held back in a hidden tab. */
const breathe = () => new Promise((done) => {
  pause.port1.onmessage = done;
  pause.port2.postMessage(0);
});

async function main() {
  const lap = (name) => checking && performance.mark(name);
  const base = new URL(`${import.meta.env.BASE_URL}data/`, location.href).href;
  const fetchList = (name) => fetched(`${base}${name}.json`).then((r) => {
    if (!r.ok) throw new Error(`Could not load ${name}.json`);
    return r.json();
  });
  const scene = new RidgeScene($('view'), SMALL);
  const sound = new Sound();
  let awake = null; // the hold on the screen, see stayAwake()
  $('reload').addEventListener('click', () => location.reload());
  // A phone may take the graphics chip away from a page left in the background, even while it loads.
  scene.onLost = () => {
    lost = true;
    scene.renderer.setAnimationLoop(null);
    sound.turn(false);
    awake?.release?.();
    awake = null;
    $('ui').hidden = $('gauge').hidden = $('settings').hidden = $('map').hidden = $('next').hidden = $('friend').hidden = $('finish').hidden = $('loading').hidden = $('lessons').hidden = $('photo').hidden = true;
    $('growing').hidden = true;
    $('opening').hidden = false;
    $('opening').classList.remove('gone');
    $('opening-says').textContent = 'The graphics chip dropped the picture. This can happen after a while in the background.';
    $('reload').hidden = false;
    $('reload').focus();
  };
  const card = scene.start().catch((error) => {
    trouble = 'draw';
    throw error;
  });
  // First what the far view needs. The fine ground, trees and town follow, while the mountain is already in view.
  const lists = Promise.all([fetchList('trails'), fetchList('lifts'), loadSky(`${base}sky.bin`), gunzip(`${base}cover.bin`)]);
  lists.catch(() => {}); // dealt with where it is waited for
  const ground = await loadGround(base, (share) => ($('loading').value = share * 0.9));
  const rest = ground.arrived.then(() => lists).then(([trails, , , cover]) => Promise.all([ground.refine(), ground.sow(cover, trails.lifts), loadTown(`${base}town.bin`)]));
  rest.catch(() => {});
  rest.then(() => lap('rest in'), () => {});
  // The graphics card gets ready to draw all this before any of it is here.
  const primed = card.then(() => {
    if (lost) return;
    trouble = 'draw';
    scene.lay(ground.blank);
    trouble = 'load';
  });
  const [[trails, lifts, sky, cover], terrain] = await Promise.all([lists, ground.terrain, primed]);
  if (lost) return;
  lap('first half in');
  const height = (x, z) => terrain.heightAt(x, z);
  let runs = listRuns(trails, terrain.near, height);
  // mine: the last path traced, kept while mapped runs are ridden. traced: the same when it is being ridden, or null.
  let { settings, cups, mine, own: onMine, run, best, tricks, learned } = readStore(terrain.near, runs);
  let traced = onMine ? mine : null;
  let trip = null; // { from, to, parts, k: which part is under way, left: whether it was given up, moved: when it last went on to the next }. On snow, `traced` is that part's path.
  const save = () => {
    $('forget').textContent = 'Delete my path, times, day and settings';
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...settings, path: mine, own: Boolean(traced && traced === mine), run: run.name, best, tricks, cups, learned: [...learned] }));
    } catch {
      // Private windows can refuse storage; the ride still works, it just isn't remembered.
    }
  };

  // ---- Time of day ----
  let hour = 'midday';
  let minute = STARTS; // of the day that passes, while hour is 'day'
  const arriving = {}; // one download per time, however often it is asked for
  const fetchTime = async (name) => {
    if (name === 'midday') return scene.midday;
    if (name === 'night') return scene.moonlight;
    if (name === 'day') {
      const skies = await gunzip(`${base}day.sky.bin`);
      return new Day({ meta: terrain.meta, skies: unpackSkies(skies, sky.balance), moon: scene.moonlight, bright: BRIGHTER.morning });
    }
    const [suns, light] = await Promise.all([gunzip(`${base}${name}.sun.bin`), loadSky(`${base}${name}.sky.bin`, sky.balance)]);
    return { sun: terrain.meta.times[name], sky: light, planes: unpackSuns(suns, terrain.tiers), brighter: BRIGHTER[name] };
  };
  function showClock() {
    $('passing').hidden = hour !== 'day';
    const shows = clockTime(minute);
    if ($('day-clock').textContent !== shows) $('day-clock').textContent = shows;
  }
  /** The day goes on for as long as one rides. */
  function passTime(dt) {
    if (hour !== 'day' || minute >= ENDS) return;
    minute = Math.min(ENDS, minute + dt * PACE);
    scene.passTo(minute, dt);
    scene.dusk = scene.passing.now.lit > 0;
    showClock();
  }
  const isDark = () => (scene.passing ? scene.passing.now.lit > 0.4 : hour === 'night');
  let choosing = null; // the time of day on its way
  async function chooseTime() {
    const wanted = settings.time;
    $('time-says').textContent = wanted === hour ? '' : 'Loading';
    $('camera').disabled = wanted !== hour; // a photo has to know what light to put back
    if (wanted === hour) {
      if (choosing) scene.coming = choosing = null; // back to what it was
      return;
    }
    if (choosing?.wanted === wanted) return;
    const mine = (choosing = { wanted });
    try {
      const light = await (arriving[wanted] ??= fetchTime(wanted));
      if (choosing !== mine) return; // another was picked meanwhile
      if (wanted === 'day') {
        minute = STARTS;
        if (!(await scene.letPass(light, () => minute))) return; // another was picked meanwhile
      } else scene.setTime(light);
      hour = wanted;
      scene.dusk = hour === 'sunset' || hour === 'night'; // when the groomers are out
      showClock();
      $('time-says').textContent = '';
      $('camera').disabled = false;
    } catch (error) {
      delete arriving[wanted];
      console.error(error);
      if (choosing !== mine) return;
      settings.time = $('time').value = hour;
      $('time-says').textContent = "Couldn't load. Try again.";
      $('camera').disabled = false;
    } finally {
      if (choosing === mine) choosing = null;
    }
  }

  // Phones have very fine screens and small graphics chips, so there each step draws fewer of the pixels.
  const QUALITY = SMALL ? { sharp: () => Math.min(2.5, devicePixelRatio), fast: () => 1, auto: () => Math.min(1.7, devicePixelRatio) } : { sharp: () => Math.min(2, devicePixelRatio), fast: () => 0.75, auto: () => Math.min(scene.slower ? 1.25 : 1.5, devicePixelRatio) };
  let chosen;
  let sharpness;
  let display;
  let monitor;
  function choosePixels() {
    chosen = settings.quality;
    display = devicePixelRatio;
    monitor = screen.width * 1e5 + screen.height;
    scene.pixelRatio = QUALITY[chosen]();
    // With room to spare it goes as far as 'sharp'. Not on a phone, for the battery's sake.
    sharpness = chosen === 'auto' ? new Sharpness(scene.pixelRatio, SMALL || scene.backend !== 'WebGPU' ? scene.pixelRatio : QUALITY.sharp()) : null;
    scene.setLevel(chosen === 'fast' ? 1 : 0);
    scene.resize();
  }
  // ---- The first picture: a still of the bare mountain, from high above where the ride begins ----
  trouble = 'draw';
  scene.pixelRatio = 1;
  const landing = scene.land(sky, cover);
  let still;
  const lookOut = () => {
    if (lost) return;
    const [[x, z], next] = traced ?? run.line;
    const y = height(x, z) + OPENING_HEIGHT;
    const yaw = lakeFinder(terrain)(x, y, z)?.bearing ?? Math.atan2(next[0] - x, -(next[1] - z));
    still = { x, y, z, ground: y - OPENING_HEIGHT, yaw, pitch: -0.13, roll: 0 };
    scene.render(still);
  };
  let rolling = false; // once the ride draws every frame
  let pictured = false; // once there is a first picture
  addEventListener('resize', () => {
    if (!pictured) return;
    if (devicePixelRatio === display) scene.resize();
    else choosePixels();
    if (!rolling) lookOut();
  });
  // The graphics card can take seconds to get ready for this. The rest of the mountain is put together meanwhile.
  const first = landing.then(async () => {
    if (lost || failed) return;
    choosePixels();
    if (settings.weather !== 'clear') scene.setWeather(settings.weather);
    await chooseTime();
    if (lost || failed) return; // the page says so, and mustn't be covered up
    pictured = true;
    lookOut();
    lap('first picture');
    $('loading').value = 1;
    $('opening').classList.add('gone');
    setTimeout(() => ($('opening').hidden = $('opening').classList.contains('gone')), 800);
    $('growing').hidden = false;
  });
  first.catch(() => {}); // dealt with where it is waited for

  // ---- The rest of the mountain ----
  trouble = 'load';
  const [putFine, sown, town] = await rest;
  trouble = 'draw';
  lap('second half in');
  putFine();
  scene.refine();
  runs = listRuns(trails, terrain.near, height);
  run = runs.find((r) => r.name === run.name) ?? runs[0];
  if (pictured) lookOut();
  await breathe();
  const { bumpyAt } = terrain.near;
  const forest = growForest(sown, cover, terrain, trails.lifts, town);
  lap('forest');
  await breathe();
  const lakeAt = lakeFinder(terrain, forest);
  let begin; // sets out the path, once everything the page needs for it is known
  let planted; // settles when the trees stand, which on a first visit can be seconds after the ride has begun
  const ready = new Promise((done) => (planted = scene.grow({ forest, trails, lifts, town }, breathe, () => done(begin()))));

  // ---- The ride ----
  let path;
  let ride;
  let playing = !calmMotion;
  const look = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, held: false, released: -1e9 };
  const pose = {}; // the rider's own eyes
  const seen = {}; // the camera: the same, unless it watches from outside

  const feel = {};
  let clicked;
  let skied;
  let nudge = 0; // radians the view is still behind, after a better look at where the lake is
  const bothWays = (points) => [false, true].map((way) => new RidePath(points, height, null, way, bumpyAt).line);
  const usePath = (points) => {
    today = cup = null;
    clicked = points;
    // Clear of trees for both ways down, so switching between them changes only the camera.
    const both = bothWays(points);
    forest.clear(both.flat());
    forest.mapSight();
    putAway();
    stopSteering();
    film.clear();
    planCourse();
    scene.pathChanged(both.flat(), course, traced || run.colour === 'black' ? null : run.line);
    handBack = 0;
    path = ride = null; // so that the lake is looked for from the top of the new one
    chooseWay();
    ride = new Ride(path.length);
    trailMap.setPath(points, path.traced, trip);
  };
  /** Skied, with turns and changes of speed, or a steady glide. */
  function chooseWay() {
    skied = settings.ski;
    const share = path && ride ? ride.s / path.length : 0;
    // Looking for the lake takes long, so first only from where the ride is; the rest follows while it goes on.
    const here = share * (path?.length ?? 0);
    path = new RidePath(clicked, height, lakeAt, skied, calmMotion ? null : bumpyAt, [here - 150, here + 500]);
    const [current, rest] = [path, path.looking()];
    const next = () => {
      if (path !== current) return;
      const before = path.at(ride.s, {}).lakeYaw;
      if (!rest.next().done) return void setTimeout(next, 16);
      nudge += before - path.at(ride.s, {}).lakeYaw;
    };
    setTimeout(next, 16);
    if (ride) {
      const { v } = ride;
      ride = new Ride(path.length);
      Object.assign(ride, { s: share * path.length, v });
    }
    drawProfile();
  }

  // ---- What one is doing: sitting back, skiing, racing or jumping ----
  let mode = 'ride';
  const MODES = ['ride', 'ski', 'race', 'jumps'];
  const modeButtons = [...document.querySelectorAll('#modes button')];
  /** Put the gates up or take them down. */
  function setGates(up) {
    if (settings.gates === up) return;
    settings.gates = up;
    if (!up) today = cup = null;
    planCourse();
    scene.setGates(course);
  }
  function setMode(next) {
    if (next === 'race' || next === 'jumps') return veil(() => begins(next)); // these start somewhere else
    if (next === mode && steering === (next !== 'ride') && !lesson) return view.focus({ preventScroll: true });
    begins(next);
  }
  function begins(next) {
    putAway();
    lesson = null;
    // A race is on a run of its own, not on part of a trip.
    if (trip && next === 'race') chooseRun((trip.parts[trip.k].runs ?? []).find((r) => runs.some((q) => q.name === r.name))?.name ?? run.name);
    mode = next;
    $('finish').hidden = $('lessons').hidden = true; // if it opens again, it is for this
    $('ui').classList.remove('done');
    setGates(next === 'race');
    showRun(); // it may have been the course of the day
    if (next === 'ride') backToTheRide();
    else if (next === 'ski' && steering) {
      race = ghost = null; // skis on from here, without the clock
      showRace();
      view.focus({ preventScroll: true });
    } else if (next === 'ski') startSteering();
    else startAgain();
    showButton();
  }
  /** From the start of whatever one is doing. */
  function startAgain() {
    $('lessons').hidden = true;
    if (lesson) return takeLesson(lesson.k);
    if (cup && mode === 'race' && race?.state === 'finished') return nextInCup(); // once finished, it counts
    if (mode === 'jumps') return toTheJumps();
    if (trip?.parts[trip.k].lift && !trip.left) return goOn(trip.k);
    putAway();
    if (mode === 'race' && !course.length) {
      begins('ski');
      [flash, flashing] = ['There is no room for gates on this run, so just ski it.', 6];
      return;
    }
    toTheTop();
  }
  /** On another run: the same thing there, if it can be done there. */
  function carryOn() {
    if (mode === 'jumps' && (traced || run.name !== HOME)) mode = 'ski';
    startAgain();
  }
  for (const button of modeButtons) button.addEventListener('click', () => setMode(button.dataset.mode));

  // ---- Timed gates ----
  let lesson = null; // the one being taken
  let race = null; // the go in progress, only while steering with gates up
  const ghosts = new Ghosts();
  ghosts.kept = withoutOldDays(ghosts.kept, courseOfTheDay(new Date(), runs).key);
  let ghost = null; // the best go at this course so far, skied again beside this one
  let tracer = null; // writes this one down
  let rivals = null; // computer racers in this race, or null
  let rival = null; // a friend's go, from a link: {course: its name, ghost}
  let friendly = false; // whether the ghost is theirs
  let course = [];
  let today = null; // {key, run, vary} while on the course of the day
  let aims = []; // the time for each medal on this course
  let courseLine = []; // the middle of the run it is on
  let courseLong = 0; // metres of path it runs down
  let touching; // finds anything solid near a spot, made on first use
  const solid = () => {
    if (touching) return touching; // asked for at thousands of spots at a time, and listing what is there is slow
    const { posts, boxes } = scene.obstacles;
    return (touching = solids(forest, posts, boxes));
  };
  const open = (x, z) => forest.topAt(x, z) < 0.3 && !solid()(x, z).length && !scene.inPark(x, z);
  /** The gates down a line of points, and how long that line is. */
  function gatesDown(points, vary) {
    const line = new RidePath(points, height);
    return { gates: setCourse(line.line, line.step, height, open, vary), long: line.length, line: line.line };
  }
  const laid = new Map(); // courses on runs other than the one being skied
  /** The gates there will be on a run once it is picked, when its own trees are cleared. */
  function gatesOn(on, day = '', vary) {
    const key = `${on.name}|${day}`;
    if (!laid.has(key)) laid.set(key, forest.asIfCleared(bothWays(on.line).flat(), () => gatesDown(on.line, vary)));
    return laid.get(key);
  }
  const paces = new Map(); // seconds the automatic skier takes, by course
  function aimsFor(name, gates, line, gear = GEAR[settings.gear]) {
    if (!paces.has(name)) paces.set(name, pace(gates, line, height, (x, z) => scene.snow.asGroomed(x, z), gear));
    return targets(paces.get(name));
  }
  /** Work out gates for the path, or none when they aren't wanted. They run straight down it, whichever way the guided ride goes. */
  function planCourse() {
    race = rivals = null;
    course = [];
    if (!settings.gates) rival = null; // taking the gates down ends a friend's race
    else {
      const { gates, long, line } = gatesDown(clicked, today?.vary);
      [course, courseLong, courseLine] = [gates, long, line];
    }
    showRace();
  }
  /** What a best time is kept under. A traced path is known by its length and ends, so another one doesn't share its time. */
  const boarding = () => settings.gear === 'board';
  /** Skis and a snowboard each have their own times. */
  const nameOf = (what, gates, board = boarding()) => `${what}, ${gates.length - 2} gates${board ? ', on a board' : ''}`;
  const courseName = (board) => nameOf(today?.key ?? (traced ? `own ${Math.round(courseLong)} ${traced[0]} ${traced.at(-1)}` : run.name), course, board);
  /** Line up at the start, with the ghost if there is one. */
  function lineUp() {
    result = null;
    if (cup?.over) leaveCup();
    race = course.length ? new Race(course) : null;
    if (race) race.board = boarding();
    if (race) aims = aimsFor(courseName(), course, courseLine);
    if (race) scene.groom(); // every go on the same snow, or a best time would mean little
    tracer = race && new Tracer();
    friendly = Boolean(race && rival && rival.course === courseName(false)); // whichever each of them rides
    ghost = race && (friendly ? rival.ghost : ghosts.of(courseName(), course));
    if (ghost && !friendly) ghost.board = boarding();
    const against = cup?.level ?? settings.crowd;
    rivals = race && against !== 'none' ? new Rivals(course, courseLine, { heightAt: height, touching: hits, inset: (x, z) => terrain.near.inset(x, z), snowAt: (x, z) => scene.snow.at(x, z, true) }, open, against) : null;
    scene.marks.liftRacers();
  }
  /** Anything solid, once it can be seen: trees, lodges and lifts are drawn a little after the ride starts. */
  const hits = (x, z) => {
    const all = solid()(x, z);
    return scene.furnished ? all : all.filter((t) => t.tree !== undefined && scene.planted.value);
  };
  const nth = (n) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
  let tally = new Tally(); // of this run's jumps
  /** Down from a jump: count it, and say what it was worth. */
  function landed() {
    const { turned, held, built, slide } = free.landed;
    // Bumps throw one up all the time; only the jumps and real tricks count, and not in a race.
    if (race || !(built || slide || Math.abs(turned) > 1.6 || held > 0.3)) return;
    const { says, points } = tally.add(free.landed, free.fallen > 0, free.clock);
    [flash, flashing] = [says, 5];
    if (points > 0) sound.chime('passed');
    if (tally.total > tricks) {
      tricks = tally.total;
      save();
    }
    showRace();
  }
  let cup = null; // the cup being raced, or null
  let result = null; // the race just finished: its time, and what to say about it
  let flash = ''; // the last thing the course said, and for how much longer it stays up
  let flashing = 0;
  function showRace() {
    const taught = lesson && steering && !replay;
    $('race').hidden = !race && !(steering && tally.count && !replay) && !taught;
    if (taught) {
      if ($('clock').textContent !== lesson.name) $('clock').textContent = lesson.name;
      if ($('race-facts').textContent !== lesson.progress) $('race-facts').textContent = lesson.progress;
      return;
    }
    if (!race) {
      if ($('race').hidden) return;
      const [points, facts] = [`${tally.total.toLocaleString('en-US')} points`, `${tally.count} ${tally.count > 1 ? 'tricks' : 'trick'}${tally.combo > 1 && tally.linked(free.clock) ? ` · ${tally.combo} in a row` : ''}${tricks ? ` · best ${tricks.toLocaleString('en-US')}` : ''}`];
      if ($('clock').textContent !== points) $('clock').textContent = points;
      if ($('race-facts').textContent !== facts) $('race-facts').textContent = facts;
      return;
    }
    const first = race.state === 'ready';
    const record = best[courseName()];
    const time = first ? (ride.s > course[0].s + 12 ? 'Go back to the top to race' : 'Go through the start') : clock(race.state === 'finished' ? race.total : race.time);
    if ($('clock').textContent !== time) $('clock').textContent = time;
    const between = course.length - 2;
    const passed = Math.max(0, Math.min(between, race.next - 1));
    const next = aims.findLast((a) => !record || medalFor(record, [a]) === null); // the easiest one still to win
    const facts = [first ? `${between} gates` : `Gate ${passed} of ${between}`, rivals?.people.length && race.state === 'racing' && `${nth(rivals.place(race, free))} of ${rivals.people.length + 1}`, race.missed && `${race.missed} missed, +${race.missed * PENALTY} s`, ghost && race.state === 'racing' && passed ? compare(race.splits[passed], ghost.splits[passed], friendly ? 'your friend' : undefined) : first && friendly ? `your friend's time ${clock(ghost.total)}` : record && `best ${clock(record)}`, first && !friendly && next && `${next.medal} ${clock(next.time)}`].filter(Boolean).join(' · ');
    if ($('race-facts').textContent !== facts) $('race-facts').textContent = facts;
  }
  /** Your place among the racers, once you have finished. With seconds added for gates, it can still change while some are on the course. */
  function placed() {
    if (!rivals?.people.length || race?.state !== 'finished') return '';
    const place = rivals.place(race, free);
    const going = rivals.clock < rivals.mine && rivals.people.some((p) => p.done === null && !p.out);
    return `${place > 1 ? nth(place) : going ? 'First' : 'You won! First'} of ${rivals.people.length + 1}${going ? ' so far' : ''}. `;
  }
  function judge(dt, x, z) {
    if (!race) return;
    const says = race.step(dt, x, z, free.x, free.z);
    if (race.state === 'racing' || says === 'finished') tracer.add(race.time, free.x, free.z);
    if (race.brushed >= 0) {
      scene.brushed = race.brushed;
      sound.knock(0.12, true);
    }
    if (says) sound.chime(says);
    if (says === 'missed') [flash, flashing] = [`Missed a gate: ${PENALTY} seconds added`, 2.5];
    if (says === 'finished') {
      const name = courseName(race.board); // the setting may have changed just before the line
      const [before, total] = [best[name], race.total];
      const first = before === undefined;
      if (first || total < before) {
        best = { ...best, [name]: total };
        save();
      }
      const own = ghosts.of(name, course);
      if (!own || total < own.total) ghosts.keep(name, { total, splits: race.splits, trace: tracer.trace });
      const by = friendly && Math.round((total - ghost.total) * 10) / 10;
      const missed = race.missed ? `${race.missed} ${race.missed > 1 ? 'gates' : 'gate'} missed, ${race.missed * PENALTY} s added. ` : '';
      const won = medalFor(total, aims);
      const above = aims.findLast((a) => a.time * 10 < Math.floor(total * 10 + 1e-6)); // the next one up
      const medal = `${won ? `${won[0].toUpperCase()}${won.slice(1)} medal! ` : ''}${above ? `${clock(above.time)} wins ${above.medal}. ` : ''}`;
      rivals?.finish(race.missed);
      result = [clock(total), `${medal}${missed}${friendly ? (by < 0 ? `You beat your friend by ${-by.toFixed(1)} s!` : by > 0 ? `Your friend was ${by.toFixed(1)} s quicker.` : 'Level with your friend!') : first ? 'That is your first time here.' : total < before ? `Your best yet${before - total < 0.05 ? '' : `, by ${(before - total).toFixed(1)} s`}.` : `Your best is ${clock(before)}.`}`];
      flash = '';
      if (friendly && total < ghost.total) rival = null; // beaten, so next time it is one's own best again
    }
    showRace();
  }

  // ---- A race against a friend, by link ----
  let link = null; // {of: the ghost in it, url}, made as soon as there is something to send
  /** The address that lets someone race my best go here, once it is ready. */
  function linkToMine() {
    const kept = course.length && !traced && !today && ghosts.kept[courseName()];
    if (!kept) return null;
    if (link?.of !== kept) {
      const made = (link = { of: kept, url: null, total: kept.total });
      const mine = ghosts.of(courseName(), course);
      if (mine) toHash(run.name, mine, boarding()).then((hash) => (made.url = `${location.origin}${location.pathname}#${hash}`), () => {}); // too old a browser
    }
    return link.url && link;
  }
  $('send').addEventListener('click', async () => {
    const ready = linkToMine();
    if (!ready) return;
    const time = clock(ready.total);
    let says = `Link copied. Whoever opens it can race your ${time}.`;
    try {
      if (TOUCH && navigator.share) {
        await navigator.share({ title: 'Ridge Run', text: `Race my ${time} down ${run.name}.`, url: ready.url });
        says = 'Whoever opens the link can race you.';
      } else await navigator.clipboard.writeText(ready.url);
    } catch (error) {
      if (error?.name === 'AbortError') return; // they thought better of it
      offer(`Copy this link. Whoever opens it can race your ${time}.`, 'It holds only the run, the time at each gate, the line you took and whether you were on skis or a snowboard.', [['Done', () => {}]], ready.url);
      return;
    }
    $('finish-more').textContent = says;
  });
  /** Ask something in the middle of the picture. choices: [label, what it does]. */
  function offer(says, more, choices, address = '') {
    $('friend-says').textContent = says;
    $('friend-more').textContent = more;
    $('address').hidden = !address;
    $('address').value = address;
    $('friend-choices').replaceChildren(...choices.map(([label, then], i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.classList.toggle('main', !i);
      button.addEventListener('click', () => {
        $('friend').hidden = true;
        then();
        view.focus({ preventScroll: true });
        showButton(); // the card at the bottom may have been waiting
      });
      return button;
    }));
    closeSettings();
    if (mapOpen()) closeMap();
    $('friend').hidden = false;
    wake();
    if (address) $('address').select();
    else $('friend-choices').firstElementChild.focus({ preventScroll: true });
  }
  /** A race in the page's address: ask whether to take it up. */
  async function readLink() {
    if (lost || !holdsRace(location.hash)) return;
    const sent = await fromHash(location.hash);
    if (lost) return;
    history.replaceState(null, '', location.pathname + location.search); // so that a reload is an ordinary visit
    const where = sent && runs.find((r) => r.name === sent.run);
    const theirs = where && unpackGhost(pack(sent));
    if (!theirs) return offer("That race link doesn't work.", 'It may have been cut short on its way. Ask for it to be sent again.', [['Carry on', () => {}]]);
    theirs.board = sent.board;
    offer(`A friend ${sent.board ? 'snowboarded' : 'skied'} ${where.name} in ${clock(theirs.total)}.`, 'Race them through the same gates. They go beside you as a see-through ghost.', [['Race them', () => veil(() => {
      putAway();
      stopSteering();
      chooseRun(where.name);
      mode = 'race';
      setGates(true);
      if (!fits(theirs, course)) {
        begins('ride');
        return offer('That course has changed since.', 'The gates now stand elsewhere, so the two runs would not be the same race.', [['Carry on', () => {}]]);
      }
      rival = { course: courseName(false), ghost: theirs };
      ride = new Ride(path.length);
      startSteering();
    })], ['Just look around', () => {}]]);
  }
  addEventListener('hashchange', readLink);

  // ---- Skiing it yourself ----
  let free; // the skier, made on first use
  let steering = false;
  let handBack = 0; // 1 just after the guided ride takes over, easing to 0 as the camera moves across
  const from = {}; // where the camera was then
  const held = new Set(); // steering keys that are down
  const stick = { finger: null, x: 0, y: 0, steer: 0, brake: 0, push: false };
  let hint = 0; // seconds the first instructions stay up, counted from the first touch
  let begun = false;
  let stuck = 0; // seconds spent going nowhere
  let arrived = 0; // seconds since the bottom was reached, or the finish crossed
  const KEYS = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'brake', s: 'brake', ArrowUp: 'push', w: 'push' };
  const sensor = new Tilt();
  let pad = null; // the controller, while one is connected: the browser's own object, and what it asks for
  let using = TOUCH ? 'touch' : 'keys'; // what one last steered with, for the advice
  const controls = () => {
    const keys = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    const { steer = 0, brake = 0, push = false } = pad?.asks ?? {};
    return { steer: keys || steer || (sensor.on ? sensor.steer : stick.steer), brake: held.has('brake') ? 1 : Math.max(stick.brake, brake), push: held.has('push') || stick.push || push };
  };
  /** Read the controller, which has to be asked every frame, and do what its buttons say. */
  function readController(dt) {
    const held = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (!held) return (pad = null);
    const idle = !(pad?.asks.push || pad?.asks.steer);
    pad = { held, asks: readPad(held, pad?.asks.down ?? new Set(held.buttons.flatMap((b, i) => (b.pressed ? [i] : [])))) };
    const { steer, brake, push, look: [across, up], pressed } = pad.asks;
    if (steer || brake || push || pressed.length) using = 'pad';
    if (across || up) turn(across * 2.1 * dt, -up * 1.2 * dt);
    if (mapOpen() || !$('settings').hidden) return;
    const card = ['friend', 'lessons', 'finish', 'next'].map($).find((c) => !c.hidden);
    if (idle && (push || steer) && steering && !playing && !card && !replay && !aloft) togglePlay(); // as a key would
    for (const button of pressed) {
      wake();
      if (card && button === 0) return card.querySelector('button.main:not([hidden])')?.click();
      if (card && button === 1) return card.id === 'lessons' ? hideLessons() : card.id === 'finish' ? $('stay').click() : card.id === 'friend' ? $('friend-choices').lastElementChild.click() : undefined;
      if (button === 9) togglePlay();
      else if (button === 3) setOutside();
      else if (replay || aloft || card) {
        if (button === 1 && !card) return $('stop').click();
      } else if (button === 0 && !steering) return setMode('ski');
      else if (button === 2) return veil(startAgain);
      else if (button === 4 || button === 5) return setMode(MODES[(MODES.indexOf(mode) + (button === 5 ? 1 : 3)) % 4]);
    }
  }
  /** A thump in the hand, for those with something in it. */
  const feelIt = (hard) => {
    if (using === 'pad' && pad) shake(hard, pad.held);
    else if (TOUCH) shake(hard);
  };
  const letGo = () => {
    held.clear();
    Object.assign(stick, { finger: null, steer: 0, brake: 0, push: false });
  };
  const coach = (text) => {
    if ($('coach').textContent !== text) $('coach').textContent = text;
  };
  /** What to do, in the words for whatever one steers with. */
  const ADVICE = {
    keys: { how: '← → to steer, ↓ to brake, ↑ to push off or tuck', stuck: 'Turn downhill with ← →, then ↑ to push off.', fell: 'Up you get. ← → to turn, then ↑ to push off.', air: 'Hold ← or → to spin, ↓ or ↑ or both to grab. Let go to land straight.', rail: 'Hold ← or → to turn sideways. Let go before the end.', jumps: 'Hold ← or → in the air to spin.' },
    touch: { how: 'Hold and slide sideways to steer. Pull down to brake, push up to go.', stuck: 'Slide sideways to turn downhill, then push up to go.', fell: 'Up you get. Slide sideways to turn, then push up to go.', air: 'Slide sideways to spin, pull down or push up to grab. Let go to land straight.', rail: 'Slide sideways to turn across it. Let go before the end.', jumps: 'Slide sideways in the air to spin.' },
    tilt: { how: 'Tilt to steer. Hold and pull down to brake, push up to go.', stuck: 'Tilt to turn downhill, then hold and push up to go.', fell: 'Up you get. Tilt to turn, then hold and push up to go.', air: 'Tilt to spin, hold and pull down or push up to grab. Level out to land straight.', rail: 'Tilt to turn across it. Level out before the end.', jumps: 'Tilt in the air to spin.' },
    pad: { how: 'Left stick to steer, B to brake, A to push off or tuck', stuck: 'Turn downhill with the left stick, then A to push off.', fell: 'Up you get. Left stick to turn, then A to push off.', air: 'Hold the left stick over to spin, A or B or both to grab. Let go to land straight.', rail: 'Hold the left stick over to turn sideways. Let go before the end.', jumps: 'Hold the left stick over in the air to spin.' },
  };
  const advise = (about) => ADVICE[sensor.on && using === 'touch' ? 'tilt' : using][about];
  const EDGE = 'This is as far as the detailed snow goes. Turn back, or return to the guided ride.';
  /** Put the skier on the path, s metres down it. */
  const standOn = (s, speed = 0) => {
    const at = path.at(s, {});
    free.start(at.x, at.z, at.heading, speed);
    film.clear();
    tally = new Tally();
    lineUp();
    flashing = arrived = 0;
    showRace();
  };
  /** Off to the jumps, from wherever one is. */
  function toTheJumps() {
    putAway();
    if (traced || run.name !== HOME) chooseRun(HOME);
    if (!steering) startSteering();
    const { x, z, heading } = scene.park.entry;
    standOn(0);
    free.start(x, z, heading, PUSH);
    race = rivals = null; // it starts again from the top
    tally = new Tally();
    showRace();
    ride.s = alongPath();
    handBack = 0;
    playing = true;
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    [hint, begun, flash, flashing] = [0, false, `Straight on between the orange flags: jumps, then two boxes and a rail. ${advise('jumps')}`, 7];
    showButton();
    view.focus({ preventScroll: true });
  }
  function startSteering() {
    putAway();
    if (!free) {
      const { waiting } = scene.obstacles;
      free = new FreeSki(height, hits, (x, z) => terrain.near.inset(x, z), (x, z) => scene.snow.at(x, z, Boolean(race || lesson?.groomed))); // every race is on groomed snow, whatever has fallen since
      free.waiting = waiting;
      free.onJump = (x, z) => scene.inPark(x, z);
      free.rails = scene.rails;
    }
    steering = true;
    handBack = 0;
    free.feel = FEEL[settings.steering];
    free.gear = GEAR[settings.gear];
    if (!calmMotion) look.yaw += pose.lakeYaw * lean; // eases round from the lake to straight ahead
    // A course is raced from its start.
    const top = ride.done || course.length;
    if (top) ride = new Ride(path.length);
    standOn(ride.s, Math.max(PUSH_OFF, top ? 0 : ride.v));
    if (!top) free.eye = Math.max(free.eye, pose.y - 0.5);
    playing = true;
    look.toYaw = look.toPitch = 0;
    letGo();
    $('gauge').hidden = false;
    [hint, begun, stuck] = [5, false, 0];
    coach(advise('how'));
    showButton();
    view.focus({ preventScroll: true });
  }
  function stopSteering() {
    lesson = null;
    if (!steering) return;
    steering = false;
    race = ghost = rivals = null;
    showRace();
    letGo();
    Object.assign(from, { zoom: 1 }, seen, { takes: GLIDE_BACK });
    $('gauge').hidden = true;
  }
  /** Give the skis back to the guided ride, from here. */
  function backToTheRide() {
    playing = true;
    if (!steering) return view.focus({ preventScroll: true });
    stopSteering();
    ride.v = Math.min(free.speed, settings.speed / 3.6);
    // Close to the run the camera glides back to it; from further off it simply goes there.
    const at = path.at(ride.s, {});
    handBack = !calmMotion && Math.hypot(at.x - from.x, at.z - from.z) < 40 ? 1 : 0;
    view.focus({ preventScroll: true });
  }
  // macOS never says when a key is let go while ⌘ is down, so ⌘ lets go of them all.
  addEventListener('keyup', (e) => (e.key === 'Meta' ? letGo() : held.delete(KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key])));
  addEventListener('blur', letGo);
  /** How far down the path the nearest point to the skier is, looking near the last one first. */
  function alongPath() {
    const { line, step } = path;
    const search = (a, b) => {
      let [best, near] = [Infinity, 0];
      for (let i = Math.max(0, a); i < Math.min(line.length, b); i++) {
        const away = (line[i][0] - free.x) ** 2 + (line[i][1] - free.z) ** 2;
        if (away < best) [best, near] = [away, i];
      }
      return [best, near];
    };
    const k = Math.round(ride.s / step);
    let [best, near] = search(k - 60, k + 60);
    if (best > 900) [best, near] = search(0, line.length);
    return Math.min(near * step, path.length - 0.5);
  }
  // Said once each, the first time one meets it.
  const SNOWS = [['deep', 0.6, 'Deep powder. It slows you down, and lands softly.'], ['ice', 0.55, 'Ice! Your edges slip. Go easy on the turns.']];
  const told = new Set();
  function tellSnow() {
    if (race || lesson || flashing > 0 || free.speed < 4 || free.air || free.fallen) return;
    if (free.bite < 0.8 && free.skid > 1.5 && !told.has('loose')) {
      told.add('loose');
      [flash, flashing] = ['Your edges let go. Ease off, then turn again.', 3];
      return;
    }
    const met = SNOWS.find(([what, much]) => !told.has(what) && free.under[what] > much);
    if (!met) return;
    told.add(met[0]);
    [flash, flashing] = [met[2], 4];
  }
  function skiFreely(dt) {
    const wanted = controls();
    if (!($('finish').hidden && $('lessons').hidden) && Math.abs(wanted.steer) < 0.3 && !wanted.push) wanted.brake = 1; // comes to a stop behind the card
    if (playing && !scrubbing && dt > 0) {
      const { people } = scene.skiers;
      const [x, z, up] = [free.x, free.z, !free.fallen];
      rivals?.step(dt, free);
      const racing = rivals?.people.filter((p) => !rivals.gone(p)) ?? [];
      free.step(dt, wanted, scene.furnished ? [...people, ...free.waiting.filter((p) => !p.gone), ...scene.groomer.solids, ...racing] : []); // not those yet to be seen
      if (!free.air) scene.snow.wear(free.x, free.z);
      tellSnow();
      ride.s = alongPath();
      ride.v = free.speed;
      const jolt = up && free.fallen ? 1 : Math.max(free.hit > 1.5 ? free.hit / 9 : 0, free.landed ? 0.3 : 0, free.thump > 3 ? free.thump / 14 : 0);
      if (jolt) feelIt(Math.min(1, jolt));
      if (free.hit > 1.5) sound.knock(Math.min(1, free.hit / 9));
      else if (free.thump > 2.2) sound.knock(Math.min(0.8, (free.thump - 1.6) / 9));
      if (up && free.fallen) sound.slide();
      judge(dt, x, z);
      if (lesson) learn(dt);
      if (free.landed) landed();
      else if (!race && tally.combo > 1) showRace(); // so that a combo that has run out goes
      if (flashing > 0) flashing -= dt;
      film.add(dt, body());
    }
    arrived = path.length - ride.s < (arrived ? 40 : AT_THE_BOTTOM) || race?.state === 'finished' ? arrived + dt : 0;
    const fast = `${Math.round(free.speed * 3.6)} km/h`;
    if ($('speed-now').textContent !== fast) $('speed-now').textContent = fast;
    begun ||= held.size > 0 || stick.finger !== null || Math.abs(wanted.steer) > 0.2;
    if (begun) hint -= dt;
    stuck = playing && free.speed < 0.4 && !wanted.brake && !free.fallen && path.length - ride.s > AT_THE_BOTTOM ? stuck + dt : 0;
    coach(!race && free.slide && tally.count < 8 ? advise('rail') : !race && free.flight?.built && tally.count < 2 ? advise('air') : free.fallen && !(flashing > 0 && free.fallen > 1) ? advise('fell') : lesson ? (hint > 0 && lesson.count === 0 && !lesson.says ? advise('how') : stuck > 1.5 ? advise('stuck') : free.atEdge ? EDGE : lesson.says || lesson.tip) : flashing > 0 ? flash : stuck > 1.5 ? advise('stuck') : free.atEdge ? EDGE : hint > 0 ? advise('how') : '');
  }

  // ---- Lessons ----
  const lessonStarts = {}; // where the powder and ice lessons start, looked for the first time each is taken
  const startOf = (what) => {
    if (lessonStarts[what]) return lessonStarts[what];
    const line = resample(run.line, 1).points;
    const start = bestStart(line, what, (x, z) => scene.snow.asGroomed(x, z), (x, z) => terrain.near.inset(x, z) > 60 && !hits(x, z).length && !scene.inPark(x, z, 1));
    if (scene.furnished) lessonStarts[what] = start; // before that, not every tree and lodge is known
    return start;
  };
  function takeLesson(k) {
    putAway();
    if (traced || trip || run.name !== HOME) chooseRun(HOME);
    begins('ski');
    if (!steering) startSteering();
    race = rivals = ghost = null;
    scene.groom(); // every go on the same snow: one's own tracks would leave no deep snow to ski
    const next = new Lesson(k);
    const at = { powder: () => startOf('deep'), ice: () => startOf('ice'), jump: () => scene.park.entry }[next.id]?.();
    standOn(0);
    if (at) {
      free.start(at.x, at.z, at.heading, next.id === 'jump' ? PUSH : PUSH_OFF);
      ride.s = alongPath();
    }
    lesson = next;
    playing = true;
    handBack = 0;
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    [hint, begun, stuck, flashing] = [4, false, 0, 0];
    showRace();
    showButton();
    view.focus({ preventScroll: true });
  }
  /** After each step on snow in a lesson. */
  function learn(dt) {
    if (lesson.step(dt, free)) sound.chime('passed');
    showRace();
    if (!lesson.done) return;
    if (!learned.has(lesson.id)) {
      learned.add(lesson.id);
      save();
    }
    if (lesson.over > 1.3) showLessons(lesson);
  }
  /** The list of lessons. passed: the one just done, if any. */
  function showLessons(passed = null) {
    closeSettings();
    letGo();
    const next = LESSONS.findIndex((l, i) => !learned.has(l.id) && i !== passed?.k);
    $('lessons-title').textContent = passed ? `${passed.name}: passed` : 'Ski lessons';
    $('lessons-says').textContent = learned.size === LESSONS.length ? 'You have passed them all. Take any again.' : passed ? 'Ready for the next one?' : 'Short goals on the real slopes. They teach the controls here, not real skiing.';
    $('lessons-list').replaceChildren(...LESSONS.map(({ id, name, aim }, k) => {
      const button = cell('button', '', k === next ? 'main' : '');
      button.type = 'button';
      button.append(cell('b', name), cell('i', learned.has(id) ? 'Passed' : ''), cell('span', aim));
      button.addEventListener('click', () => {
        $('lessons').hidden = true;
        veil(() => takeLesson(k));
      });
      return button;
    }));
    if (passed) lesson = null;
    else waits = playing;
    if (!passed) playing = false;
    $('lessons').hidden = false;
    showRace();
    showButton();
    ($('lessons-list').querySelector('.main') ?? $('lessons-close')).focus({ preventScroll: true });
  }
  let waits = true; // whether the ride was under way when the list was opened
  function hideLessons() {
    if ($('lessons').hidden) return;
    $('lessons').hidden = true;
    playing ||= waits;
    showButton();
    view.focus({ preventScroll: true });
  }
  $('learn').addEventListener('click', () => showLessons());
  $('lessons-close').addEventListener('click', hideLessons);

  // ---- Photos ----
  let photo = null; // {camera, was: what to put back, minute, lit: whether the time was changed, held: where it is told to fly, fingers}
  const FLY = { w: ['ahead', 1], ArrowUp: ['ahead', 1], s: ['ahead', -1], ArrowDown: ['ahead', -1], a: ['right', -1], ArrowLeft: ['right', -1], d: ['right', 1], ArrowRight: ['right', 1], e: ['up', 1], q: ['up', -1] };
  const MINUTES = { morning: STARTS, midday: 12.25 * 60, sunset: 16 * 60 + 50, night: ENDS };
  const canPhoto = () => !photo && !lost && !mapOpen() && scene.furnished && !choosing;
  function openPhoto() {
    if (!canPhoto()) return;
    closeSettings();
    hideLessons();
    letGo();
    guide?.hide();
    look.held = false; // letting go now happens in the photo mode
    const own = !replay && !aloft && outside < 0.5;
    const me = aloft ? null : { ...(replay ? replay.now : body()), outside: true };
    const camera = new FreeCamera(seen, { heightAt: height, inset: (x, z) => terrain.near.inset(x, z), own });
    photo = { camera, me, ghost: haunting(), lamp: headlamp(), held: new Map(), fingers: new Map(), minute: hour === 'day' ? minute : MINUTES[hour], lit: false, was: { light: scene.light, settled: scene.day.settled.value } };
    sound.follow(0, 0);
    document.body.classList.add('photo');
    $('photo').hidden = false;
    $('photo-time').value = photo.minute;
    $('photo-weather').value = settings.weather;
    $('photo-me').checked = true;
    $('photo-you').hidden = !me;
    $('photo-says').textContent = TOUCH ? 'Drag to look round, pinch to zoom.' : 'Drag to look round, scroll to zoom. W A S D to fly, E and Q for up and down.';
    showPhoto();
    view.focus({ preventScroll: true });
  }
  function closePhoto() {
    const { was, lit } = photo;
    photo = null;
    document.body.classList.remove('photo');
    $('photo').hidden = true;
    if (scene.weather !== settings.weather) {
      scene.setWeather(settings.weather);
      scene.day.settled.value = was.settled;
    }
    if (lit) {
      if (hour === 'day') scene.jumpTo(minute);
      else scene.setTime(was.light);
    }
    view.focus({ preventScroll: true });
  }
  function showPhoto() {
    const { zoom } = photo.camera;
    $('photo-clock').textContent = clockTime(photo.minute);
    $('photo-times').textContent = `${zoom.toFixed(1)}×`;
    $('photo-zoom').value = Math.log(zoom / ZOOM[0]) / Math.log(ZOOM[1] / ZOOM[0]);
  }
  /** Light the photo for its minute. whole: put the trees' shadows right at once, not just the sun and the sky. */
  async function lightPhoto(whole) {
    const mine = photo;
    photo.lit = true;
    if (!scene.passing) {
      if (photo.fetching) return;
      photo.fetching = true;
      $('photo-says').textContent = 'Loading the light';
      try {
        const day = await (arriving.day ??= fetchTime('day'));
        if (photo !== mine || !(await scene.letPass(day, () => mine.minute))) return;
        $('photo-says').textContent = '';
      } catch (error) {
        console.error(error);
        delete arriving.day;
        if (photo !== mine) return;
        photo.lit = false;
        $('photo-says').textContent = "The light didn't load. Try again.";
      } finally {
        mine.fetching = false;
      }
    } else if (whole) scene.jumpTo(photo.minute);
    photo.lamp = headlamp();
  }
  /** What everything but the camera looks like, for the scene. */
  const standing = () => [$('photo-me').checked ? photo.me : null, photo.ghost, rivals && !replay ? rivals.bodies(height, 0) : []];
  function takePhoto(dt) {
    const { camera, held } = photo;
    const wanted = { fast: held.get('fast') };
    for (const [way, much] of [...held.values()].filter(Array.isArray)) wanted[way] = (wanted[way] ?? 0) + much;
    camera.step(dt, wanted);
    if (scene.passing && photo.lit) {
      scene.passTo(photo.minute);
      const settling = Boolean(scene.passing.filling);
      if (settling !== photo.settling) $('photo-says').textContent = (photo.settling = settling) ? 'The shadows of the hills are on their way' : '';
    }
    scene.headlamp = photo.lamp && { ...photo.lamp, own: true };
    scene.render(camera, 0, ...standing());
  }
  async function savePhoto() {
    const button = $('photo-save');
    button.disabled = true;
    const blob = await scene.picture(photo.camera, SMALL ? 2400 : 3840, ...standing());
    button.disabled = false;
    if (!blob) return void ($('photo-says').textContent = "Couldn't make the photo. Try again.");
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `ridge-run-photo-${Date.now()}.jpg` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    $('photo-says').textContent = 'Saved with your downloads. If you share it, credit the map data: USGS and © OpenStreetMap contributors.';
  }
  $('camera').addEventListener('click', openPhoto);
  $('photo-close').addEventListener('click', closePhoto);
  $('photo-save').addEventListener('click', savePhoto);
  for (const kind of ['input', 'change'])
    $('photo-time').addEventListener(kind, () => {
      photo.minute = Number($('photo-time').value);
      showPhoto();
      lightPhoto(kind === 'change');
    });
  $('photo-zoom').addEventListener('input', () => {
    photo.camera.zoom = ZOOM[0] * (ZOOM[1] / ZOOM[0]) ** Number($('photo-zoom').value);
    showPhoto();
  });
  $('photo-weather').addEventListener('change', () => {
    scene.setWeather($('photo-weather').value);
    if ($('photo-weather').value === settings.weather) scene.day.settled.value = photo.was.settled;
  });
  for (const button of document.querySelectorAll('#fly button')) {
    const [way, much] = button.dataset.fly.split(' ');
    const go = (on) => photo && (on ? photo.held.set(button, [way, Number(much)]) : photo.held.delete(button));
    button.addEventListener('pointerdown', (e) => {
      button.setPointerCapture(e.pointerId);
      go(true);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) button.addEventListener(end, () => go(false));
    button.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && go(true));
  }
  new ResizeObserver(() => document.documentElement.style.setProperty('--photo-bar', `${$('photo-bar').offsetHeight}px`)).observe($('photo-bar'));
  $('view').addEventListener('wheel', (e) => {
    if (!photo) return;
    e.preventDefault();
    photo.camera.magnify(Math.exp(-e.deltaY * 0.002));
    showPhoto();
  }, { passive: false });
  /** Fingers, or the mouse, on the picture: one turns the camera, two zoom. */
  function aimPhoto(e) {
    const { fingers, camera } = photo;
    if (e.type === 'pointerdown') {
      $('view').setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      return;
    }
    const was = fingers.get(e.pointerId);
    if (!was) return;
    if (e.type !== 'pointermove') return fingers.delete(e.pointerId);
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    };
    const before = fingers.size === 2 && spread();
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (before) {
      camera.magnify(spread() / before);
      showPhoto();
    } else if (fingers.size === 1) camera.turn((was[0] - e.clientX) * 0.0026, (e.clientY - was[1]) * 0.0026);
  }
  for (const kind of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'])
    $('view').addEventListener(kind, (e) => {
      if (!photo) return;
      e.stopImmediatePropagation();
      if (!e.button || kind !== 'pointerdown') aimPhoto(e);
    });
  /** A key while the photo mode is on. */
  function keyPhoto(e) {
    if (e.key === 'Escape' || (e.key.toLowerCase() === 'p' && !e.repeat)) return closePhoto();
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('select') || (e.target.matches('[type=range]') && e.key.startsWith('Arrow'))) return;
    if (e.key === 'Shift') return photo.held.set('fast', true);
    const way = FLY[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!way) return;
    e.preventDefault();
    photo.held.set(e.code, way);
  }
  addEventListener('keyup', (e) => photo && (e.key === 'Meta' ? photo.held.clear() : photo.held.delete(e.key === 'Shift' ? 'fast' : e.code)));
  addEventListener('blur', () => photo?.held.clear());

  // ---- Seen from outside ----
  const film = new Film(); // the last run skied by hand
  const follower = new Follower(height, (x, z) => forest.topAt(x, z));
  let outside = 0; // 0 through one's own eyes, 1 from behind
  const watched = {}; // where the camera behind is
  /** The skier as others see them, while steering or on the guided ride. */
  function body() {
    if (!steering) return { x: pose.x, z: pose.z, feet: height(pose.x, pose.z), heading: pose.heading, going: pose.heading, board: boarding(), speed: playing ? ride.v : 0, edge: clamp(path.at(ride.s, feel).roll / HARD_TURN, -1, 1) * (skied ? 0.7 : 0.3) };
    const { x, z, y, heading, speed, edge, skid, air, lying, side, vx, vz } = free;
    return { x, z, feet: y, heading, going: speed > 2 ? Math.atan2(vx, -vz) : heading, speed: playing ? speed : 0, edge, skid: playing ? skid : 0, air, lying: lying * side, brake: free.fallen || air ? 0 : controls().brake, grab: free.grab, holds: free.holds, board: boarding(), s: ride.s, set: free.set, light: free.lightness, ...free.under };
  }

  // ---- The replay ----
  let worth = null; // {last, long}: how much of the film there is to watch
  const toWatch = () => {
    if (!worth || worth.last !== film.rows.at(-1)) worth = { last: film.rows.at(-1), long: film.trimmed().long };
    return worth.long >= 2;
  };
  let replay = null; // {film, shots, time, k, aimed, now}
  function watchRun() {
    if (!toWatch()) return;
    const cut = film.trimmed();
    putAway();
    const inside = (x, z) => solid()(x, z).length > 0;
    replay = { film: cut, shots: filmRun(cut, { heightAt: height, topAt: (x, z) => forest.topAt(x, z), inside }), time: 0, k: -1, now: {}, was: playing };
    replay.film.at(0, replay.now);
    playing = true;
    scene.marks.lift(scene.marks.crowd);
    letGo();
    coach('');
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    $('gauge').hidden = false;
    showRace();
    showButton();
    view.focus({ preventScroll: true });
  }
  function showReplay(dt) {
    if (playing) replay.time += dt;
    if (replay.time >= replay.film.long) return putAway();
    const { now, shots } = replay;
    replay.film.at(replay.time, now);
    if (!playing) now.speed = now.skid = 0;
    if (replay.k < 0 || shots[replay.k].to <= replay.time || shots[replay.k].from > replay.time) {
      replay.k = shots.findIndex((s) => replay.time < s.to);
      replay.aimed = {};
      follower.cut();
    }
    const shot = shots[replay.k];
    if (shot.x === undefined) Object.assign(follower.step(now, look.yaw, look.pitch, dt, seen), { zoom: 1 });
    else track(shot, now, replay.aimed, dt, seen);
    seen.ground = height(now.x, now.z);
    const fast = `${Math.round(now.speed * 3.6)} km/h`;
    if ($('speed-now').textContent !== fast) $('speed-now').textContent = fast;
  }

  // ---- Riding a chairlift ----
  let aloft = null; // {lift, lake, turned, looked, top (looking out from above it)}
  let hush = 0; // tells a veil that has come down whether it is still wanted
  /** Cover the picture for a moment while the camera goes somewhere else. */
  function veil(then) {
    const mine = ++hush;
    $('veil').classList.add('down');
    setTimeout(() => {
      $('veil').classList.remove('down');
      if (mine === hush && !lost) then();
    }, 300);
  }
  const takeLift = (lift) => veil(() => {
    putAway();
    stopSteering();
    handBack = 0;
    scene.lifts.board(lift, scene.clock);
    aloft = { lift, lake: null, turned: 0, looked: -1e9, top: null };
    playing = true;
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    $('gauge').hidden = false;
    $('ui').classList.add('riding');
    showButton();
    view.focus({ preventScroll: true });
  });
  // ---- A trip by lifts and runs ----
  /** Set out on a trip. It is ridden or skied, whichever one was doing. */
  function setOut(planned) {
    begins(mode === 'ride' ? 'ride' : 'ski');
    stopSteering();
    trip = { ...planned, k: 0, left: false, moved: 0 };
    goOn(0);
  }
  /** Start one part of the trip. */
  function goOn(k) {
    const part = trip.parts[k];
    Object.assign(trip, { k, left: false, moved: performance.now() });
    if (part.lift) takeLift(scene.lifts.lifts.find((l) => l.name === part.lift));
    else {
      traced = part.points;
      usePath(traced);
      startAgain();
    }
    showRun();
  }
  /** At the end of one part, on to the next. A lift ends in arrive(), so here it has yet to be boarded. */
  function onward() {
    if (performance.now() - trip.moved < 1000 || !playing || mapOpen()) return; // under way already, or not now
    trip.moved = performance.now();
    const mine = trip;
    const k = trip.parts[trip.k].lift ? trip.k : trip.k + 1;
    if (trip.parts[k].lift) goOn(k);
    else veil(() => trip === mine && !mapOpen() && goOn(k));
  }
  function showLift(dt) {
    const { lift } = aloft;
    if (aloft.top) return Object.assign(seen, aloft.top, { yaw: aloft.top.yaw + look.yaw, pitch: aloft.top.pitch + look.pitch });
    const { seat, gone } = scene.lifts.ridden(scene.clock + (playing ? dt : 0));
    const left = lift.length - gone;
    if (left < 6 || left > lift.length) return arrive();
    const [x, y, z, yaw] = seat;
    const [dx, dz] = [Math.sin(yaw), -Math.cos(yaw)];
    // Where the lake is, asked now and then, as finding it takes a moment.
    if (Math.abs(gone - aloft.looked) > 60) {
      aloft.looked = gone;
      aloft.lake = settings.lean ? lakeAt(x, y + HEAD_OVER_SEAT, z) : null;
    }
    // Ahead while getting on and off, and round to the lake between.
    const share = clamp(gone / 40 - 0.6, 0, 1) * clamp(left / 40 - 0.6, 0, 1);
    const want = aloft.lake ? clamp(wrap(aloft.lake.bearing - yaw), -2.7, 2.7) * share : 0;
    aloft.turned += (want - aloft.turned) * (1 - Math.exp(-dt / 1.8));
    scene.lifts.aboard.outside = settings.outside;
    if (settings.outside) {
      // Round the chair, but close beside it, as the trees are only cleared along the line.
      const round = aloft.turned + look.yaw;
      const [along, side] = [-6.5 * Math.cos(round), 1.3 - 2.4 * Math.sin(round)];
      Object.assign(seen, { x: x + dx * along - dz * side, z: z + dz * along + dx * side });
      seen.y = Math.max(y + 1.5, height(seen.x, seen.z) + 1.5);
      Object.assign(seen, { yaw: Math.atan2(x - seen.x, seen.z - z), pitch: Math.atan2(y + 0.6 - seen.y, Math.hypot(x - seen.x, z - seen.z)) + look.pitch });
    } else {
      // Leaning out from the chair to look back, so as to see over it.
      const way = aloft.turned + look.yaw;
      const lean = (1 - Math.cos(way)) / 2;
      const fore = 0.16 + 0.5 * lean;
      Object.assign(seen, { x: x + dx * fore, y: y + HEAD_OVER_SEAT + 0.2 * lean, z: z + dz * fore, yaw: yaw + way, pitch: -0.12 + look.pitch });
    }
    Object.assign(seen, { roll: 0, zoom: 1, ground: height(x, z) });
    const fast = `${Math.round(playing ? LIFT_SPEED * 3.6 : 0)} km/h`;
    if ($('speed-now').textContent !== fast) $('speed-now').textContent = fast;
    const minutes = Math.ceil(left / LIFT_SPEED / 60);
    coach(`${lift.name}, ${metres(Math.round(left / 50) * 50)} to the top. ${minutes > 1 ? `About ${minutes} minutes.` : 'Less than a minute.'}`);
  }
  /** At the top, or skipping to it: look out from above, and choose a run. */
  function arrive() {
    if (aloft.leaving) return;
    aloft.leaving = true;
    const mine = aloft;
    veil(() => {
      if (aloft !== mine) return;
      const { lift } = aloft;
      const end = lift.posts.at(-1);
      const y = end.ground + OPENING_HEIGHT;
      scene.lifts.aboard = null;
      aloft.top = { x: end.x, y, z: end.z, ground: end.ground, yaw: lakeAt(end.x, y, end.z)?.bearing ?? 0, pitch: -0.16, roll: 0, zoom: 1 };
      look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
      $('gauge').hidden = true;
      $('ui').classList.add('away');
      if (trip && !trip.left && trip.parts[trip.k + 1]) return goOn(trip.k + 1);
      $('next-says').textContent = trip && !trip.left ? `The top of ${lift.name}, and the end of your trip. Where next?` : `The top of ${lift.name}. Where next?`;
      const here = runsFrom(lift, runs);
      // The run just skied first, if it starts here.
      here.sort((a, b) => (b === run) - (a === run));
      $('next-runs').replaceChildren(...here.map((r, i) => {
        const button = document.createElement('button');
        const facts = document.createElement('small');
        facts.textContent = `${r.colour}, ${km(r.length)}`;
        button.type = 'button';
        button.classList.toggle('main', i === 0);
        button.append(`${r.name} `, facts);
        button.addEventListener('click', () => veil(() => {
          const same = r === run && !traced && !trip;
          putAway();
          if (!same) chooseRun(r.name);
          carryOn();
        }));
        return button;
      }));
      $('next').hidden = false;
      wake();
      if (!mapOpen() && $('settings').hidden) $('next-runs').firstElementChild.focus({ preventScroll: true });
    });
  }
  /** End the replay or the lift ride, whichever is on, and go back to where the ride was. */
  function putAway() {
    hush++;
    if (replay) {
      playing = replay.was;
      replay = null;
      scene.marks.lift(scene.marks.crowd);
      $('gauge').hidden = !steering;
      showRace();
    }
    if (aloft) {
      aloft = scene.lifts.aboard = null;
      $('gauge').hidden = !steering;
      $('next').hidden = true;
      $('ui').classList.remove('away', 'riding');
      marked = null;
    }
    look.toYaw = clamp(look.toYaw, -LOOK.yaw, LOOK.yaw);
    follower.cut();
  }
  $('replay').addEventListener('click', watchRun);
  $('stop').addEventListener('click', () => (aloft ? arrive() : putAway()));
  /** A lift picked by hand. If a trip was to take another, that is the end of the trip. */
  const pickLift = (lift) => {
    if (trip) trip.left = true;
    takeLift(lift);
  };
  $('board').addEventListener('click', () => {
    if (!stayed) return offered[0] && pickLift(offered[0]);
    stayed = false;
    showButton();
  });
  $('again').addEventListener('click', () => (trip && !trip.left ? veil(() => goOn(0)) : cup && race?.state === 'finished' ? nextInCup() : mode === 'ride' ? startAgain() : veil(startAgain)));
  $('another').addEventListener('click', () => openMap());
  // ---- The cup ----
  let level = settings.crowd === 'none' ? 'medium' : settings.crowd; // how good the others last were
  const leaveCup = () => {
    cup = null;
    showRun();
  };
  const newCup = () => {
    settings.crowd = level;
    applySettings();
    const fresh = new Cup(level);
    raceOn(fresh.run, null, fresh);
  };
  /** Give out the points for the race just finished, and go on to the next, or to the final table. Whoever is still on the way counts as they stand. */
  function nextInCup() {
    if (cup.over) return performance.now() - cup.settled > 700 && newCup(); // not on the second press of a double click
    if (cup.counted !== race) cup.award(rivals.standings(race, free));
    cup.counted = race;
    if (!cup.over) return raceOn(cup.run, null, cup);
    if ((cups[cup.level] ?? 9) > cup.place) {
      cups = { ...cups, [cup.level]: cup.place };
      save();
    }
    cup.settled = performance.now();
    fillCard();
    showButton();
    showRun();
    $('again').focus({ preventScroll: true });
  }
  $('race-cup').addEventListener('click', newCup);
  $('cup').addEventListener('click', newCup);
  $('crowd-race').addEventListener('click', () => {
    settings.crowd = cup || settings.crowd !== 'none' ? 'none' : level;
    leaveCup();
    applySettings();
    save();
    veil(startAgain);
  });
  $('stay').addEventListener('click', () => {
    stayed = true;
    showButton();
    view.focus({ preventScroll: true });
  });
  const setOutside = () => {
    if (replay || aloft?.top) return; // nothing to see it on
    settings.outside = !settings.outside;
    applySettings();
    save();
    view.focus({ preventScroll: true });
  };
  $('outside').addEventListener('click', setOutside);
  // The speed and advice sit clear of the buttons, however many rows they take.
  new ResizeObserver(() => document.documentElement.style.setProperty('--buttons', `${$('skiing').offsetHeight}px`)).observe($('skiing'));
  const liftButtons = [...document.querySelectorAll('.lift')];
  let offered = [];
  liftButtons.forEach((button, i) => button.addEventListener('click', () => offered[i] && pickLift(offered[i])));
  let stayed = false; // whether the card at the bottom was put away
  let ended = 0; // when the bottom was reached, or 0
  const AGAIN = { ride: 'Ride again', ski: 'Ski again', race: 'Race again', jumps: 'Through the park again' };
  /** Races of the cup run so far, the one just finished included. */
  const raced = () => cup.at + (cup.counted === race ? 0 : 1);
  const say = (button, text) => {
    if (button.hidden === Boolean(text)) button.hidden = !text;
    if (text && button.textContent !== text) button.textContent = text;
  };
  /** What can be done from here: the switch, or the card at the bottom of a run. */
  function showChoices(atEnd) {
    const busy = Boolean(replay || aloft);
    for (const b of modeButtons) if (b.ariaPressed !== String(b.dataset.mode === mode)) b.ariaPressed = String(b.dataset.mode === mode);
    $('ui').classList.toggle('busy', busy);
    say($('stop'), replay ? 'Stop the replay' : aloft ? 'Skip to the top' : '');
    offered = busy || !scene.furnished || (cup && !cup.over) || !(atEnd || steering) ? [] : liftsFrom(scene.lifts.lifts, steering ? [free.x, free.z] : [pose.x, pose.z], atEnd ? TO_THE_LIFT : BESIDE_LIFT, run.line[0]);
    if (trip && !trip.left && atEnd && !busy && !lost && (trip.parts[trip.k].lift || trip.parts[trip.k + 1])) return onward();
    const card = atEnd && !stayed && !busy && !lost && $('friend').hidden && $('lessons').hidden;
    say($('board'), atEnd && stayed && !busy ? 'What next?' : !atEnd && offered[0] ? `Ride ${offered[0].name} up` : '');
    const { outside: from } = settings;
    if ($('outside').ariaPressed !== String(from)) $('outside').ariaPressed = String(from);
    if ($('outside').hidden !== Boolean(replay)) $('outside').hidden = Boolean(replay);
    if ($('top').hidden !== !(steering || atEnd)) $('top').hidden = !(steering || atEnd);
    if ($('learn').hidden !== (mode !== 'ski' || busy)) $('learn').hidden = mode !== 'ski' || busy;
    if ($('camera').hidden !== !scene.furnished) $('camera').hidden = !scene.furnished;
    if (card) {
      const next = mode === 'race' && cup;
      say($('again'), trip && !trip.left ? 'Do the trip again' : !next ? AGAIN[mode] : cup.over ? 'Race the cup again' : CUP_RUNS[raced()] ? `Next: ${CUP_RUNS[raced()]}` : 'See who won');
      liftButtons.forEach((button, i) => say(button, offered[i] && `Take ${offered[i].name} back up`));
      say($('replay'), toWatch() ? 'Watch your run' : '');
      say($('send'), steering && linkToMine() ? 'Challenge a friend' : '');
      say($('crowd-race'), mode === 'race' && course.length ? (cup && !cup.over ? 'Leave the cup' : settings.crowd !== 'none' ? 'Race on your own' : 'Race a crowd') : '');
      say($('race-cup'), mode === 'race' && !cup ? 'Race the cup' : '');
      showResults();
    }
    if ($('finish').hidden !== card) return;
    $('finish').hidden = !card;
    $('ui').classList.toggle('done', card);
    if (!card) return;
    fillCard();
    closeSettings();
    if (!mapOpen()) $('again').focus({ preventScroll: true });
  }

  /** Everyone's times while the race is fresh, or the cup's table once it is over. It is rewritten only when something in it changes. */
  let listed = '';
  function showResults() {
    const racing = mode === 'race' && race && rivals?.people.length;
    const all = racing ? rivals.standings(race, free) : [];
    const rows = !racing ? [] : cup?.over ? cup.table().map((s) => [s.name, `${s.points} points`]) : all.map((p, k) => [p.name, p.out ? 'gave up' : p.time === null ? 'on the way' : (k ? `+${(p.comes - all[0].comes).toFixed(1)} s` : 'first') + (cup ? ` · ${POINTS[k]} ${POINTS[k] === 1 ? 'pt' : 'pts'}` : '')]);
    const now = JSON.stringify(rows);
    if (now === listed) return;
    listed = now;
    $('results').hidden = !rows.length;
    $('results').replaceChildren(...rows.map(([name, says], k) => {
      const row = cell('li', '', name === 'You' ? 'me' : '');
      row.append(cell('i', `${k + 1}`), cell('b', name), cell('span', says));
      return row;
    }));
  }
  function fillCard() {
    showResults();
    if (cup?.over) {
      $('finish-says').textContent = cup.place === 1 ? 'You won the cup!' : `${nth(cup.place)} in the cup`;
      $('finish-more').textContent = `${CUP_RUNS.length} races against ${cup.level} racers.${cups[cup.level] < cup.place ? ` Your best is ${nth(cups[cup.level])}.` : ''}`;
      return;
    }
    if (trip && !trip.left) {
      $('finish-says').textContent = 'The end of your trip';
      $('finish-more').textContent = sizeOf(trip);
      return;
    }
    const drop = metres(Math.abs(path.ground[0] - path.ground.at(-1)));
    const [says, more] = (mode === 'race' && result && [result[0], `${cup ? `Race ${raced()} of ${CUP_RUNS.length}. ` : ''}${placed()}${result[1]}`]) || (mode === 'jumps' && tally.count ? [`${tally.total.toLocaleString('en-US')} points`, `${tally.count} ${tally.count > 1 ? 'tricks' : 'trick'}${tally.longest > 1 ? `, up to ${tally.longest} in a row` : ''}. ${tally.total >= tricks ? 'Your best yet.' : `Your best is ${tricks.toLocaleString('en-US')}.`}`] : [`The bottom of ${traced ? 'your path' : run.name}`, `${km(path.length)} long, ${drop} down.`]);
    $('finish-says').textContent = says;
    $('finish-more').textContent = more;
  }

  /** Move everything on by dt seconds, and say where the camera is. */
  const place = (dt) => {
    if (replay || aloft) {
      if (!look.held && playing && performance.now() - look.released > 3500) look.toYaw = look.toPitch = 0;
      const follow = 1 - Math.exp(-dt * (look.held ? 14 : 2.2));
      look.yaw += (look.toYaw - look.yaw) * follow;
      look.pitch += (look.toPitch - look.pitch) * follow;
      if (replay) showReplay(dt);
      else showLift(dt);
      if (replay || aloft) return seen;
    }
    if (steering) skiFreely(dt);
    const p = steering ? free.pose(pose) : path.at(ride.s, pose);
    // The view drifts back to the run a few seconds after the mouse is let go.
    if (!look.held && playing && performance.now() - look.released > 3500) look.toYaw = look.toPitch = 0;
    const follow = 1 - Math.exp(-dt * (look.held ? 14 : 2.2));
    look.yaw += (look.toYaw - look.yaw) * follow;
    look.pitch += (look.toPitch - look.pitch) * follow;
    lean += ((settings.lean ? 1 : 0) - lean) * (1 - Math.exp(-dt * 2));
    nudge *= Math.exp(-dt * 0.8);
    const toLake = (p.lakeYaw + nudge) * lean;
    // Where motion is to be kept calm, the view looks the way one is going while the body spins.
    const spins = calmMotion && steering && (free.flight || free.slide || free.round > 0);
    steady += ((spins ? 1 : 0) - steady) * (1 - Math.exp(-dt / 0.05));
    if (steady > 0.01) p.heading += wrap(free.going - p.heading) * steady;
    p.yaw = p.heading + toLake + look.yaw;
    p.pitch = tilt(p.pitch, toLake + look.yaw, look.pitch);
    if (calmMotion) p.roll = 0;
    Object.assign(seen, p, { zoom: 1 });
    const out = settings.outside ? 1 : 0;
    outside = calmMotion ? out : clamp(outside + Math.sign(out - outside) * (dt / STEP_BACK), 0, 1);
    if (Math.abs(outside - out) < 1e-6) outside = out;
    if (outside > 0) {
      follower.step(body(), toLake + look.yaw, look.pitch, dt, watched);
      const t = outside * outside * (3 - 2 * outside);
      for (const k of ['x', 'y', 'z', 'pitch', 'roll']) seen[k] += (watched[k] - seen[k]) * t;
      seen.yaw += wrap(watched.yaw - seen.yaw) * t;
    } else follower.cut();
    if (handBack > 0) {
      handBack = Math.max(0, handBack - dt / (from.takes ?? GLIDE_BACK));
      const t = handBack * handBack * (3 - 2 * handBack);
      seen.x += (from.x - seen.x) * t;
      seen.z += (from.z - seen.z) * t;
      seen.y = Math.max(seen.y + (from.y - seen.y) * t, height(seen.x, seen.z) + 1);
      seen.yaw += wrap(from.yaw - seen.yaw) * t;
      seen.pitch += (from.pitch - seen.pitch) * t;
      seen.roll += (from.roll - seen.roll) * t;
      seen.zoom += ((from.zoom ?? 1) - seen.zoom) * t;
    }
    return seen;
  };
  let lean = settings.lean ? 1 : 0;
  let steady = 0; // 1 while the view is held still through a spin
  /** How the rider's own skis are moving, for the scene; null when the guided ride only glides. */
  const own = () => {
    if (aloft) return null;
    if (replay) return { ...replay.now, outside: true };
    if (outside > 0.3) return { ...body(), outside: true };
    if (steering) return { x: free.x, z: free.z, heading: free.heading, speed: playing ? free.speed : 0, edge: free.edge, skid: playing ? free.skid : 0, air: free.air, feet: free.y, lying: free.lying * free.side, grab: free.grab, holds: free.holds, brake: free.fallen || free.air ? 0 : controls().brake, board: boarding(), set: free.set, ...free.under };
    if (!skied || handBack > 0) return null;
    return { x: pose.x, z: pose.z, heading: pose.heading, faces: pose.yaw - look.yaw, board: boarding(), speed: playing ? ride.v : 0, edge: clamp(path.at(ride.s, feel).roll / HARD_TURN, -1, 1) };
  };

  /** Where the lamp on one's helmet is and which way it shines, for the scene, or null while it is off. */
  function headlamp() {
    if (!settings.headlamp || !isDark() || aloft?.top) return null;
    const from = replay ? { ...replay.now, y: replay.now.feet + 1.7 } : steering ? { x: free.x, z: free.z, y: free.eye, heading: free.heading, lying: free.lying } : { x: seen.x, z: seen.z, y: seen.y, heading: aloft ? seen.yaw : pose.heading };
    // It turns with the head: with the view, through one's own eyes.
    const way = replay || outside > 0.5 ? from.heading : steering || !aloft ? from.heading + (seen.yaw - pose.heading) * 0.8 : from.heading;
    return { x: from.x, y: from.y, z: from.z, way, tip: replay || outside > 0.5 ? pitchAt(from) : seen.pitch - 0.16, own: replay || outside > 0.5 };
  }
  /** How the snow falls away ahead of a spot, as an angle, for a lamp that points along it. */
  const pitchAt = ({ x, z, heading }) => Math.atan2(height(x + 14 * Math.sin(heading), z - 14 * Math.cos(heading)) - height(x, z), 14) - 0.1;

  /** The ghost, for the scene, while there is a race for it to be in. */
  const haunting = () => (ghost && race && race.state !== 'finished' && !replay ? Object.assign(ghostAt(ghost, race.time, shade), { board: Boolean(ghost.board) }) : null);
  const shade = {};

  // ---- Elevation profile, which is also the scrubber ----
  const profile = $('profile');
  let range = [0, 1];
  const profileY = (h) => 8 + (1 - (h - range[0]) / (range[1] - range[0] || 1)) * 58;
  function drawProfile() {
    const g = path.ground;
    range = [Math.min(...g), Math.max(...g)];
    const top = Array.from({ length: 201 }, (_, i) => {
      const k = Math.round((i / 200) * (g.length - 1));
      return `${i * 5},${profileY(g[k]).toFixed(1)}`;
    }).join('L');
    const svg = profile.querySelector('svg');
    svg.setAttribute('viewBox', '0 0 1000 74');
    for (const p of svg.children) p.setAttribute('d', `M0,74L${top}L1000,74Z`);
    profile.setAttribute('aria-valuemax', Math.round(path.length));
    $('top-height').textContent = metres(g[0]);
    $('bottom-height').textContent = metres(g.at(-1));
    shown = '';
  }
  let shown = '';
  let marked = null; // the share and height last drawn
  let profileWide = 0; // measured only when the window changes, as asking every frame is slow
  addEventListener('resize', () => (marked = null));
  function showPlace() {
    const s = replay?.now.s ?? ride.s;
    const ground = replay ? seen.ground : pose.ground;
    const share = s / path.length;
    const rounded = Math.round(ground);
    if (marked && shown && Math.abs(share - marked[0]) < 0.0004 && rounded === marked[1]) return;
    if (!marked) profileWide = profile.clientWidth;
    marked = profileWide ? [share, rounded] : null;
    const text = metres(ground);
    profile.querySelector('.done').style.clipPath = `inset(0 ${100 - share * 100}% 0 0)`;
    const { style } = $('marker');
    style.left = `${share * 100}%`;
    style.top = `${profileY(ground)}px`;
    const { style: label } = $('here');
    label.left = style.left;
    label.top = style.top;
    const room = 80 / (profileWide || 1000); // clear of the height at the top of the run
    label.opacity = share < Math.max(0.09, room) || share > 0.93 ? 0 : 1;
    if (text !== shown) {
      $('here').textContent = shown = text;
      profile.setAttribute('aria-valuenow', Math.round(s));
      profile.setAttribute('aria-valuetext', `${km(s)} down, at ${text}`);
    }
  }
  const scrubTo = (s) => {
    if (replay) {
      replay.time = Math.min(replay.film.timeAt(s), replay.film.long - 0.5); // moves through the replay, not the run
      replay.k = -1;
      return;
    }
    if (cup && mode === 'race' && race?.state === 'finished') return nextInCup();
    putAway();
    ride.s = clamp(s, 0, path.length);
    ride.v = 0;
    handBack = 0;
    if (steering) standOn(ride.s);
    showButton();
  };
  const scrub = (e) => {
    const box = profile.getBoundingClientRect();
    scrubTo(((e.clientX - box.left) / box.width) * path.length);
  };
  let scrubbing = false;
  profile.addEventListener('pointerdown', (e) => {
    if (e.button || e.ctrlKey) return;
    profile.setPointerCapture(e.pointerId);
    scrubbing = true;
    scrub(e);
  });
  profile.addEventListener('pointermove', (e) => scrubbing && scrub(e));
  for (const end of ['pointerup', 'pointercancel']) profile.addEventListener(end, () => {
    scrubbing = false;
    if (steering) view.focus({ preventScroll: true }); // so the arrow keys steer again
  });
  profile.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -25, ArrowDown: -25, ArrowRight: 25, ArrowUp: 25, PageUp: -250, PageDown: 250, Home: -1e9, End: 1e9 }[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    scrubTo((replay?.now.s ?? ride.s) + move);
  });

  /** Back to the top of the same run, guided or steering, whichever it was. */
  function toTheTop() {
    putAway();
    stayed = false;
    if (!steering) film.clear(); // a guided ride isn't filmed, and an older run would pass for it
    ride = new Ride(path.length);
    handBack = 0;
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    playing = true;
    if (steering) {
      letGo();
      standOn(0, PUSH_OFF);
    } else if (mode !== 'ride') startSteering();
    showButton();
    view.focus({ preventScroll: true });
  }
  $('top').addEventListener('click', () => veil(startAgain));

  const ICONS = { Pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z', Play: 'M8 5l11 7-11 7z', 'Ride again': 'M12 5V1.5L6.5 6 12 10.500V7.200a5 5 0 1 1-5 5H4.800A7.200 7.200 0 1 0 12 5z' };
  function showButton() {
    // A moment after the finish, so that crossing it can be enjoyed.
    const atEnd = steering ? arrived > 1.2 : ride.done;
    if (!atEnd) stayed = false;
    showChoices(atEnd);
    const label = ride.done && !steering && !replay && !aloft ? 'Ride again' : playing ? 'Pause' : 'Play';
    if ($('play').title === label) return;
    $('play').title = label;
    $('play').setAttribute('aria-label', label);
    $('play').querySelector('path').setAttribute('d', ICONS[label]);
  }
  const togglePlay = () => {
    if (ride.done && !steering && !replay && !aloft) {
      ride = new Ride(path.length);
      film.clear();
      handBack = 0;
      playing = true;
    } else playing = !playing;
    showButton();
  };
  $('play').addEventListener('click', togglePlay);

  // A phone would dim and lock partway down, as nobody touches it during the ride.
  const stayAwake = async () => {
    const wanted = () => TOUCH && !lost && playing && (steering || replay || (aloft && !aloft.top) || !ride.done) && !document.hidden;
    if (wanted() === Boolean(awake) || awake === 'asking' || !navigator.wakeLock) return;
    if (awake) {
      if (awake !== 'refused') awake.release();
      awake = null;
      return;
    }
    awake = 'asking';
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!wanted()) {
        awake = null;
        return lock.release();
      }
      awake = lock;
      lock.addEventListener('release', () => awake === lock && (awake = null));
    } catch {
      awake = 'refused'; // low battery, say; the ride goes on
    }
  };
  // Ask again after a touch, or on coming back to the page.
  const askAgain = () => awake === 'refused' && (awake = null);
  addEventListener('pointerup', askAgain);
  document.addEventListener('visibilitychange', askAgain);

  // ---- Looking around ----
  const view = $('view');
  let last;
  let finger; // the one that turns the view; a second one is ignored
  view.addEventListener('pointerdown', (e) => {
    if (steering && !replay && e.pointerType === 'touch') {
      closeSettings();
      using = 'touch';
      if (stick.finger !== null) return;
      view.setPointerCapture(e.pointerId);
      Object.assign(stick, { finger: e.pointerId, x: e.clientX, y: e.clientY });
      return;
    }
    if (e.button || e.ctrlKey || look.held) return; // a right-click opens the menu, which would swallow the release
    finger = e.pointerId;
    view.setPointerCapture(e.pointerId);
    last = [e.clientX, e.clientY];
    look.held = true;
    closeSettings();
  });
  view.addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.finger) {
      const [x, y] = [(e.clientX - stick.x) / STICK, (e.clientY - stick.y) / STICK];
      Object.assign(stick, { steer: clamp(x, -1, 1), brake: clamp(y * 1.3 - 0.3, 0, 1), push: y < -0.5 });
      if (!playing && Math.hypot(x, y) > 0.2) togglePlay();
      return;
    }
    if (!look.held || e.pointerId !== finger) return;
    turn((last[0] - e.clientX) * 0.0032, (e.clientY - last[1]) * 0.0026);
    last = [e.clientX, e.clientY];
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    view.addEventListener(end, (e) => {
      if (e.pointerId === stick.finger) Object.assign(stick, { finger: null, steer: 0, brake: 0, push: false });
      if (!look.held || e.pointerId !== finger) return;
      look.held = false;
      look.released = performance.now();
    });
  const turn = (yaw, pitch) => {
    const most = aloft || settings.outside ? Math.PI : LOOK.yaw; // one can turn right round on a chair, and round the skier
    look.toYaw = clamp(look.toYaw + yaw, -most, most);
    look.toPitch = clamp(look.toPitch + pitch, -LOOK.pitch, LOOK.pitch);
    look.released = performance.now();
  };

  // ---- Map ----
  for (const [colour, label] of [['green', 'Easier (green)'], ['blue', 'More difficult (blue)'], ['black', 'Most difficult (black)']]) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const r of runs) if (r.colour === colour) group.append(new Option(`${r.name}, ${km(r.length)}`, r.name));
    if (group.children.length) $('run').append(group);
  }
  $('run').append(new Option('A path of your own', 'own'), new Option('Your trip', 'trip'));
  const showRun = () => {
    $('run').value = trip ? 'trip' : traced ? 'own' : run.name;
    $('run').querySelector('[value=trip]').hidden = $('run').querySelector('[value=trip]').disabled = !trip;
    $('run').querySelector('[value=own]').hidden = $('run').querySelector('[value=own]').disabled = !mine;
    $('where').textContent = cup?.over ? 'The cup' : cup ? `The cup, race ${cup.at + 1} of ${CUP_RUNS.length}: ${run.name}` : today ? `Course of the day: ${run.name}` : trip ? (trip.parts.length > 1 ? `Your trip, part ${trip.k + 1} of ${trip.parts.length}` : 'Your trip, Heavenly') : traced ? 'Your own path, Heavenly' : run.name === 'Ridge Run' ? 'Heavenly, Lake Tahoe' : `${run.name}, Heavenly`;
  };
  /** Ride a mapped run, from the list or the map, or 'own' for the path last traced. */
  const chooseRun = (name) => {
    const picked = name === 'own' ? null : runs.find((r) => r.name === name);
    if (!picked && !(name === 'own' && mine)) return;
    if (picked) run = picked;
    traced = picked ? null : mine;
    trip = null;
    $('bests').hidden = true;
    hideLog();
    save();
    usePath(traced ?? run.line);
    showRun();
    trailMap.rider = clicked[0];
    trailMap.frame(clicked);
    describe(trailMap.points);
  };
  /** How big a trip is, in words. */
  const sizeOf = ({ parts }) => {
    const [lifts, snow] = [parts.filter((p) => p.lift), parts.filter((p) => !p.lift)];
    const sum = (what) => snow.reduce((all, p) => all + p[what], 0);
    return [lifts.length && `${lifts.length} ${lifts.length > 1 ? 'lifts' : 'lift'}`, snow.length && `${km(sum('length'))} on snow, ${metres(sum('drop'))} down`].filter(Boolean).join(', ') + '.';
  };
  let places = null; // everywhere the lifts and runs lead, worked out the first time a trip is planned
  /** The trip between the points on the map, and what to say of it. */
  const describeTrip = (points) => {
    places ??= joinUp(trails, lifts, (x, z) => terrain.near.inset(x, z), height);
    const limit = $('limit').value;
    const [start, finish] = points;
    const click = TOUCH ? 'tap' : 'click';
    // The lists follow the map: a spot picked there has no name.
    for (const [id, spot] of [['from', start], ['to', finish]]) if (spot !== spots[$(id).value]?.at) $(id).value = '';
    $('to').disabled = !start;
    const planned = (trailMap.trip = finish ? planTrip(places, start, finish, limit) : null);
    // Shown where the trip really starts and ends.
    const at = ({ x, z }) => [x, z];
    trailMap.ends = planned ? [at(planned.from), at(planned.to)] : start ? [at(placeNear(places, start, limit)), ...(finish ? [finish] : [])] : [];
    const early = planned?.parts.some((p) => p.lift) && !scene.furnished;
    $('ride-path').disabled = !planned || early;
    const says = () => {
      if (!start) return `${click === 'tap' ? 'Tap' : 'Click'} where the trip should start, on any run or lift.`;
      if (!finish) return `Now ${click} where it should finish.`;
      if (planned) return `${tell(planned.parts)} ${sizeOf(planned)}${early ? ' The lifts are still being brought in.' : ' Drag either end to move it.'}`;
      const harder = LIMITS.slice(LIMITS.indexOf(limit) + 1).find((l) => planTrip(places, start, finish, l));
      return harder ? `The mapped way there takes a ${harder} run. Allow those, or pick somewhere else.` : 'No mapped lifts and runs lead from the one to the other. Pick somewhere else.';
    };
    $('map-says').textContent = says();
    return [];
  };
  const describe = (points) => {
    const { tracing, planning, placing } = trailMap;
    $('map').classList.toggle('tracing', placing);
    $('undo').hidden = !tracing;
    $('undo').disabled = !points.length;
    $('trace').hidden = $('plan').hidden = $('run').hidden = placing;
    $('limit').hidden = $('from').hidden = $('to').hidden = !planning;
    $('use-mapped').hidden = !placing;
    $('ride-path').textContent = planning ? 'Ride the trip' : trip ? 'Start the trip again' : 'Start from the top';
    if (planning) return describeTrip(points);
    if (trip && !tracing) {
      $('ride-path').disabled = false;
      $('map-says').textContent = `${tell(trip.parts)} ${sizeOf(trip)}`;
      return path.traced;
    }
    const enough = points.length > 1;
    const draft = enough ? new RidePath(points, height) : null;
    const long = draft && draft.length >= SHORTEST;
    $('ride-path').disabled = !long;
    if (!draft) {
      $('map-says').textContent = points.length ? `Now ${TOUCH ? 'tap' : 'click'} further down the slope.` : `${TOUCH ? 'Tap' : 'Click'} where the ride should start.`;
      return points;
    }
    const drop = draft.ground[0] - draft.ground.at(-1);
    const steep = steepness(draft.ground, draft.length);
    const rated = !tracing && !traced && { green: 'Easier', blue: 'More difficult', black: 'Most difficult' }[run.colour];
    const facts = `${rated ? `${rated}, ` : ''}${km(draft.length)} long, ${drop >= 0 ? 'drops' : 'climbs'} ${metres(Math.abs(drop))}.${long && drop > 0 ? ` ${Math.round(steep.average)}° steep on average, ${Math.round(steep.steepest)}° at its steepest.` : ''}`;
    $('map-says').textContent = !long ? 'Keep going: a ride needs at least 100 m.'
      : drop < 0 ? `${facts} It ends higher than it starts.`
      : tracing ? `${facts} Drag any point to move it.` : facts;
    return draft.traced;
  };
  const trailMap = new TrailMap($('map-canvas'), terrain, trails, describe, runs, chooseRun);
  const mapOpen = () => !$('map').hidden;
  const openMap = () => {
    closeSettings();
    letGo();
    $('gauge').hidden = true;
    $('map').hidden = false;
    $('ui').inert = view.inert = $('next').inert = $('finish').inert = $('lessons').inert = true;
    trailMap.setPath(traced ?? run.line, path.traced, trip);
    showRun();
    trailMap.rider = [pose.x, pose.z];
    describe(trailMap.points);
    $('ride-path').focus({ preventScroll: true });
  };
  const shutMap = () => {
    hideLog();
    $('bests').hidden = true;
    $('gauge').hidden = !(steering || replay || (aloft && !aloft.top));
    $('map').hidden = true;
    $('ui').inert = view.inert = $('next').inert = $('finish').inert = $('lessons').inert = false;
    trailMap.tracing = trailMap.planning = false;
    view.focus({ preventScroll: true });
  };
  /** Back to the mountain. If another run was picked, carry on with that one. */
  const closeMap = () => {
    shutMap();
    if (mode !== 'ride' && !steering && !aloft && !replay) carryOn();
  };
  $('open-map').addEventListener('click', openMap);
  $('close-map').addEventListener('click', closeMap);
  $('trace').addEventListener('click', () => {
    hideLog();
    trailMap.startTracing();
  });
  const spots = spotsOf(lifts, runs).filter(({ at }) => terrain.near.inset(...at) > 0);
  for (const [i, [id, label]] of [['from', 'Start: on the map'], ['to', 'Finish: on the map']].entries()) {
    $(id).append(new Option(label, ''), ...spots.map(({ name }, k) => new Option(name, k)));
    $(id).addEventListener('change', () => {
      if ($(id).value === '') trailMap.points.length = Math.min(trailMap.points.length, i);
      else trailMap.points[i] = spots[$(id).value].at;
      trailMap.changed();
      if (trailMap.trip) {
        trailMap.fit(); // a spot picked by name may be out of view
        trailMap.draw();
      }
    });
  }
  $('plan').addEventListener('click', () => {
    hideLog();
    trailMap.startPlanning();
    $('from').focus({ preventScroll: true });
  });
  $('limit').addEventListener('change', () => trailMap.changed());
  $('undo').addEventListener('click', () => trailMap.undo());
  $('use-mapped').addEventListener('click', () => {
    // Give up tracing and go back to what was being ridden.
    trailMap.setPath(traced ?? run.line, path.traced, trip);
    trailMap.frame(trailMap.points);
    describe(trailMap.points);
  });
  $('run').addEventListener('change', () => chooseRun($('run').value));
  const ridePath = () => {
    if ($('ride-path').disabled) return;
    if (trailMap.planning || (trip && !trailMap.tracing)) {
      const going = trailMap.planning ? trailMap.trip : trip;
      shutMap();
      return setOut(going);
    }
    if (trailMap.tracing) {
      trip = null;
      traced = mine = trailMap.points.map((p) => p.map((v) => Math.round(v * 10) / 10));
      save();
      usePath(traced);
      showRun();
    }
    shutMap();
    putAway();
    carryOn();
    showButton();
  };
  $('ride-path').addEventListener('click', ridePath);

  // ---- Medals and the course of the day ----
  /** Today's course: {key, run, vary, gates}. The first run in its order with room for gates. */
  let daily = null;
  function dailyCourse() {
    const { key, names, vary } = courseOfTheDay(new Date(), runs);
    if (daily?.key === key) return daily;
    for (const name of names) {
      const on = runs.find((r) => r.name === name);
      const { gates, line } = gatesOn(on, key, vary);
      if (gates.length && aimsFor(nameOf(key, gates, false), gates, line, GEAR.skis).length) return (daily = { key, run: on, vary, gates, line });
    }
    return null;
  }
  const raceOn = (name, day = null, inCup = null) => veil(() => {
    shutMap();
    putAway();
    stopSteering();
    setGates(false);
    chooseRun(name);
    [today, cup] = [day, inCup];
    mode = 'race';
    setGates(true);
    showRun();
    startAgain();
    showButton();
  });
  $('day').addEventListener('click', () => {
    const day = dailyCourse();
    if (day) raceOn(day.run.name, day);
  });
  const cell = (tag, text, kind) => {
    const made = document.createElement(tag);
    if (text) made.textContent = text;
    if (kind) made.className = kind;
    return made;
  };
  /** A line of the list: the course, one's best, the medal it earned, and what the next one takes. */
  function bestLine(says, name, { gates, line }, go) {
    const row = cell('li');
    const button = cell('button');
    button.type = 'button';
    const record = best[name];
    const goals = aimsFor(name, gates, line);
    const medal = record ? medalFor(record, goals) : null;
    const next = goals.findLast((a) => !record || medalFor(record, [a]) === null);
    button.append(cell('i', '', `medal ${medal ?? 'none'}`), cell('b', says), cell('span', record ? clock(record) : ''), cell('small', [medal && `${medal} medal`, next && `${next.medal} ${clock(next.time)}`, !goals.length && `${gates.length - 2} gates`].filter(Boolean).join(' · ')));
    button.addEventListener('click', go);
    row.append(button);
    return row;
  }
  let listing = 0; // goes up when a newer list replaces one still being worked out
  async function showBests() {
    if (!$('bests').hidden) return void ($('bests').hidden = true);
    hideLog();
    const mine = ++listing;
    $('bests').hidden = false;
    $('bests-list').replaceChildren();
    $('bests-says').textContent = 'Working out the times to beat';
    const without = [];
    const won = { gold: 0, silver: 0, bronze: 0 };
    let raced = 0;
    await new Promise((r) => setTimeout(r));
    const day = dailyCourse();
    if (day) $('bests-list').append(bestLine(`Course of the day: ${day.run.name}`, nameOf(day.key, day.gates), day, () => raceOn(day.run.name, day)));
    for (const r of runs) {
      await new Promise((then) => setTimeout(then));
      if (mine !== listing || $('bests').hidden) return;
      const { gates, line } = gatesOn(r);
      if (!gates.length) {
        without.push(r.name);
        continue;
      }
      const name = nameOf(r.name, gates);
      $('bests-list').append(bestLine(r.name, name, { gates, line }, () => raceOn(r.name)));
      if (!best[name]) continue;
      raced++;
      const medal = medalFor(best[name], aimsFor(name, gates, line));
      if (medal) won[medal]++;
    }
    const stood = Object.entries(cups).map(([on, place]) => `${on} ${nth(place)}`);
    if (stood.length) $('bests-list').append(cell('li', `Best in the cup: ${stood.join(', ')}.`, 'without'));
    const some = Object.entries(won).filter(([, n]) => n).map(([medal, n]) => `${n} ${medal}`);
    $('bests-says').textContent = raced ? `${raced} of ${runs.length - without.length} runs raced${boarding() ? ' on a snowboard' : ''}${some.length ? `: ${some.join(', ')}` : ''}.` : `Pick a run to race it${boarding() ? ' on your snowboard' : ''}.`;
    if (without.length) $('bests-list').append(cell('li', `No room for gates: ${without.join(', ')}.`, 'without'));
  }
  $('open-bests').addEventListener('click', showBests);
  $('close-bests').addEventListener('click', () => {
    $('bests').hidden = true;
    $('open-bests').focus();
  });

  // ---- The day so far ----
  const log = new DayLog(stored(LOG));
  let written = 0; // when the log was last stored
  function keepLog() {
    written = performance.now();
    if (log.day || log.before) store(LOG, String(log));
  }
  /** Write down where one has got to. Call once a picture, after place(). */
  function noteDown() {
    if (aloft?.top) return log.rest();
    if (scrubbing || replay || handBack > 0) return log.lift();
    if (!playing) return;
    const date = dateOf(new Date());
    if (aloft) {
      const { posts } = aloft.lift;
      const [a, b] = [posts[0], posts.at(-1)];
      const share = clamp(scene.lifts.ridden(scene.clock).gone / aloft.lift.length, 0, 1);
      const [x, z] = [a.x + (b.x - a.x) * share, a.z + (b.z - a.z) * share];
      log.follow({ x, z, y: height(x, z), speed: 0, lift: aloft.lift.name }, date, Date.now());
    } else {
      const part = trip && !trip.left && trip.parts[trip.k].runs;
      const on = part ? { name: [...new Set(part.map((r) => r.name).filter(Boolean))].join(', then ') || 'A run without a name', colour: '' } : traced ? { name: 'Your own path', colour: '' } : { name: run.name, colour: run.colour };
      const at = steering ? free : pose;
      log.follow({ x: at.x, z: at.z, y: height(at.x, at.z), speed: steering ? free.speed : ride.v, run: on }, date, Date.now());
    }
    if (performance.now() - written > 15000) keepLog();
  }
  addEventListener('pagehide', keepLog);
  document.addEventListener('visibilitychange', () => document.hidden && keepLog());
  // Deleted in another tab, it is gone here too; and one in the background takes over what the other wrote.
  addEventListener('storage', ({ key, newValue }) => {
    if (key !== LOG && key !== null) return;
    if (!newValue) log.clear();
    else if (document.hidden) log.read(newValue);
    if (!$('log').hidden) showLog();
  });
  const dayName = ({ date }) => new Date(`${date}T12:00`).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const dayFacts = (day) => [['Runs', day.runs.length], ['Lifts', day.lifts.length], ['Distance', `${(day.distance / 1000).toFixed(1)} km`], ['Metres down', metres(day.down)], ['Top speed', `${Math.round(day.top * 3.6)} km/h`]].map(([name, value]) => [name, String(value)]);
  const often = (n) => (n > 1 ? `, ${n} times` : '');
  let paged = null; // the day the panel shows
  function showLog(day = log.days[0]) {
    const any = Boolean(day);
    const other = log.days.find((d) => d !== day);
    paged = day;
    $('open-log').setAttribute('aria-expanded', 'true');
    $('log-other').hidden = !other;
    $('log-other').textContent = other === log.before ? 'The day before' : 'The latest day';
    $('bests').hidden = true;
    $('log').hidden = false;
    for (const id of ['log-sums', 'log-list', 'log-does']) $(id).hidden = !any;
    $('log-says').textContent = any ? `${dayName(day)}. Kept in this browser only.` : 'Nothing yet. Ride or ski for a little, and it shows here.';
    if (!any) return trailMap.showDay(null);
    $('log-sums').replaceChildren(...dayFacts(day).map(([name, value]) => {
      const pair = document.createElement('div');
      pair.append(cell('dt', name), cell('dd', value));
      return pair;
    }));
    const lifts = new Map();
    for (const name of day.lifts) lifts.set(name, (lifts.get(name) ?? 0) + 1);
    $('log-list').replaceChildren(...summed(day.runs).map((r) => {
      const row = document.createElement('li');
      row.append(cell('b', r.name), cell('span', r.times > 1 ? `× ${r.times}` : ''), cell('small', `${km(r.long)}, ${metres(r.down)} down, up to ${Math.round(r.top * 3.6)} km/h`));
      return row;
    }), ...[...lifts].map(([name, n]) => {
      const row = document.createElement('li');
      row.append(cell('b', name), cell('span', n > 1 ? `× ${n}` : ''), cell('small', 'Lift'));
      return row;
    }));
    trailMap.showDay(day.lines.length ? day.lines : null); // last, as the map keeps clear of the panel
  }
  function hideLog() {
    if ($('log').hidden) return;
    $('open-log').setAttribute('aria-expanded', 'false');
    $('log').hidden = true;
    trailMap.showDay(null);
  }
  $('open-log').addEventListener('click', () => ($('log').hidden ? showLog() : hideLog()));
  $('close-log').addEventListener('click', () => {
    hideLog();
    $('open-log').focus();
  });
  $('log-other').addEventListener('click', () => showLog(log.days.find((d) => d !== paged)));
  $('log-clear').addEventListener('click', () => {
    log.clear(paged);
    if (log.days.length) keepLog();
    else forgetStored(LOG);
    showLog();
    $('log-says').textContent = 'Deleted.';
    $('close-log').focus();
  });
  $('log-save').addEventListener('click', () => {
    const day = paged;
    const lifts = new Map();
    for (const name of day.lifts) lifts.set(name, (lifts.get(name) ?? 0) + 1);
    const rows = [...summed(day.runs).map((r) => `${r.name}${often(r.times)}`), ...[...lifts].map(([name, n]) => `${name} lift${often(n)}`)];
    dayPicture(terrain.near, trails, day.lines, { title: ['A day on Ridge Run', dayName(day)], facts: dayFacts(day), rows, names: new Set([...day.runs.flatMap((r) => r.name.split(', then ')), ...day.lifts]) }).toBlob((blob) => {
      if (!blob) return void ($('log-says').textContent = "Couldn't make the picture. Try again.");
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `ridge-run-${day.date}.png` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      $('log-says').textContent = 'Saved with your downloads.';
    });
  });

  // ---- Settings ----
  const closeSettings = () => {
    $('settings').hidden = true;
    $('open-settings').setAttribute('aria-expanded', 'false');
  };
  const toggleSettings = () => {
    $('settings').hidden = !$('settings').hidden;
    $('open-settings').setAttribute('aria-expanded', String(!$('settings').hidden));
  };
  $('open-settings').addEventListener('click', toggleSettings);
  let guide; // names what is in view; its list is fetched the first time it is wanted
  const callGuide = async () => {
    if (guide !== undefined) return;
    guide = null;
    $('guide-says').textContent = '';
    try {
      guide = new Guide($('names'), gather(await fetchList('places'), lifts, terrain.meta.lake, height), height, SMALL);
    } catch (error) {
      console.error(error);
      guide = undefined;
      settings.guide = $('guide').checked = false;
      $('guide-says').textContent = "The names didn't load. Check your connection, then try again.";
      if ($('settings').hidden) toggleSettings(); // where that is said
      save();
    }
  };
  const topAt = (x, z) => forest.topAt(x, z);
  const applySettings = () => {
    $('speed').value = settings.speed;
    $('speed-value').textContent = `${settings.speed} km/h`;
    $('guide').checked = settings.guide;
    if (settings.guide) callGuide();
    else guide?.hide();
    $('lean').checked = settings.lean;
    $('grain').checked = settings.grain;
    $('ski').checked = settings.ski;
    $('sound').checked = settings.sound;
    $('tilt').checked = settings.tilt;
    if (!settings.tilt) sensor.stop();
    $('time').value = settings.time;
    $('steering').value = settings.steering;
    if (free) free.feel = FEEL[settings.steering];
    $('gear').value = settings.gear;
    const ski = modeButtons[MODES.indexOf('ski')];
    [ski.textContent, ski.title] = boarding() ? ['Board', 'Snowboard it yourself (2)'] : ['Ski', 'Ski it yourself (2)'];
    if (free && free.gear !== GEAR[settings.gear]) {
      free.gear = GEAR[settings.gear];
      if (race && race.state !== 'finished') veil(startAgain); // half a race on each would be neither
    }
    $('crowd').value = settings.crowd;
    $('headlamp').checked = settings.headlamp;
    $('weather').value = settings.weather;
    $('quality').value = settings.quality;
    scene.grain.value = settings.grain ? 1 : 0;
    if (settings.quality !== chosen) choosePixels();
    if (settings.weather !== scene.weather) scene.setWeather(settings.weather);
    if (settings.ski !== skied) chooseWay();
    if (settings.sound !== sound.on && (settings.sound ? navigator.userActivation?.hasBeenActive : true)) sound.turn(settings.sound);
    return chooseTime();
  };
  document.addEventListener('visibilitychange', () => sound.hush(document.hidden));
  // Sound left on from last time has to wait for the first click or key.
  for (const kind of ['pointerup', 'keydown']) addEventListener(kind, () => settings.sound && !lost && !sound.playing && sound.turn(true));
  // Phones say how they are held only once asked, and an iPhone wants a tap first, on every visit.
  const canTilt = TOUCH && Tilt.possible;
  $('tilts').hidden = !canTilt;
  const listen = async () => {
    const heard = await sensor.start();
    if (heard) return settings.tilt || sensor.stop();
    if (heard === null && $('settings').hidden) return; // it could not be asked just then, so it is again at the next tap
    settings.tilt = $('tilt').checked = false;
    $('tilt-says').textContent = 'This phone did not allow it. You can still slide a finger.';
    save();
  };
  $('tilt').addEventListener('change', () => {
    $('tilt-says').textContent = '';
    if ($('tilt').checked) listen();
  });
  for (const kind of ['touchend', 'click']) addEventListener(kind, () => canTilt && settings.tilt && !sensor.listening && !sensor.asking && listen());
  $('settings').addEventListener('input', () => {
    settings = { ...settings, steering: $('steering').value, gear: $('gear').value, speed: Number($('speed').value), guide: $('guide').checked, lean: $('lean').checked, grain: $('grain').checked, ski: $('ski').checked, sound: $('sound').checked, tilt: $('tilt').checked, crowd: $('crowd').value, headlamp: $('headlamp').checked, time: $('time').value, weather: $('weather').value, quality: $('quality').value };
    applySettings();
    save();
    if (settings.crowd !== 'none') level = settings.crowd;
    if (cup && settings.crowd !== cup.level) {
      cup = null;
      showRun();
    }
    if (race && race.state !== 'finished' && settings.crowd !== (rivals?.level ?? 'none')) veil(startAgain); // the others can't join halfway
  });
  $('dawn').addEventListener('click', () => {
    minute = STARTS;
    scene.jumpTo(minute);
    scene.dusk = false;
    showClock();
  });
  $('forget').addEventListener('click', () => {
    try {
      localStorage.removeItem(STORE);
    } catch {
      // Storage is blocked, so nothing was saved.
    }
    if (mode !== 'ride') begins('ride');
    settings = { ...DEFAULTS };
    log.clear();
    forgetStored(LOG);
    ghosts.forget();
    learned.clear();
    ghost = null;
    best = {};
    cups = {};
    cup = null;
    tricks = 0;
    tally = new Tally();
    rival = null;
    friendly = false;
    mine = null;
    showRun();
    if (traced || trip || run !== runs[0]) {
      [run, traced, trip] = [runs[0], null, null];
      usePath(run.line);
      showRun();
    }
    applySettings();
    showRace();
    $('forget').textContent = 'Deleted';
  });

  // ---- Keys ----
  addEventListener('keydown', (e) => {
    if (lost || !rolling) return; // there is nothing to steer, start again or show on the map until the ride is under way
    if (photo) return keyPhoto(e);
    const command = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape' && !$('log').hidden) {
      hideLog();
      $('open-log').focus();
      return;
    }
    if (e.key === 'Escape' && !$('bests').hidden) {
      $('bests').hidden = true;
      $('open-bests').focus();
      return;
    }
    if (e.key === 'Escape' && !$('settings').hidden) {
      closeSettings();
      $('open-settings').focus();
      return;
    }
    if (command && e.key === ',') {
      e.preventDefault();
      if (mapOpen()) closeMap();
      return toggleSettings();
    }
    if (e.key === 'Escape' && !$('friend').hidden) return $('friend-choices').lastElementChild.click();
    if (e.key === 'Escape' && mapOpen()) return closeMap();
    if (e.key === 'Escape' && !$('lessons').hidden) return hideLessons();
    if (e.key === 'Escape' && replay) return putAway();
    if (e.key === 'Escape' && !$('finish').hidden) return $('stay').click();
    if (e.target.matches('input, select')) return;
    if (mapOpen()) {
      if (e.key === 'Backspace' || (command && e.key === 'z')) {
        e.preventDefault();
        trailMap.undo();
      } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') ridePath();
      return;
    }
    if (command || e.altKey) return;
    const control = steering && !replay && KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (control) {
      e.preventDefault();
      held.add(control);
      using = 'keys';
      if (!playing) togglePlay();
      return; // steering leaves the other controls faded
    }
    if (e.key.toLowerCase() === 'm') openMap();
    else if (e.key.toLowerCase() === 'r') e.repeat || startAgain();
    else if ('1234'.includes(e.key) && !replay && !aloft) setMode(modeButtons[e.key - 1].dataset.mode);
    else if (e.key.toLowerCase() === 'v') setOutside();
    else if (e.key.toLowerCase() === 'p') e.repeat || openPhoto();
    else if (e.key.toLowerCase() === 'n') {
      settings.guide = !settings.guide;
      applySettings();
      save();
    }
    else if (e.key.toLowerCase() === 'l' && isDark()) {
      settings.headlamp = !settings.headlamp;
      applySettings();
      save();
    }
    else if (e.key === ' ' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SUMMARY') {
      e.preventDefault();
      togglePlay();
    } else {
      const step = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.07], ArrowDown: [0, -0.07] }[e.key];
      if (step) turn(...step);
    }
    wake();
  });

  // Controls fade while the ride runs untouched, leaving only the view.
  let resting;
  const wake = () => {
    $('ui').classList.remove('resting');
    clearTimeout(resting);
    resting = setTimeout(() => {
      const busy = !playing || !$('settings').hidden || mapOpen() || !$('next').hidden || !$('lessons').hidden || !$('friend').hidden || !$('finish').hidden || $('ui').querySelector(':focus-visible');
      if (!busy) $('ui').classList.add('resting');
    }, 4000);
  };
  for (const kind of ['pointermove', 'pointerdown', 'focusin']) addEventListener(kind, wake);

  // ---- Every frame ----
  begin = () => {
    usePath(traced ?? run.line);
    showRun();
    lap('path ready');
  };
  await Promise.race([ready, planted]); // the second only settles first if it fails
  await first;
  if (lost) return;
  place(0);
  await applySettings();
  if (lost) return;
  showButton();

  let before = performance.now();
  let drawn = 0;
  const frame = (now) => {
    const ms = Math.max(0, now - before); // the first frame can be stamped earlier than the clock was read
    before = now;
    if (mapOpen()) return sound.follow(0, 0);
    const dt = Math.min(0.1, ms / 1000);
    if (photo) return takePhoto(dt);
    readController(dt);
    if (playing && !scrubbing && !steering && !replay && !aloft) {
      const was = ride.done;
      ride.step(dt, (settings.speed / 3.6) * pose.pace);
      if (ride.done !== was) wake();
    }
    if (playing && !scrubbing && !replay && !aloft?.top && (steering || aloft || !ride.done)) passTime(dt);
    showButton();
    stayAwake();
    place(dt);
    noteDown();
    const still = !playing && (calmMotion || aloft); // a stopped lift stops everyone else too
    // Before drawing, as a new size wipes the picture.
    const ratio = sharpness?.frame(ms) ?? scene.pixelRatio;
    if (sharpness && sharpness.level !== scene.level) scene.setLevel(sharpness.level);
    if (ratio !== scene.pixelRatio) {
      scene.pixelRatio = ratio;
      scene.resize();
    }
    scene.raced.value = race || lesson?.groomed ? 1 : 0;
    scene.headlamp = headlamp();
    scene.render(seen, still ? 0 : dt, own(), haunting(), rivals && !replay ? rivals.bodies(height, playing ? dt : 0) : []);
    if (sharpness?.finest > sharpness?.best && scene.furnished && ++drawn % 10 === 0) {
      // On another monitor the pace may be another too, so it starts over.
      if (screen.width * 1e5 + screen.height !== monitor) choosePixels();
      const [asked, whose, sharp] = [performance.now(), sharpness, scene.pixelRatio];
      scene.finished().then(() => scene.pixelRatio === sharp && whose.took(performance.now() - asked), () => {});
    }
    const moving = replay ? replay.now.speed : aloft ? (aloft.top ? 0 : LIFT_SPEED) : ride.v;
    const edge = replay ? Math.abs(replay.now.edge) * 0.7 + replay.now.skid / 4 : aloft ? 0 : steering ? Math.abs(free.edge) * 0.5 + free.set * 0.3 + free.skid / 4 + controls().brake * 0.5 : Math.abs(path.at(ride.s, feel).roll) / HARD_TURN;
    sound.follow(playing && !scrubbing ? moving : 0, edge, scene.snowing ? 1 : scene.clouds.blow * 3, scene.lifts.loudness(seen), !(replay ? replay.now.air > 0 : steering && free.air > 0), playing && !scrubbing ? (replay ? replay.now.skid : steering ? free.skid : 0) : 0, (replay ? replay.now : steering ? free.under : 0).deep, (replay ? replay.now : steering ? free.under : 0).ice);
    // White all round, in snow or in fog, needs dark words.
    const white = scene.snowing || scene.clouds.foggy(seen.y) > (whitish ? 0.3 : 0.45);
    if (white !== whitish) for (const id of ['ui', 'names']) $(id).classList.toggle('snowing', white);
    whitish = white;
    if (guide && settings.guide) guide.follow(dt, seen, { matrix: scene.matrix, width: innerWidth, height: innerHeight, curve: EARTH_CURVE, murk: (y) => scene.clouds.foggy(y), snowing: scene.snowing }, topAt);
    showPlace();
  };
  let whitish = false;

  // The ride picks up from the still.
  if (!calmMotion) [handBack] = [1, Object.assign(from, still, { takes: 3.4 })];
  place(0);
  scene.render(seen);
  $('ui').hidden = false;
  rolling = true;
  lap('riding');
  dropEarly();
  wake();
  if (checking)
    window.ridgeRun = { takeLesson, get lesson() { return lesson; }, get photo() { return photo; }, openPhoto, closePhoto, trailMap, log, setMinute: (m) => { minute = m; scene.jumpTo(m); passTime(0); }, passTime, get trip() { return trip; }, chooseRun: (name) => chooseRun(name), get rivals() { return rivals; }, get tally() { return tally; }, scene, forest, terrain, look, sound, held, own, get free() { return free; }, get steering() { return steering; }, get race() { return race; }, get course() { return course; }, get aims() { return aims; }, get today() { return today; }, gatesOn, get best() { return best; }, runs, get settings() { return settings; }, scrubTo, place, pose, seen, film, watchRun, takeLift, arrive, putAway, startSteering, haunting, get aloft() { return aloft; }, get replay() { return replay; }, get ghost() { return ghost; }, get playing() { return playing; }, frame, get path() { return path; }, get ride() { return ride; }, pause: () => { playing = false; showButton(); } };
  scene.renderer.setAnimationLoop(frame);
  // Lodges, lifts and people arrive while the ride is under way.
  try {
    await planted.finally(() => ($('growing').hidden = true));
    lap('grown');
    scene.friend = holdsRace(location.hash);
    await scene.furnish(breathe, () => readLink(), () => {
      lap('furnished');
      if (trailMap.planning) trailMap.changed(); // a trip may have been waiting for its lifts
    });
  } catch (error) {
    console.error(error); // the ride goes on without them
  }
  lap('all in');
}

// Browsers only offer WebGPU over https, and the site also answers on plain http.
if (location.protocol === 'http:' && !isSecureContext)
  location.replace(location.href.replace('http:', 'https:'));
else main().catch((error) => {
  console.error(error);
  if (lost) return; // the page says so already
  failed = true;
  $('loading').hidden = $('growing').hidden = $('ui').hidden = $('friend').hidden = $('finish').hidden = true;
  $('opening').hidden = false;
  $('opening').classList.remove('gone');
  $('opening-says').textContent = trouble === 'load'
    ? 'The mountain did not finish loading. Check your connection, then reload the page.'
    : "This browser couldn't draw the mountain. A recent Chrome, Edge or Safari should work.";
  if (checking) $('opening-says').textContent += ` ${error.stack ?? error}`;
});
