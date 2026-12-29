// Starts the app and connects the scene, the ride, the map and the controls.
import './style.css';
import { growForest, loadGrowth } from './forest.js';
import { TrailMap } from './map.js';
import { CRUISE, Ride, RidePath, lakeFinder, resample } from './path.js';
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
const DEFAULTS = { speed: Math.round((CRUISE * 3.6) / 5) * 5, ski: !calmMotion, lean: true, grain: true, sound: false, time: 'midday', weather: 'clear', quality: 'auto' };
const STORE = 'ridge-run';
const SHORTEST = 100; // metres
const BRIGHTER = { morning: 1.6 }; // set by eye: most of the run is still in shade at 8:30
const HARD_TURN = 5 * RAD; // lean at which the skis are loudest
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const metres = (v) => `${Math.round(v).toLocaleString('en-US')} m`;
const km = (v) => `${(v / 1000).toFixed(2)} km`;

function readStore(tier) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
    const settings = { ...DEFAULTS };
    if (Number.isFinite(saved.speed)) settings.speed = clamp(saved.speed, 20, 90);
    for (const k of ['ski', 'lean', 'grain', 'sound']) if (typeof saved[k] === 'boolean') settings[k] = saved[k];
    if (calmMotion) settings.ski = false; // can still be turned on for this visit
    if (['morning', 'midday', 'sunset'].includes(saved.time)) settings.time = saved.time;
    if (['clear', 'snow'].includes(saved.weather)) settings.weather = saved.weather;
    if (['auto', 'sharp', 'fast'].includes(saved.quality)) settings.quality = saved.quality;
    const good = Array.isArray(saved.path) && saved.path.length > 1 && saved.path.length < 2000 &&
      saved.path.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && tier.inset(...p) > 10) &&
      resample(saved.path, 1).length >= SHORTEST;
    return { settings, path: good ? saved.path : null };
  } catch {
    return { settings: { ...DEFAULTS }, path: null };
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
  const forest = growForest(growth, terrain, trails.lifts, town);
  loaded = true;
  const height = (x, z) => terrain.heightAt(x, z);
  const lakeAt = lakeFinder(terrain, forest);
  let { settings, path: traced } = readStore(terrain.near);
  const save = () => {
    $('forget').textContent = 'Delete my path and settings';
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...settings, path: traced }));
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
    $('ui').hidden = $('settings').hidden = $('map').hidden = $('loading').hidden = true;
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

  let clicked;
  let skied;
  const usePath = (points) => {
    clicked = points;
    // Clear of trees for both ways down, so switching between them changes only the camera.
    const both = [false, true].map((way) => new RidePath(points, height, null, way).line);
    forest.clear(both.flat());
    forest.mapSight();
    scene.pathChanged(both.flat());
    chooseWay();
    ride = new Ride(path.length);
    trailMap.setPath(points, path.traced);
  };
  /** Skied, with turns and changes of speed, or a steady glide. */
  function chooseWay() {
    skied = settings.ski;
    const share = path && ride ? ride.s / path.length : 0;
    path = new RidePath(clicked, height, lakeAt, skied);
    if (ride) {
      const { v } = ride;
      ride = new Ride(path.length);
      Object.assign(ride, { s: share * path.length, v });
    }
    drawProfile();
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
    const p = path.at(ride.s, pose);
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
    return p;
  };
  let lean = settings.lean ? 1 : 0;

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
  for (const end of ['pointerup', 'pointercancel']) profile.addEventListener(end, () => (scrubbing = false));
  profile.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -25, ArrowDown: -25, ArrowRight: 25, ArrowUp: 25, PageUp: -250, PageDown: 250, Home: -1e9, End: 1e9 }[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    scrubTo(ride.s + move);
  });

  const ICONS = { Pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z', Play: 'M8 5l11 7-11 7z', 'Ride again': 'M12 5V1.5L6.5 6 12 10.500V7.200a5 5 0 1 1-5 5H4.800A7.200 7.200 0 1 0 12 5z' };
  function showButton() {
    const label = ride.done ? 'Ride again' : playing ? 'Pause' : 'Play';
    if ($('play').title === label) return;
    $('play').title = label;
    $('play').setAttribute('aria-label', label);
    $('play').querySelector('path').setAttribute('d', ICONS[label]);
  }
  const togglePlay = () => {
    if (ride.done) {
      ride = new Ride(path.length);
      playing = true;
    } else playing = !playing;
    showButton();
  };
  $('play').addEventListener('click', togglePlay);

  // A phone would dim and lock partway down, as nobody touches it during the ride.
  const stayAwake = async () => {
    const wanted = () => TOUCH && !lost && playing && !ride.done && !document.hidden;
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
    if (e.button || e.ctrlKey || look.held) return; // a right-click opens the menu, which would swallow the release
    finger = e.pointerId;
    view.setPointerCapture(e.pointerId);
    last = [e.clientX, e.clientY];
    look.held = true;
    closeSettings();
  });
  view.addEventListener('pointermove', (e) => {
    if (!look.held || e.pointerId !== finger) return;
    turn((last[0] - e.clientX) * 0.0032, (e.clientY - last[1]) * 0.0026);
    last = [e.clientX, e.clientY];
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    view.addEventListener(end, (e) => {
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
  const describe = (points) => {
    const tracing = trailMap.tracing;
    $('map').classList.toggle('tracing', tracing);
    $('undo').hidden = !tracing;
    $('undo').disabled = !points.length;
    $('trace').hidden = tracing;
    $('use-mapped').hidden = !tracing && !traced;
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
  const trailMap = new TrailMap($('map-canvas'), terrain, trails, describe);
  const mapOpen = () => !$('map').hidden;
  const openMap = () => {
    closeSettings();
    $('map').hidden = false;
    $('ui').inert = view.inert = true;
    trailMap.setPath(traced ?? trails.ridgeRun, path.traced);
    trailMap.rider = [pose.x, pose.z];
    describe(trailMap.points);
    $('ride-path').focus({ preventScroll: true });
  };
  const closeMap = () => {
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
    traced = null;
    save();
    usePath(trails.ridgeRun);
    trailMap.rider = trails.ridgeRun[0];
    trailMap.frame(trails.ridgeRun);
    describe(trailMap.points);
  });
  const ridePath = () => {
    if ($('ride-path').disabled) return;
    if (trailMap.tracing) {
      traced = trailMap.points.map((p) => p.map((v) => Math.round(v * 10) / 10));
      save();
      usePath(traced);
    } else ride = new Ride(path.length);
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
  const applySettings = () => {
    $('speed').value = settings.speed;
    $('speed-value').textContent = `${settings.speed} km/h`;
    $('lean').checked = settings.lean;
    $('grain').checked = settings.grain;
    $('ski').checked = settings.ski;
    $('sound').checked = settings.sound;
    $('time').value = settings.time;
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
    settings = { speed: Number($('speed').value), lean: $('lean').checked, grain: $('grain').checked, ski: $('ski').checked, sound: $('sound').checked, time: $('time').value, weather: $('weather').value, quality: $('quality').value };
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
    if (traced) {
      traced = null;
      usePath(trails.ridgeRun);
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
    if (e.target.matches('input, select')) return;
    if (mapOpen()) {
      if (e.key === 'Escape') closeMap();
      else if (e.key === 'Backspace' || (command && e.key === 'z')) {
        e.preventDefault();
        trailMap.undo();
      } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') ridePath();
      return;
    }
    if (command || e.altKey) return;
    if (e.key.toLowerCase() === 'm') openMap();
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
  usePath(traced ?? trails.ridgeRun);
  place(0);
  addEventListener('resize', () => (devicePixelRatio === display ? scene.resize() : choosePixels()));
  await applySettings();
  if (lost) return;
  showButton();

  const feel = {};
  let before = performance.now();
  const frame = (now) => {
    const ms = Math.max(0, now - before); // the first frame can be stamped earlier than the clock was read
    before = now;
    if (mapOpen()) return sound.follow(0, 0);
    const dt = Math.min(0.1, ms / 1000);
    if (playing && !scrubbing) {
      const was = ride.done;
      ride.step(dt, (settings.speed / 3.6) * pose.pace);
      if (ride.done !== was) wake();
    }
    showButton();
    stayAwake();
    scene.render(place(dt), calmMotion && !playing ? 0 : dt); // with reduced motion, a pause stops everyone else too
    sound.follow(playing && !scrubbing ? ride.v : 0, Math.abs(path.at(ride.s, feel).roll) / HARD_TURN, scene.snowing);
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
    window.ridgeRun = { scene, forest, terrain, look, sound, get settings() { return settings; }, scrubTo, place, pose, get path() { return path; }, get ride() { return ride; }, pause: () => { playing = false; showButton(); } };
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
