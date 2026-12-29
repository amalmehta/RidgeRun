// Starts the app and connects the scene, the ride, the map and the controls.
import './style.css';
import { growForest, loadGrowth } from './forest.js';
import { FEEL, FreeSki, solids } from './free.js';
import { PENALTY, Race, clock, setCourse } from './gates.js';
import { TrailMap } from './map.js';
import { raiseMoguls } from './moguls.js';
import { CRUISE, Ride, RidePath, lakeFinder, resample, wrap } from './path.js';
import { listRuns } from './runs.js';
import { RidgeScene } from './scene.js';
import { Sharpness } from './sharpness.js';
import { loadSky } from './sky.js';
import { Sound } from './sound.js';
import { gunzip, loadTerrain, unpackSuns } from './terrain-data.js';
import { loadTown } from './town.js';

const $ = (id) => document.getElementById(id);
const RAD = Math.PI / 180;
const LOOK = { yaw: 110 * RAD, pitch: 25 * RAD };
const TOUCH = matchMedia('(pointer: coarse)').matches; // a finger, not a mouse
const SMALL = TOUCH && Math.min(screen.width, screen.height) < 900; // phones and tablets have less to draw with
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULTS = { speed: Math.round((CRUISE * 3.6) / 5) * 5, ski: !calmMotion, lean: true, grain: true, sound: false, steering: calmMotion ? 'relaxed' : 'balanced', gates: false, time: 'midday', weather: 'clear', quality: 'auto' };
const STORE = 'ridge-run';
const SHORTEST = 100; // metres
const BRIGHTER = { morning: 1.6 }; // set by eye: most of the run is still in shade at 8:30
const PUSH_OFF = 3; // metres per second to start with, so that the first turn answers at once
const STICK = 80; // pixels a finger slides for the hardest turn
const AT_THE_BOTTOM = 12; // metres from the end of a run at which it counts as finished
const HARD_TURN = 5 * RAD; // lean at which the skis are loudest
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const metres = (v) => `${Math.round(v).toLocaleString('en-US')} m`;
const km = (v) => `${(v / 1000).toFixed(2)} km`;

function readStore(tier, runs) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
    const settings = { ...DEFAULTS };
    if (Number.isFinite(saved.speed)) settings.speed = clamp(saved.speed, 20, 90);
    for (const k of ['ski', 'lean', 'grain', 'sound', 'gates']) if (typeof saved[k] === 'boolean') settings[k] = saved[k];
    if (calmMotion) settings.ski = false; // can still be turned on for this visit
    if (['morning', 'midday', 'sunset'].includes(saved.time)) settings.time = saved.time;
    if (['clear', 'snow'].includes(saved.weather)) settings.weather = saved.weather;
    if (['auto', 'sharp', 'fast'].includes(saved.quality)) settings.quality = saved.quality;
    if (Object.hasOwn(FEEL, saved.steering)) settings.steering = saved.steering;
    const run = runs.find((r) => r.name === saved.run) ?? runs[0];
    // Best times, by run and the number of gates it had, so that a changed course starts afresh.
    const best = {};
    if (saved.best && typeof saved.best === 'object') for (const [k, v] of Object.entries(saved.best).slice(-100)) if (Number.isFinite(v) && v > 5 && v < 36000) best[k] = v;
    const good = Array.isArray(saved.path) && saved.path.length > 1 && saved.path.length < 2000 &&
      saved.path.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && tier.inset(...p) > 10) &&
      resample(saved.path, 1).length >= SHORTEST;
    return { settings, mine: good ? saved.path : null, own: good && saved.own !== false, run, best };
  } catch {
    return { settings: { ...DEFAULTS }, mine: null, own: false, run: runs[0], best: {} };
  }
}

const checking = import.meta.env.DEV || new URLSearchParams(location.search).has('check'); // ?check opens the scene to the console
let loaded = false; // tells the error screen which half of start-up failed

async function main() {
  const base = `${import.meta.env.BASE_URL}data/`;
  const fetchList = (name) => fetch(`${base}${name}.json`).then((r) => {
    if (!r.ok) throw new Error(`Could not load ${name}.json`);
    return r.json();
  });
  const [terrain, trails, lifts, sky, town, growth] = await Promise.all([
    loadTerrain(base, (share) => ($('loading').value = share * 0.9)),
    fetchList('trails'),
    fetchList('lifts'),
    loadSky(`${base}sky.bin`),
    loadTown(`${base}town.bin`),
    loadGrowth(base),
  ]);
  // Before anything is stood on the snow, so that trees and people meet the bumps.
  const bumpyAt = raiseMoguls(terrain.near, trails.runs, town.buildings);
  const forest = growForest(growth, terrain, trails.lifts, town);
  loaded = true;
  const height = (x, z) => terrain.heightAt(x, z);
  const lakeAt = lakeFinder(terrain, forest);
  const runs = listRuns(trails, terrain.near, height);
  // mine: the last path traced, kept while mapped runs are ridden. traced: the same when it is being ridden, or null.
  let { settings, mine, own: onMine, run, best } = readStore(terrain.near, runs);
  let traced = onMine ? mine : null;
  const save = () => {
    $('forget').textContent = 'Delete my path, times and settings';
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...settings, path: mine, own: Boolean(traced), run: run.name, best }));
    } catch {
      // Private windows can refuse storage; the ride still works, it just isn't remembered.
    }
  };

  const sound = new Sound();
  let awake = null; // the hold on the screen, see stayAwake()
  let lost = false;
  const scene = new RidgeScene($('view'), terrain, sky, forest, trails, lifts, town, SMALL);
  $('reload').addEventListener('click', () => location.reload());
  // A phone may take the graphics chip away from a page left in the background.
  scene.onLost = () => {
    lost = true;
    scene.renderer.setAnimationLoop(null);
    sound.turn(false);
    awake?.release?.();
    awake = null;
    $('ui').hidden = $('gauge').hidden = $('settings').hidden = $('map').hidden = $('loading').hidden = true;
    $('opening').hidden = false;
    $('opening').classList.remove('gone');
    $('opening-says').textContent = 'The graphics chip dropped the picture. This can happen after a while in the background.';
    $('reload').hidden = false;
    $('reload').focus();
  };
  await scene.start();

  // ---- The ride ----
  let path;
  let ride;
  let playing = !calmMotion;
  const look = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, held: false, released: -1e9 };
  const pose = {};

  const feel = {};
  let clicked;
  let skied;
  const usePath = (points) => {
    clicked = points;
    // Clear of trees for both ways down, so switching between them changes only the camera.
    const both = [false, true].map((way) => new RidePath(points, height, null, way, bumpyAt).line);
    forest.clear(both.flat());
    forest.mapSight();
    stopSteering();
    planCourse();
    scene.pathChanged(both.flat(), course, traced || run.colour === 'black' ? null : run.line);
    handBack = 0;
    chooseWay();
    ride = new Ride(path.length);
    trailMap.setPath(points, path.traced);
  };
  /** Skied, with turns and changes of speed, or a steady glide. */
  function chooseWay() {
    skied = settings.ski;
    const share = path && ride ? ride.s / path.length : 0;
    path = new RidePath(clicked, height, lakeAt, skied, calmMotion ? null : bumpyAt);
    if (ride) {
      const { v } = ride;
      ride = new Ride(path.length);
      Object.assign(ride, { s: share * path.length, v });
    }
    drawProfile();
  }

  // ---- Timed gates ----
  let race = null; // the go in progress, only while steering with gates up
  let course = [];
  let courseLong = 0; // metres of path it runs down
  let touching; // finds anything solid near a spot, made on first use
  const solid = () => {
    const { posts, boxes } = scene.obstacles;
    return (touching ??= solids(forest, posts, boxes));
  };
  /** Work out gates for the path, or none when they aren't wanted. They run straight down it, whichever way the guided ride goes. */
  function planCourse() {
    race = null;
    course = [];
    if (settings.gates) {
      const line = new RidePath(clicked, height);
      courseLong = line.length;
      course = setCourse(line.line, line.step, height, (x, z) => forest.topAt(x, z) < 0.3 && !solid()(x, z).length);
    }
    $('gates').textContent = !settings.gates ? 'Set timed gates' : course.length ? 'Take the gates down' : 'No room for gates here';
    showRace();
  }
  /** What a best time is kept under. A traced path is known by its length and ends, so another one doesn't share its time. */
  const courseName = () => `${traced ? `own ${Math.round(courseLong)} ${traced[0]} ${traced.at(-1)}` : run.name}, ${course.length - 2} gates`;
  let flash = ''; // the last thing the course said, and for how much longer it stays up
  let flashing = 0;
  function showRace() {
    $('race').hidden = !race;
    if (!race) return;
    const first = race.state === 'ready';
    const record = best[courseName()];
    const time = first ? (ride.s > course[0].s + 12 ? 'Go back to the top to race' : 'Go through the start') : clock(race.state === 'finished' ? race.total : race.time);
    if ($('clock').textContent !== time) $('clock').textContent = time;
    const between = course.length - 2;
    const passed = Math.max(0, Math.min(between, race.next - 1));
    const facts = [first ? `${between} gates` : `Gate ${passed} of ${between}`, race.missed && `${race.missed} missed, +${race.missed * PENALTY} s`, record && `best ${clock(record)}`].filter(Boolean).join(' · ');
    if ($('race-facts').textContent !== facts) $('race-facts').textContent = facts;
  }
  function judge(dt, x, z) {
    if (!race) return;
    const says = race.step(dt, x, z, free.x, free.z);
    if (race.brushed >= 0) {
      scene.brushed = race.brushed;
      sound.knock(0.12, true);
    }
    if (says) sound.chime(says);
    if (says === 'missed') [flash, flashing] = [`Missed a gate: ${PENALTY} seconds added`, 2.5];
    if (says === 'finished') {
      const name = courseName();
      const [before, total] = [best[name], race.total];
      const first = before === undefined;
      if (first || total < before) {
        best = { ...best, [name]: total };
        save();
      }
      const missed = race.missed ? `, with ${race.missed} missed` : '';
      flash = `Finished in ${clock(total)}${missed}. ${first ? 'That is your first time here.' : total < before ? `Your best yet, by ${(before - total).toFixed(1)} s.` : `Your best is ${clock(before)}.`}`;
      flashing = 12;
    }
    showRace();
  }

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
  const KEYS = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowDown: 'brake', s: 'brake', ArrowUp: 'push', w: 'push' };
  const controls = () => {
    const keys = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    return { steer: keys || stick.steer, brake: held.has('brake') ? 1 : stick.brake, push: held.has('push') || stick.push };
  };
  const letGo = () => {
    held.clear();
    Object.assign(stick, { finger: null, steer: 0, brake: 0, push: false });
  };
  const coach = (text) => {
    if ($('coach').textContent !== text) $('coach').textContent = text;
  };
  const HOW = TOUCH ? 'Hold and slide sideways to steer. Pull down to brake, push up to go.' : '← → to steer, ↓ to brake, ↑ to push off or tuck';
  const STUCK = TOUCH ? 'Slide sideways to turn downhill, then push up to go.' : 'Turn downhill with ← →, then ↑ to push off.';
  const FELL = TOUCH ? 'Up you get. Slide sideways to turn, then push up to go.' : 'Up you get. ← → to turn, then ↑ to push off.';
  const EDGE = 'This is as far as the detailed snow goes. Turn back, or return to the guided ride.';
  /** Put the skier on the path, s metres down it. */
  const standOn = (s, speed = 0) => {
    const at = path.at(s, {});
    free.start(at.x, at.z, at.heading, speed);
    if (course.length) race = new Race(course);
    flashing = 0;
    showRace();
  };
  function startSteering() {
    if (!free) {
      const { waiting } = scene.obstacles;
      free = new FreeSki(height, solid(), (x, z) => terrain.near.inset(x, z));
      free.waiting = waiting;
    }
    steering = true;
    handBack = 0;
    free.feel = FEEL[settings.steering];
    if (!calmMotion) look.yaw += pose.lakeYaw * lean; // eases round from the lake to straight ahead
    // A course is raced from its start.
    const top = ride.done || course.length;
    if (top) ride = new Ride(path.length);
    standOn(ride.s, Math.max(PUSH_OFF, top ? 0 : ride.v));
    if (!top) free.eye = Math.max(free.eye, pose.y - 0.5);
    playing = true;
    look.toYaw = look.toPitch = 0;
    letGo();
    $('steer').textContent = 'Back to the guided ride';
    $('gauge').hidden = false;
    [hint, begun, stuck] = [5, false, 0];
    coach(HOW);
    showButton();
    view.focus({ preventScroll: true });
  }
  function stopSteering() {
    if (!steering) return;
    steering = false;
    race = null;
    showRace();
    letGo();
    Object.assign(from, pose);
    $('steer').textContent = 'Ski it yourself';
    $('gauge').hidden = true;
  }
  $('steer').addEventListener('click', () => {
    if (!steering) return startSteering();
    stopSteering();
    ride.v = Math.min(free.speed, settings.speed / 3.6);
    // Close to the run the camera glides back to it; from further off it simply goes there.
    const at = path.at(ride.s, {});
    handBack = !calmMotion && Math.hypot(at.x - from.x, at.z - from.z) < 40 ? 1 : 0;
    playing = true;
    showButton();
    view.focus({ preventScroll: true });
  });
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
  function skiFreely(dt) {
    const wanted = controls();
    if (playing && !scrubbing && dt > 0) {
      const { people } = scene.skiers;
      const [x, z, up] = [free.x, free.z, !free.fallen];
      free.step(dt, wanted, [...people, ...free.waiting.filter((p) => !p.gone)]);
      ride.s = alongPath();
      ride.v = free.speed;
      if (free.hit > 1.5) sound.knock(Math.min(1, free.hit / 9));
      else if (free.thump > 2.2) sound.knock(Math.min(0.8, (free.thump - 1.6) / 9));
      if (up && free.fallen) sound.slide();
      judge(dt, x, z);
      if (flashing > 0) flashing -= dt;
    }
    const fast = `${Math.round(free.speed * 3.6)} km/h`;
    if ($('speed-now').textContent !== fast) $('speed-now').textContent = fast;
    begun ||= held.size > 0 || stick.finger !== null;
    if (begun) hint -= dt;
    stuck = playing && free.speed < 0.4 && !wanted.brake && !free.fallen && path.length - ride.s > AT_THE_BOTTOM ? stuck + dt : 0;
    coach(free.fallen ? FELL : flashing > 0 ? flash : stuck > 1.5 ? STUCK : free.atEdge ? EDGE : hint > 0 ? HOW : '');
  }

  // ---- Time of day ----
  let hour = 'midday';
  const arriving = {}; // one download per time, however often it is asked for
  const fetchTime = async (name) => {
    if (name === 'midday') return scene.midday;
    const [suns, light] = await Promise.all([gunzip(`${base}${name}.sun.bin`), loadSky(`${base}${name}.sky.bin`, sky.balance)]);
    return { sun: terrain.meta.times[name], sky: light, planes: unpackSuns(suns, terrain.tiers), brighter: BRIGHTER[name] };
  };
  async function chooseTime() {
    const wanted = settings.time;
    $('time-says').textContent = wanted === hour ? '' : 'Loading';
    if (wanted === hour) return;
    try {
      const light = await (arriving[wanted] ??= fetchTime(wanted));
      if (wanted !== settings.time || wanted === hour) return; // another was picked meanwhile, or this is already done
      scene.setTime(light);
      hour = wanted;
      $('time-says').textContent = '';
    } catch (error) {
      delete arriving[wanted];
      console.error(error);
      if (wanted !== settings.time) return;
      settings.time = $('time').value = hour;
      $('time-says').textContent = "Couldn't load. Try again.";
    }
  }

  const place = (dt) => {
    if (steering) skiFreely(dt);
    const p = steering ? free.pose(pose) : path.at(ride.s, pose);
    // The view drifts back to the run a few seconds after the mouse is let go.
    if (!look.held && playing && performance.now() - look.released > 3500) look.toYaw = look.toPitch = 0;
    const follow = 1 - Math.exp(-dt * (look.held ? 14 : 2.2));
    look.yaw += (look.toYaw - look.yaw) * follow;
    look.pitch += (look.toPitch - look.pitch) * follow;
    lean += ((settings.lean ? 1 : 0) - lean) * (1 - Math.exp(-dt * 2));
    const toLake = p.lakeYaw * lean;
    p.yaw = p.heading + toLake + look.yaw;
    // Looking partly along the slope keeps both the snow ahead and the far mountains in frame.
    p.pitch = clamp(p.pitch * 0.55 * Math.cos(toLake + look.yaw) - 0.02 + look.pitch, -70 * RAD, 60 * RAD);
    if (calmMotion) p.roll = 0;
    if (handBack > 0) {
      handBack = Math.max(0, handBack - dt / 1.6);
      const t = handBack * handBack * (3 - 2 * handBack);
      p.x += (from.x - p.x) * t;
      p.z += (from.z - p.z) * t;
      p.y = Math.max(p.y + (from.y - p.y) * t, height(p.x, p.z) + 1);
      p.yaw += wrap(from.yaw - p.yaw) * t;
      p.pitch += (from.pitch - p.pitch) * t;
      p.roll += (from.roll - p.roll) * t;
    }
    return p;
  };
  let lean = settings.lean ? 1 : 0;
  /** How the rider's own skis are moving, for the scene; null when the guided ride only glides. */
  const own = () => {
    if (steering) return { x: free.x, z: free.z, heading: free.heading, speed: playing ? free.speed : 0, edge: free.edge, skid: playing ? free.skid : 0, air: free.air, feet: free.y };
    if (!skied || handBack > 0) return null;
    return { x: pose.x, z: pose.z, heading: pose.heading, faces: pose.yaw - look.yaw, speed: playing ? ride.v : 0, edge: clamp(path.at(ride.s, feel).roll / HARD_TURN, -1, 1) };
  };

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
  function showPlace() {
    const share = ride.s / path.length;
    const text = metres(pose.ground);
    profile.querySelector('.done').style.clipPath = `inset(0 ${100 - share * 100}% 0 0)`;
    const { style } = $('marker');
    style.left = `${share * 100}%`;
    style.top = `${profileY(pose.ground)}px`;
    const { style: label } = $('here');
    label.left = style.left;
    label.top = style.top;
    const room = 80 / profile.clientWidth; // clear of the height at the top of the run
    label.opacity = share < Math.max(0.09, room) || share > 0.93 ? 0 : 1;
    if (text !== shown) {
      $('here').textContent = shown = text;
      profile.setAttribute('aria-valuenow', Math.round(ride.s));
      profile.setAttribute('aria-valuetext', `${km(ride.s)} down, at ${text}`);
    }
  }
  const scrubTo = (s) => {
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
    scrubTo(ride.s + move);
  });

  /** Back to the top of the same run, guided or steering, whichever it was. */
  function toTheTop() {
    ride = new Ride(path.length);
    handBack = 0;
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    playing = true;
    if (steering) {
      letGo();
      standOn(0, PUSH_OFF);
    }
    showButton();
    view.focus({ preventScroll: true });
  }
  $('top').addEventListener('click', toTheTop);
  $('gates').addEventListener('click', () => {
    settings.gates = !settings.gates;
    applySettings();
    save();
    if (course.length && steering) toTheTop();
    view.focus({ preventScroll: true });
  });

  const ICONS = { Pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z', Play: 'M8 5l11 7-11 7z', 'Ride again': 'M12 5V1.5L6.5 6 12 10.500V7.200a5 5 0 1 1-5 5H4.800A7.200 7.200 0 1 0 12 5z' };
  function showButton() {
    const atEnd = steering ? path.length - ride.s < AT_THE_BOTTOM || race?.state === 'finished' : ride.done;
    if ($('top').hidden === (steering || atEnd)) $('top').hidden = !$('top').hidden;
    $('top').classList.toggle('main', atEnd);
    const label = ride.done && !steering ? 'Ride again' : playing ? 'Pause' : 'Play';
    if ($('play').title === label) return;
    $('play').title = label;
    $('play').setAttribute('aria-label', label);
    $('play').querySelector('path').setAttribute('d', ICONS[label]);
  }
  const togglePlay = () => {
    if (ride.done && !steering) {
      ride = new Ride(path.length);
      handBack = 0;
      playing = true;
    } else playing = !playing;
    showButton();
  };
  $('play').addEventListener('click', togglePlay);

  // A phone would dim and lock partway down, as nobody touches it during the ride.
  const stayAwake = async () => {
    const wanted = () => TOUCH && !lost && playing && (steering || !ride.done) && !document.hidden;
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
    if (steering && e.pointerType === 'touch') {
      closeSettings();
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
    look.toYaw = clamp(look.toYaw + yaw, -LOOK.yaw, LOOK.yaw);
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
  $('run').append(new Option('A path of your own', 'own'));
  const showRun = () => {
    $('run').value = traced ? 'own' : run.name;
    $('run').querySelector('[value=own]').hidden = $('run').querySelector('[value=own]').disabled = !mine;
    $('where').textContent = traced ? 'Your own path, Heavenly' : run.name === 'Ridge Run' ? 'Heavenly, Lake Tahoe' : `${run.name}, Heavenly`;
  };
  /** Ride a mapped run, from the list or the map, or 'own' for the path last traced. */
  const chooseRun = (name) => {
    const picked = name === 'own' ? null : runs.find((r) => r.name === name);
    if (!picked && !(name === 'own' && mine)) return;
    if (picked) run = picked;
    traced = picked ? null : mine;
    save();
    usePath(traced ?? run.line);
    showRun();
    trailMap.rider = clicked[0];
    trailMap.frame(clicked);
    describe(trailMap.points);
  };
  const describe = (points) => {
    const tracing = trailMap.tracing;
    $('map').classList.toggle('tracing', tracing);
    $('undo').hidden = !tracing;
    $('undo').disabled = !points.length;
    $('trace').hidden = tracing;
    $('run').hidden = tracing;
    $('use-mapped').hidden = !tracing;
    const enough = points.length > 1;
    const draft = enough ? new RidePath(points, height) : null;
    const long = draft && draft.length >= SHORTEST;
    $('ride-path').disabled = !long;
    if (!draft) {
      $('map-says').textContent = points.length ? `Now ${TOUCH ? 'tap' : 'click'} further down the slope.` : `${TOUCH ? 'Tap' : 'Click'} where the ride should start.`;
      return points;
    }
    const drop = draft.ground[0] - draft.ground.at(-1);
    const facts = `${km(draft.length)} long, ${drop >= 0 ? 'drops' : 'climbs'} ${metres(Math.abs(drop))}.`;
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
    $('ui').inert = view.inert = true;
    trailMap.setPath(traced ?? run.line, path.traced);
    showRun();
    trailMap.rider = [pose.x, pose.z];
    describe(trailMap.points);
    $('ride-path').focus({ preventScroll: true });
  };
  const closeMap = () => {
    $('gauge').hidden = !steering;
    $('map').hidden = true;
    $('ui').inert = view.inert = false;
    trailMap.tracing = false;
    view.focus({ preventScroll: true });
  };
  $('open-map').addEventListener('click', openMap);
  $('close-map').addEventListener('click', closeMap);
  $('trace').addEventListener('click', () => trailMap.startTracing());
  $('undo').addEventListener('click', () => trailMap.undo());
  $('use-mapped').addEventListener('click', () => {
    // Give up tracing and go back to what was being ridden.
    trailMap.setPath(traced ?? run.line, path.traced);
    trailMap.frame(trailMap.points);
    describe(trailMap.points);
  });
  $('run').addEventListener('change', () => chooseRun($('run').value));
  const ridePath = () => {
    if ($('ride-path').disabled) return;
    if (trailMap.tracing) {
      traced = mine = trailMap.points.map((p) => p.map((v) => Math.round(v * 10) / 10));
      save();
      usePath(traced);
      showRun();
    } else {
      stopSteering();
      handBack = 0;
      ride = new Ride(path.length);
    }
    playing = true;
    look.yaw = look.pitch = look.toYaw = look.toPitch = 0;
    showButton();
    closeMap();
  };
  $('ride-path').addEventListener('click', ridePath);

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
  // Phones have very fine screens and small graphics chips, so there each step draws fewer of the pixels.
  const QUALITY = SMALL ? { sharp: () => Math.min(2.5, devicePixelRatio), fast: () => 1, auto: () => Math.min(1.7, devicePixelRatio) } : { sharp: () => Math.min(2, devicePixelRatio), fast: () => 0.75, auto: () => Math.min(1.5, devicePixelRatio) };
  let gated = settings.gates; // whether the course on the snow was planned with gates wanted
  const applySettings = () => {
    $('speed').value = settings.speed;
    $('speed-value').textContent = `${settings.speed} km/h`;
    $('lean').checked = settings.lean;
    $('grain').checked = settings.grain;
    $('ski').checked = settings.ski;
    $('sound').checked = settings.sound;
    $('time').value = settings.time;
    $('steering').value = settings.steering;
    if (free) free.feel = FEEL[settings.steering];
    if (settings.gates !== gated) {
      gated = settings.gates;
      planCourse();
      scene.setGates(course);
    }
    $('weather').value = settings.weather;
    $('quality').value = settings.quality;
    scene.grain.value = settings.grain ? 1 : 0;
    if (settings.quality !== chosen) choosePixels();
    if ((settings.weather === 'snow') !== scene.snowing) {
      scene.setWeather(!scene.snowing);
      $('ui').classList.toggle('snowing', scene.snowing);
    }
    if (settings.ski !== skied) chooseWay();
    if (settings.sound !== sound.on && (settings.sound ? navigator.userActivation?.hasBeenActive : true)) sound.turn(settings.sound);
    return chooseTime();
  };
  document.addEventListener('visibilitychange', () => sound.hush(document.hidden));
  // Sound left on from last time has to wait for the first click or key.
  for (const kind of ['pointerup', 'keydown']) addEventListener(kind, () => settings.sound && !lost && !sound.playing && sound.turn(true));
  let chosen;
  let sharpness;
  let display;
  function choosePixels() {
    chosen = settings.quality;
    display = devicePixelRatio;
    scene.pixelRatio = QUALITY[chosen]();
    sharpness = chosen === 'auto' ? new Sharpness(scene.pixelRatio) : null;
    scene.resize();
  }
  $('settings').addEventListener('input', () => {
    settings = { ...settings, steering: $('steering').value, speed: Number($('speed').value), lean: $('lean').checked, grain: $('grain').checked, ski: $('ski').checked, sound: $('sound').checked, time: $('time').value, weather: $('weather').value, quality: $('quality').value };
    applySettings();
    save();
  });
  $('forget').addEventListener('click', () => {
    try {
      localStorage.removeItem(STORE);
    } catch {
      // Storage is blocked, so nothing was saved.
    }
    settings = { ...DEFAULTS };
    best = {};
    mine = null;
    showRun();
    if (traced || run !== runs[0]) {
      [run, traced] = [runs[0], null];
      usePath(run.line);
      showRun();
    }
    applySettings();
    $('forget').textContent = 'Deleted';
  });

  // ---- Keys ----
  addEventListener('keydown', (e) => {
    if (lost) return;
    const command = e.metaKey || e.ctrlKey;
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
    if (e.key === 'Escape' && mapOpen()) return closeMap();
    if (e.target.matches('input, select')) return;
    if (mapOpen()) {
      if (e.key === 'Backspace' || (command && e.key === 'z')) {
        e.preventDefault();
        trailMap.undo();
      } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') ridePath();
      return;
    }
    if (command || e.altKey) return;
    const control = steering && KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (control) {
      e.preventDefault();
      held.add(control);
      if (!playing) togglePlay();
      return; // steering leaves the other controls faded
    }
    if (e.key.toLowerCase() === 'm') openMap();
    else if (e.key.toLowerCase() === 'r') toTheTop();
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
      const busy = !playing || !$('settings').hidden || mapOpen() || $('ui').querySelector(':focus-visible');
      if (!busy) $('ui').classList.add('resting');
    }, 4000);
  };
  for (const kind of ['pointermove', 'pointerdown', 'focusin']) addEventListener(kind, wake);

  // ---- Every frame ----
  usePath(traced ?? run.line);
  showRun();
  place(0);
  addEventListener('resize', () => (devicePixelRatio === display ? scene.resize() : choosePixels()));
  await applySettings();
  if (lost) return;
  showButton();

  let before = performance.now();
  const frame = (now) => {
    const ms = Math.max(0, now - before); // the first frame can be stamped earlier than the clock was read
    before = now;
    if (mapOpen()) return sound.follow(0, 0);
    const dt = Math.min(0.1, ms / 1000);
    if (playing && !scrubbing && !steering) {
      const was = ride.done;
      ride.step(dt, (settings.speed / 3.6) * pose.pace);
      if (ride.done !== was) wake();
    }
    showButton();
    stayAwake();
    const seen = place(dt);
    scene.render(seen, calmMotion && !playing ? 0 : dt, own()); // with reduced motion, a pause stops everyone else too
    const edge = steering ? Math.abs(free.edge) * 0.7 + free.skid / 4 + controls().brake * 0.5 : Math.abs(path.at(ride.s, feel).roll) / HARD_TURN;
    sound.follow(playing && !scrubbing ? ride.v : 0, edge, scene.snowing, scene.lifts.loudness(seen), !(steering && free.air > 0), steering && playing && !scrubbing ? free.skid : 0);
    showPlace();
    const ratio = sharpness?.frame(ms) ?? scene.pixelRatio;
    if (ratio !== scene.pixelRatio) {
      scene.pixelRatio = ratio;
      scene.resize();
    }
  };

  place(0);
  scene.render(pose);
  $('loading').value = 1;
  $('ui').hidden = false;
  $('opening').classList.add('gone');
  setTimeout(() => ($('opening').hidden = $('opening').classList.contains('gone')), 800);
  wake();
  if (checking)
    window.ridgeRun = { scene, forest, terrain, look, sound, held, own, get free() { return free; }, get steering() { return steering; }, get race() { return race; }, get course() { return course; }, runs, get settings() { return settings; }, scrubTo, place, pose, get path() { return path; }, get ride() { return ride; }, pause: () => { playing = false; showButton(); } };
  scene.renderer.setAnimationLoop(frame);
}

// Browsers only offer WebGPU over https, and the site also answers on plain http.
if (location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(location.hostname))
  location.replace(location.href.replace('http:', 'https:'));
else main().catch((error) => {
  console.error(error);
  $('loading').hidden = true;
  $('opening-says').textContent = !loaded
    ? 'The mountain did not finish loading. Check your connection, then reload the page.'
    : "This browser couldn't draw the mountain. A recent Chrome, Edge or Safari should work.";
  if (checking) $('opening-says').textContent += ` ${error.stack ?? error}`;
});
