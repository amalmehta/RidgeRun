// The 3D scene: snow-covered ground, lake, sky and haze, lit by one sun and the light of the sky.
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, acos, attribute, cameraPosition, clamp, dFdx, dFdy, dot, exp, float, floor, fract, int, ivec2, max, min, mix,
  normalize, output, positionGeometry, positionWorldDirection, pow, sRGBTransferOETF, select, sin, smoothstep, sqrt, texture, textureLoad, uniform,
  uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { BELT, BELT_FADE, COVER_STEP } from './cover.js';
import { buildLodges, findLodges } from './lodge.js';
import { Lifts, findStations, liftShades } from './lifts.js';
import { FEWER, GRID, LEAF, MORPH_START, Quadtree } from './lod.js';
import { GROOMED, PISTE_CELL, SKIED, clearPistes, layPistes, pisteSize } from './piste.js';
import { EXTINCTION, HAZE_HEIGHT, RAYLEIGH_HEIGHT, SKY_HEIGHT, SKY_WIDTH, softLight } from './sky.js';
import { CLEAR, CROWD, Skiers, nearLine, openGround } from './skiers.js';
import { Gates } from './gates.js';
import { HIGHEST, Horizons } from './horizon.js';
import { lakeColour } from './lake.js';
import { Life } from './life.js';
import { inPark, layJumps, layRails } from './jumps.js';
import { Marks } from './marks.js';
import { shadeMoguls } from './moguls.js';
import { Park } from './park.js';
import { Groomer, KEEP_OFF } from './groomer.js';
import { RIVALS } from './rivals.js';
import { Shadows } from './shadows.js';
import { Snow } from './snow.js';
import { onFilm } from './tone.js';
import { Wild } from './wild.js';
import { DIMMER, Night, buildLights, moonlit, townLights } from './night.js';
import { FEATHER } from './terrain-data.js';
import { buildTown, drawRoads } from './town.js';
import { Shade, Trees } from './trees.js';
import { You } from './you.js';
import { BRIGHTER, Snowfall, THICK, overcast } from './weather.js';
import { Clouds } from './clouds.js';
import { Blocked } from './blocked.js';

const SNOW = [0.92, 0.93, 0.95]; // approximate share of red, green and blue light clean snow reflects
const ICE = [0.71, 0.78, 0.84]; // approximate: old, scraped snow ice
const FOREST = [0.088, 0.095, 0.074]; // approximate: dark needles with some snow, averaged; hue set against photographs
const ROAD = [0.13, 0.13, 0.135]; // approximate: ploughed, wet, partly snowed over
const EXPOSURE = 4.9; // set by eye so sunlit midday snow is bright but keeps its shape
const SKIES = 3; // kept on the graphics card at once
const ADAPTS = 0.7; // how far the camera makes up for a dimmer sun: 0 not at all, 1 fully. Set by eye.
export const EARTH_CURVE = 1 / (2 * 6371000 * 1.15); // drop per square metre of distance, with refraction
const MAX_SQUARES = 1500;
const SUN = 0.0047; // radians from the sun's middle to its edge, as in tools/build_terrain.py
const AT_ONCE = 1.2e6; // spots of the hills' shadows readied in one picture
const SPROUTS = 1.1; // seconds the trees take to rise when they first appear
const SETTLES = 150; // seconds of falling snow until everything is covered; far quicker than real snow
const DETAILED = 800; // metres; beyond this the snow surface is left plain
const WIND = [Math.sin(0.785), -Math.cos(0.785)]; // the usual storm wind blows from the south-west
const PASS = 5.5; // metres; the width of one groomer pass
const RIB = 0.045; // metres between the fine ridges a groomer leaves
// Invented skiers: how far apart the tracks in each layer are, on average, and how many of those places are used.
const TRACKS = [{ apart: 3.7, used: 0.55, turn: 21 }, { apart: 5.9, used: 0.6, turn: 34 }, { apart: 8.3, used: 0.6, turn: 49 }];
const FIELD_OF_VIEW = 52; // degrees, top to bottom
const NARROWEST = 38; // degrees, side to side; a phone held upright sees more sky and snow to make room
const TALLEST = 74; // degrees, top to bottom

/** The view's height in degrees, for a screen this many times wider than it is tall. */
export function viewHeight(aspect) {
  const half = (degrees) => Math.tan((degrees * Math.PI) / 360);
  return Math.min(TALLEST, Math.max(FIELD_OF_VIEW, (Math.atan(half(NARROWEST) / aspect) * 360) / Math.PI));
}

function heightTexture({ width, height }) {
  const t = new THREE.DataTexture(null, width, height, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  return t;
}

/** What the usual last pass does to light, for one material. */
const screenColour = (light, exposure) => vec4(sRGBTransferOETF(onFilm(light.rgb, exposure).clamp(0, 1)), light.a);

/** Smooths a texture and gives it smaller copies. One without its data yet stays blank until fill(). */
function filtered(t) {
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = Boolean(t.image.data);
  return t;
}

function fill(t, data) {
  t.image.data = data;
  t.needsUpdate = true;
}

/** Invented: a repeating patch of tiny bumps for the snow surface, stored as slopes. */
function grainTexture() {
  const n = 256;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const height = new Float32Array(n * n);
  for (let cells = 8, strength = 1; cells <= 128; cells *= 2, strength *= 0.55) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (i, j) => lattice[(j % cells) * cells + (i % cells)];
    const ease = (t) => t * t * (3 - 2 * t);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const u = (i * cells) / n;
        const v = (j * cells) / n;
        const a = Math.floor(u);
        const b = Math.floor(v);
        const x = ease(u - a);
        const y = ease(v - b);
        height[j * n + i] +=
          strength * ((at(a, b) * (1 - x) + at(a + 1, b) * x) * (1 - y) + (at(a, b + 1) * (1 - x) + at(a + 1, b + 1) * x) * y);
      }
  }
  const data = new Uint16Array(n * n * 2);
  let square = 0;
  const slopes = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      slopes[k * 2] = height[j * n + ((i + 1) % n)] - height[j * n + ((i + n - 1) % n)];
      slopes[k * 2 + 1] = height[((j + 1) % n) * n + i] - height[((j + n - 1) % n) * n + i];
      square += slopes[k * 2] ** 2 + slopes[k * 2 + 1] ** 2;
    }
  const scale = 1 / Math.sqrt(square / (n * n)); // typical steepness 1, so strengths below are real slopes
  slopes.forEach((s, k) => (data[k] = THREE.DataUtils.toHalfFloat(s * scale)));
  const t = filtered(new THREE.DataTexture(data, n, n, THREE.RGFormat, THREE.HalfFloatType));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A forest without a tree. */
const NONE = (() => {
  const none = () => ({ count: 0, x: [], y: [], z: [], kind: [], tall: [], wide: [], hidden: [] });
  return { ...none(), belt: none(), blocks: [], beltBlocks: [] };
})();

const xyz = ({ x, y, z }) => ({ x, y, z });

/** Make the i-th of some things, if it is still only a way to make it. */
function make(things, i) {
  if (typeof things[i] === 'function') things[i] = things[i]();
}

export class RidgeScene {
  /** small: a phone or tablet, which gets less detail far off. */
  constructor(canvas, small = false) {
    this.canvas = canvas;
    this.small = small;
    this.snowing = false;
    this.weather = 'clear';
    this.camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.25, 90000);
    this.camera.rotation.order = 'YXZ';
    this.grain = uniform(1);
    this.exposure = uniform(1);
    this.tide = uniform(0); // seconds, for the lake
    this.night = new Night();
    this.clouds = new Clouds(WIND);
    this.pixelRatio = 1;
    this.level = 0;
  }

  /** Get the graphics card ready. Nothing needs to have been downloaded yet. */
  async start() {
    const older = new URLSearchParams(location.search).has('webgl'); // ?webgl tries the fallback on purpose
    const adapter = older ? null : await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
    // Depth counted from far to near keeps a 90 km view free of flicker. Without it, depth has to be worked out for every
    // pixel, hidden ones included, which costs far more.
    const reversed = Boolean(adapter) || Boolean(document.createElement('canvas').getContext('webgl2')?.getExtension('EXT_clip_control'));
    this.renderer = new THREE.WebGPURenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      forceWebGL: !adapter,
      reversedDepthBuffer: reversed,
      logarithmicDepthBuffer: !reversed,
      alpha: false, // or the page would show through the edges of the trees
    });
    // Settled before init(), which only asks for smooth edges on the screen itself if it is to be drawn on directly.
    this.direct = !adapter;
    if (this.direct) this.renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace; // see onScreen()
    else {
      this.renderer.library.addToneMapping(onFilm, THREE.CustomToneMapping);
      this.renderer.toneMapping = THREE.CustomToneMapping;
    }
    this.reach = this.small ? 0.6 : this.direct ? 0.8 : 1; // how far off trees are drawn in full
    await this.renderer.init();
    const stop = this.renderer.onDeviceLost.bind(this.renderer);
    this.renderer.onDeviceLost = (info) => {
      stop(info);
      this.gone = true;
      this.onLost?.();
    };
    this.renderer.setClearColor(0xbfd3e6);
  }

  /**
   * Usually Three.js draws to a picture of its own, then turns its light into screen colours in a pass over the whole screen.
   * Without WebGPU that pass takes longer than everything drawn in it, so there each thing works out its own screen colours.
   */
  onScreen(thing) {
    if (this.direct) thing.traverse(({ material }) => material && (material.outputNode ??= screenColour(output, this.exposure)));
    return thing;
  }

  /** Make the bare land, the lake and the sky, with nothing known of them yet but their sizes, and set the graphics card to work. */
  lay(terrain) {
    this.terrain = terrain;
    this.build();
    this.onScreen(this.scene);
    this.resize();
    this.compiled = this.renderer.compileAsync(this.scene, this.camera); // it lists what to do before it first waits
    this.compiled.catch(() => {}); // dealt with where it is waited for
    // The last step of every picture, colours for the screen, is made on first use and holds up whatever is drawn with it.
    // So it is used on nothing now, right behind the land in the card's queue.
    if (!this.direct) this.renderer.render(new THREE.Scene(), new THREE.PerspectiveCamera());
    // The trees take as long again. What the card makes for these, which stand nowhere, serves the real ones.
    const early = (this.early = new Trees(NONE, this.shade, [], this.reach, !this.small));
    early.reversed = this.renderer.reversedDepthBuffer;
    const woods = early.build(this.shared);
    // After the first picture, not beside it: the card's last step for that would have to wait behind these.
    const seen = new Promise((done) => (this.seen = done));
    early.ready = Promise.all([this.compiled, seen]).then(() => Promise.all([this.prepare(woods), early.takePictures(this.renderer)]));
    early.ready.catch(() => {});
  }

  /** Put in what lay() left blank, all but the fine tier. cover: the tree-cover map. */
  async land(sky, cover) {
    const { meta, tiers } = this.terrain;
    this.info.forEach(({ heights, slopes, shown }, k) => {
      if (!k) return;
      fill(heights, tiers[k].heights);
      fill(slopes, tiers[k].slopes);
      this.day.lights[k].image.data = tiers[k].light;
      shown.value = 1;
    });
    fill(this.coverMap, cover);
    this.midday = { sun: meta.sun, sky, planes: tiers.map((t) => t.sunny) };
    this.setTime(this.midday);
    await this.compiled;
    if (this.direct) this.canvas.style.background = '#000'; // the soft edges of trees leave it slightly see-through
  }

  /** Put the fine ground in, once terrain has it. */
  refine() {
    const { near } = this.terrain;
    const { heights, slopes } = this.fine;
    fill(heights, near.heights);
    fill(slopes, near.slopes);
    this.day.lights[0].image.data = near.light;
    this.fine.shown.value = 1;
    this.midday.planes[0] = near.sunny;
    this.tree.ranges.clear();
    if (!this.passing) return this.relight();
    for (let k = 0; k < near.light.length; k += 4) near.light[k] = near.light[k + 2] = 0; // no hill in the way, for the moment it takes to know
    this.day.lights[0].needsUpdate = true;
    this.letPass(this.passing.day, () => this.passing.minute);
  }

  /**
   * Everything that stands on the land. The ride can start once `meanwhile` has run, before the trees are drawn;
   * furnish() brings in the rest. trails: from trails.json. lifts: from lifts.json. breathe: lets the page catch up
   * between parts. meanwhile: called while the graphics card gets the trees ready.
   */
  async grow({ forest, trails, lifts, town }, breathe, meanwhile) {
    const { terrain, small, shared, scene } = this;
    const heightAt = (x, z) => terrain.heightAt(x, z);
    this.town = town;
    const near = findLodges(town.buildings, terrain.near, heightAt);
    this.lifts = new Lifts(lifts, heightAt);
    const { stations, lodges } = findStations(this.lifts.lifts, near);
    Object.assign(this, { stations, lodges });
    this.night.hang(lodges);
    this.night.among(new Blocked(forest, lodges));
    const shades = [...stations, ...liftShades(this.lifts.lifts)];
    const built = [...lodges, ...shades];
    this.trees = new Trees(forest, this.shade, built, this.reach, !small, this.early);
    this.trees.reversed = this.renderer.reversedDepthBuffer;
    this.setLevel(this.level);
    this.pistes = layPistes(trails.runs, terrain.near);
    await breathe();
    this.life = new Life(lodges, this.lifts.lifts, heightAt, forest);
    this.marks = new Marks(CROWD + RIVALS, heightAt);
    const bare = openGround(forest, [...built, ...this.life.solids]);
    const open = (x, z) => bare(x, z) && !this.inPark(x, z, 1.5); // the jumps are yours
    this.skiers = new Skiers(trails.runs, trails.ridgeRun, terrain.near, heightAt, open);
    this.groomer = new Groomer(trails.ridgeRun, heightAt, terrain.near, open);
    this.wild = new Wild(heightAt, WIND);
    this.shadows = new Shadows(CROWD + RIVALS + 1 + this.life.people.length);
    this.gates = new Gates(heightAt);
    const slopeAt = (x, z) => Math.hypot(heightAt(x + 8, z) - heightAt(x - 8, z), heightAt(x, z + 8) - heightAt(x, z - 8)) / 16;
    this.snow = new Snow(this.pistes, { bumpyAt: terrain.near.bumpyAt, slopeAt, flattened: [...lodges, ...stations].map(({ x, z, long = 6 }) => ({ x, z, room: long / 2 + 10 })), packedAt: (x, z) => this.inPark(x, z, 1) });
    Object.assign(this.iceMap.image, { width: this.snow.width, height: this.snow.height });
    fill(this.iceMap, this.snow.map);
    this.park = new Park(layJumps(trails.ridgeRun), heightAt);
    this.rails = layRails(this.park.jumps, heightAt);
    [this.you, this.ghost] = [new You(heightAt), new You(heightAt, true)];
    await breathe();
    const woods = this.trees.build(shared);    await breathe();
    // What everyone sees comes first. On a first visit each kind of thing keeps the graphics card busy for a second or more, so
    // what is seldom needed waits until last, unless it is wanted now. People take long to make, so they are left as functions until the ride can go on.
    this.waiting = [
      [this.marks.build(shared), this.shadows.build(shared), this.park.build(shared)],
      [() => this.you.build(shared), () => this.skiers.build(shared), () => this.lifts.build(shared, stations)],
      [...(lodges.length ? [buildLodges(lodges, shared)] : []), () => this.life.build(shared), buildTown(town, near, heightAt, shared)],
    ];
    this.seldom = [
      { things: [() => this.ghost.build(shared)], wanted: () => this.friend || this.ghost.group?.visible },
      { things: [this.gates.build(shared)], wanted: () => this.gates.group.visible },
      { things: [this.shadows.buildLamps(shared)], wanted: () => this.light.night },
      { things: [this.groomer.build(shared)], wanted: () => this.dusk },
      { things: [this.snowfall.mesh], wanted: () => this.snowing },
      { things: [this.wild.build(shared)], wanted: () => false },
    ];
    this.gates.show([]);
    await breathe();    const ready = this.early.ready.then(() => this.prepare(woods));
    this.early = null;
    ready.catch(() => {}); // dealt with where it is waited for
    this.grown = true;
    await breathe();
    meanwhile();
    this.makeSome();
    await breathe();
    await ready;
    await this.trees.readyShade(this.renderer);
    this.standing = true;
    this.shadeSnow();
    scene.add(woods);
    this.planted.value = 1;
    this.trees.grown.value = 0;
  }

  /**
   * Leave out the trees in the way of the path, and draw the shadows of the rest. Not before the trees can be drawn: making the map's
   * shaders holds up the graphics card, and there are no shadows without trees.
   */
  shadeSnow() {
    if (this.standing && this.ridden) this.trees.update(this.renderer);
  }

  /** Make what is still to be made, one thing at a time, in between everything else. */
  async makeSome() {
    for (const things of [...this.waiting, ...this.seldom.map((s) => s.things)])
      for (let i = 0; i < things.length; i++) {
        if (typeof things[i] !== 'function') continue;
        await new Promise((done) => setTimeout(done, 30));
        make(things, i);
      }
  }

  /** Get the graphics card ready to draw something that isn't in the scene yet, shown or not. */
  prepare(thing) {
    this.onScreen(thing);
    const hidden = [];
    thing.traverse((o) => {
      if (o.visible) return;
      hidden.push(o);
      o.visible = true;
    });
    const ready = this.renderer.compileAsync(thing, this.camera, this.scene); // it lists what to do before it first waits
    for (const o of hidden) o.visible = false;
    return ready;
  }

  /**
   * Bring in the lodges, lifts and people, a few at a time, while the ride goes on, and then what is seldom needed. On a first
   * visit this takes many seconds. raceable: called once a ghost can be drawn. done: called once all but the seldom needed is in.
   */
  async furnish(breathe, raceable, done) {
    while (this.waiting.length || this.seldom.length) {
      const wanted = this.seldom.find((s) => s.wanted()) ?? (this.waiting.length ? null : this.seldom[0]);
      const things = wanted ? wanted.things : this.waiting.shift();
      if (wanted) this.seldom.splice(this.seldom.indexOf(wanted), 1);
      for (let i = 0; i < things.length; i++) make(things, i);
      await Promise.all(things.map((thing) => this.prepare(thing)));
      if (this.gone) return;
      this.scene.add(...things);
      if (things.includes(this.ghost.group)) raceable();
      if (!this.waiting.length && !this.furnished) {
        this.finish();
        done();
      }
      await breathe();
    }
    while (!this.gone && !this.clouds.draw()) await breathe();
  }

  /** The last touches, once everything that is always there is in. */
  finish() {
    // The roads are far below, so they can come last.
    const roads = drawRoads(this.town);
    const { roadMap } = this;
    Object.assign(roadMap.image, { width: roads.width, height: roads.height });
    fill(roadMap, roads.picture);
    this.roadPlace.value.set(...roads.origin, ...roads.size);
    this.furnished = true;
    if (this.light.night) this.lightUp();
  }

  get backend() {
    return this.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  build() {
    const { meta, tiers } = this.terrain;
    this.scene = new THREE.Scene();

    // Everything that changes with the time of day; setTime() fills it in.
    // Skies side by side: two to mix while the sun moves, and the moon's.
    const skyTexture = new THREE.DataTexture(new Uint16Array(SKY_WIDTH * SKY_HEIGHT * 4 * SKIES), SKY_WIDTH * SKIES, SKY_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
    skyTexture.minFilter = skyTexture.magFilter = THREE.LinearFilter;
    const toSun = uniform(new THREE.Vector3());
    const shade = (this.shade = new Shade(tiers[0]));
    const skyways = uniform(new THREE.Vector4(0, 1, 0, 1)); // the bearings of the sun and the moon, each as x and z
    const skyShares = uniform(new THREE.Vector3(1, 0, 0)); // how much of each sky
    const turning = uniform(0); // how far the sun has gone from one bearing with a known horizon to the next
    const sweeping = uniform(0); // 1 while a day passes: then the light maps hold how high the horizon is, not how much of the sun is seen
    const height = uniform(0); // the sun's, in radians
    const sunThen = (light) => vec2(select(sweeping.greaterThan(0), smoothstep(-SUN, SUN, height.sub(mix(light.r, light.b, turning).mul(HIGHEST))), light.r), light.g);
    const sunlight = uniform(new THREE.Vector3());
    const daylight = uniform(new THREE.Vector3()); // all the light on level ground
    const glare = uniform(0); // round a low sun; a midday one is out of view
    const thick = uniform(0); // light lost per metre in falling snow
    const clearness = uniform(1); // 0 while it snows
    const settled = uniform(0); // how much new snow lies on things
    const { clouds } = this;
    clouds.build({ toSun, daylight, sunlight, small: this.small });
    const softColours = uniformArray(Array.from({ length: 9 }, () => new THREE.Vector3()), 'vec3');

    const skyColour = Fn(([direction, elevation]) => {
      const level = normalize(direction.xz.add(vec2(1e-6, 0)));
      const up = sqrt(max(elevation, 0).div(Math.PI / 2));
      const size = vec2(SKY_WIDTH, SKY_HEIGHT);
      const read = (k, way) => {
        const across = acos(clamp(dot(level, way), -1, 1)).div(Math.PI);
        return texture(skyTexture, vec2(across, up).mul(size.sub(1)).add(0.5).div(size).add(vec2(k, 0)).div(vec2(SKIES, 1))).level(0).rgb;
      };
      const sky = read(0, skyways.xy).mul(skyShares.x).toVar();
      If(skyShares.y.greaterThan(0), () => {
        sky.addAssign(read(1, skyways.xy).mul(skyShares.y));
      });
      If(skyShares.z.greaterThan(0), () => {
        sky.addAssign(read(2, skyways.zw).mul(skyShares.z));
      });
      return sky;
    });

    /** Air between the eye and a far point: how much light survives it. */
    const thinAir = Fn(([point]) => {
      const distance = point.sub(cameraPosition).length();
      const middle = max(point.y.add(cameraPosition.y).mul(0.5), 0);
      const amount = vec3(...EXTINCTION.rayleigh)
        .mul(exp(middle.div(-RAYLEIGH_HEIGHT)))
        .add(exp(middle.div(-HAZE_HEIGHT)).mul(EXTINCTION.haze));
      return exp(amount.add(thick).mul(distance).negate());
    });
    const survives = (point) => thinAir(point).mul(clouds.through(point));
    /** What the air adds: the horizon's own light, and in front of it the fog's. */
    const airLight = (point, share, fog) => skyColour(point.sub(cameraPosition), float(0.03)).mul(share.oneMinus()).mul(fog).add(clouds.white.mul(fog.oneMinus()));
    const throughAir = Fn(([colour, point]) => {
      const [share, fog] = [thinAir(point).toVar(), clouds.through(point).toVar()];
      return colour.mul(share).mul(fog).add(airLight(point, share, fog));
    });
    /** The same, worked out at the corners only: for what is drawn in small enough pieces. Returns what to do to a colour. */
    const airTo = (point, name) => {
      const [share, fog] = [thinAir(point), clouds.through(point)];
      const clear = varying(share.mul(fog), `v${name}Clear`);
      const added = varying(airLight(point, share, fog), `v${name}Air`);
      return (colour) => colour.mul(clear).add(added);
    };

    this.scene.backgroundNode = Fn(() => {
      const d = normalize(positionWorldDirection);
      const from = acos(clamp(dot(d, toSun), -1, 1));
      const disc = smoothstep(0.0056, 0.0044, from);
      // The glare of a real lens or eye round the sun, set by eye.
      const halo = exp(from.mul(-55)).mul(0.13).add(exp(from.mul(-12)).mul(0.03)).mul(glare);
      const sky = vec4(skyColour(d, d.y.clamp(-1, 1).asin()).add(sunlight.mul(disc.mul(60).mul(clearness).add(halo))), 1).toVar();
      const over = vec4(0).toVar();
      If(clouds.there.greaterThan(0).and(d.y.greaterThan(0.03)), () => {
        over.assign(clouds.overhead(d));
      });
      // No star shows through cloud.
      If(this.night.on.greaterThan(0).and(over.a.lessThan(0.9)).and(d.y.greaterThan(0)), () => {
        const veiled = smoothstep(0.35, 0.05, from).oneMinus(); // the moon outshines the stars round it
        sky.rgb.addAssign(this.night.stars(d).mul(this.night.dark).div(this.exposure).mul(clearness).mul(veiled));
      });
      If(clouds.there.greaterThan(0), () => {
        sky.rgb.assign(mix(clouds.white, mix(sky.rgb, over.rgb, over.a), clouds.above(d)));
      });
      return this.direct ? screenColour(sky, this.exposure) : sky;
    })();

    // Which tier covers a point, and how strongly: fine data fades into coarse over its last metres.
    const lights = tiers.map((t) => filtered(new THREE.DataTexture(null, t.lightWidth, t.lightHeight, THREE.RGBAFormat, THREE.UnsignedByteType))); // the sun's share, the sky's; for a day that passes the first is the horizon's height instead, and the third that toward another bearing
    this.day = { skyways, skyShares, turning, sweeping, height, skyTexture, toSun, sunlight, daylight, softColours, lights, glare, thick, clearness, settled };
    const info = tiers.map((t, k) => ({
      origin: vec2(t.x, t.z),
      size: vec2(t.width, t.height),
      cell: t.cell,
      heights: heightTexture(t),
      slopes: filtered(new THREE.DataTexture(null, t.width, t.height, THREE.RGFormat, THREE.HalfFloatType)),
      shown: uniform(0),
      light: lights[k],
      lightSize: vec2(t.lightWidth, t.lightHeight),
      lightCell: t.lightCell,
      end: vec2(t.maxX, t.maxZ),
    }));
    const cover = (tier, xz, feather) => {
      const inset = min(xz.sub(tier.origin), tier.end.sub(xz));
      return smoothstep(0, feather, min(inset.x, inset.y)).mul(tier.shown);
    };
    this.info = info;
    this.fine = info[0];
    /** Reads only the tiers that show at this point. `read(tier, out)` fills the variable `out`. */
    const blendTiers = (xz, start, read) => {
      const [near, mid, far] = info;
      const out = start.toVar();
      const layer = start.toVar();
      const wNear = cover(near, xz, FEATHER.near).toVar();
      const wMid = cover(mid, xz, FEATHER.mid).toVar();
      If(wNear.lessThan(1), () => {
        If(wMid.lessThan(1), () => { read(far, out); });
        If(wMid.greaterThan(0), () => {
          read(mid, layer);
          out.assign(mix(out, layer, wMid));
        });
      });
      If(wNear.greaterThan(0), () => {
        read(near, layer);
        out.assign(mix(out, layer, wNear));
      });
      return out;
    };

    const heightIn = (tier, xz) => {
      const p = clamp(xz.sub(tier.origin).div(tier.cell), vec2(0), tier.size.sub(1.001));
      const i = floor(p);
      const f = fract(p);
      const at = (x, y) => textureLoad(tier.heights, ivec2(int(i.x.add(x)), int(i.y.add(y)))).r;
      return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y);
    };
    const groundHeight = Fn(([xz]) => blendTiers(xz, float(0), (tier, out) => out.assign(heightIn(tier, xz))));

    // ---- Ground ----
    const square = attribute('square', 'vec4'); // x, z, size, reach
    const cells = this.small ? FEWER : GRID; // along each square
    const cell = square.z.div(cells);
    const morph = (at, reach) =>
      clamp(at.sub(cameraPosition.xz).length().sub(reach.mul(MORPH_START)).div(reach.mul(1 - MORPH_START)), 0, 1);
    const groundPoint = Fn(() => {
      // The two slides explained in lod.js.
      const k = positionGeometry.xz.toVar();
      const place = (g) => square.xy.add(g.mul(cell));
      const before = place(k).toVar();
      k.subAssign(k.mod(2).mul(morph(before, square.w)));
      If(before.sub(cameraPosition.xz).length().greaterThanEqual(square.w), () => {
        const coarse = floor(k.div(2).add(0.5)).toVar();
        k.assign(coarse.sub(coarse.mod(2).mul(morph(place(k), square.w.mul(2)))).mul(2));
      });
      const xz = place(k).toVar();
      const away = xz.sub(cameraPosition.xz);
      return vec3(xz.x, groundHeight(xz).sub(dot(away, away).mul(EARTH_CURVE)), xz.y);
    });

    const shapes = new THREE.InstancedBufferGeometry();
    const flat = new Float32Array((cells + 1) ** 2 * 3);
    for (let j = 0, k = 0; j <= cells; j++) for (let i = 0; i <= cells; i++, k += 3) flat.set([i, 0, j], k);
    const index = [];
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) {
        const a = j * (cells + 1) + i;
        const c = a + cells + 1;
        // Alternate the diagonal so sliding vertices never fold a triangle over.
        if ((i + j) % 2) index.push(a, c, a + 1, a + 1, c, c + 1);
        else index.push(a, c, c + 1, a, c + 1, a + 1);
      }
    shapes.setAttribute('position', new THREE.BufferAttribute(flat, 3));
    shapes.setIndex(index);
    this.squares = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SQUARES * 4), 4);
    this.squares.setUsage(THREE.DynamicDrawUsage);
    shapes.setAttribute('square', this.squares);

    const snow = new THREE.MeshBasicNodeMaterial();
    snow.positionNode = groundPoint();
    const point = varying(snow.positionNode, 'vGround');
    const snowAir = airTo(snow.positionNode, 'Snow');
    const sunned = varying(clouds.sunAt(snow.positionNode), 'vSunned'); // the share of the sun that weather lets by
    const grainMap = grainTexture();
    const coverMap = (this.coverMap = filtered(new THREE.DataTexture(null, tiers[2].width, tiers[2].height, THREE.RedFormat, THREE.UnsignedByteType)));
    // Blank until grow() and pathChanged() fill them in.
    this.pisteSize = pisteSize(tiers[0]);
    const pisteMap = (this.pisteMap = new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat, THREE.FloatType));
    const iceMap = (this.iceMap = filtered(new THREE.DataTexture(null, 1, 1, THREE.RGFormat, THREE.UnsignedByteType))); // from snow.js
    const roadMap = (this.roadMap = filtered(new THREE.DataTexture(null, 1, 1, THREE.RedFormat, THREE.UnsignedByteType)));
    this.raced = uniform(0); // 1 in a race, which the groomers clear of new snow, so that its ice shows
    const iceSize = vec2(this.pisteSize.w, this.pisteSize.h);
    const roadPlace = (this.roadPlace = uniform(new THREE.Vector4(0, 0, 1, 1))); // its corner, and its size, in metres
    const planted = (this.planted = uniform(0)); // 1 once single trees stand near the run
    /** Soft light from the sky and the snow around, on a surface facing `n`. */
    const around = (n) => {
      const [x, y, z] = [n.x, n.y, n.z];
      const c = (i) => softColours.element(i);
      return c(0).mul(0.282095)
        .add(c(1).mul(y.mul(0.488603))).add(c(2).mul(z.mul(0.488603))).add(c(3).mul(x.mul(0.488603)))
        .add(c(4).mul(x.mul(y).mul(1.092548))).add(c(5).mul(y.mul(z).mul(1.092548)))
        .add(c(6).mul(z.mul(z).mul(3).sub(1).mul(0.315392))).add(c(7).mul(x.mul(z).mul(1.092548)))
        .add(c(8).mul(x.mul(x).sub(y.mul(y)).mul(0.546274)));
    };

    snow.colorNode = Fn(() => {
      const xz = point.xz;
      const uvOf = (tier) => xz.sub(tier.origin).div(tier.cell).add(0.5).div(tier.size);
      const lightUv = (tier) => xz.sub(tier.origin).div(tier.lightCell).add(0.5).div(tier.lightSize);
      // How far one pixel reaches across the ground, worked out before branching as the hardware requires.
      const across = dFdx(xz).toVar();
      const down = dFdy(xz).toVar();
      const both = blendTiers(xz, vec4(0), (tier, out) => {
        const slopeStep = tier.size.mul(tier.cell);
        const lightStep = tier.lightSize.mul(tier.lightCell);
        out.assign(vec4(
          texture(tier.slopes, uvOf(tier)).grad(across.div(slopeStep), down.div(slopeStep)).rg,
          sunThen(texture(tier.light, lightUv(tier)).grad(across.div(lightStep), down.div(lightStep))),
        ));
      });
      const slope = both.xy.toVar();
      const light = both.zw.mul(shade.onSnow(xz)).mul(vec2(sunned, 1)).toVar();
      const ray = point.sub(cameraPosition);
      const distance = ray.length().toVar();

      // Invented surface detail. The texture's smaller copies fade it out with distance, so far snow skips it.
      const turn = (v) => vec2(v.x.mul(0.8).sub(v.y.mul(0.6)), v.x.mul(0.6).add(v.y.mul(0.8)));
      const turned = turn(xz);
      const tone = float(1).toVar();
      const bare = float(0).toVar(); // how much of it is ice
      const fade = smoothstep(DETAILED, DETAILED * 0.7, distance).mul(this.grain).toVar();
      If(fade.greaterThan(0), () => {
        const detail = (at, a, d, size) => texture(grainMap, at.div(size)).grad(a.div(size), d.div(size)).rg;
        const bumps = detail(xz, across, down, 1.9).mul(0.055).add(detail(turned, turn(across), turn(down), 13).mul(0.03));
        const worked = float(0).toVar(); // how groomed the snow is here
        const mapUv = xz.sub(info[0].origin).div(PISTE_CELL).add(0.5).div(iceSize);
        const mapStep = iceSize.mul(PISTE_CELL);
        const under = texture(iceMap, mapUv).grad(across.div(mapStep), down.div(mapStep)).rg.toVar();
        const [windX, windZ] = WIND;
        const wind = vec2(windX, windZ);
        const cross = vec2(-windZ, windX);
        const blow = (v) => vec2(dot(v, cross), dot(v, wind));
        const blown = blow(xz).toVar();
        const ripples = detail(blown, blow(across), blow(down), vec2(5.5, 21)).toVar();
        const drifts = detail(blown, blow(across), blow(down), vec2(31, 90)).toVar();
        If(min(min(xz.sub(info[0].origin).x, xz.sub(info[0].origin).y), min(info[0].end.sub(xz).x, info[0].end.sub(xz).y)).greaterThan(PISTE_CELL), () => {
          const g = xz.sub(info[0].origin).div(PISTE_CELL).toVar();
          const i = floor(g);
          const f = fract(g);
          const at = (x, y) => textureLoad(pisteMap, ivec2(int(i.x.add(x)), int(i.y.add(y))));
          const run = mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y).toVar();
          const clear = run.zw.length().toVar();
          If(clear.greaterThan(0.02), () => {
            const side = run.zw.div(clear).toVar(); // across the run
            const ahead = vec2(side.y, side.x.negate()); // down the run
            const wobble = ripples.x.mul(0.5);
            const off = abs(run.y).add(wobble).toVar();
            worked.assign(smoothstep(0.35, 0.8, clear).mul(smoothstep(GROOMED + 1, GROOMED - 1.5, off)));
            // How much ground one pixel covers across the run: marks finer than that fade out before they flicker.
            const pixel = abs(dot(across, side)).add(abs(dot(down, side))).toVar();
            const fresh = settled.mul(0.85).oneMinus(); // new snow fills the marks in
            const ribs = sin(run.y.mul(2 * Math.PI / RIB)).mul(0.2).mul(fresh).mul(smoothstep(RIB * 0.5, RIB * 0.18, pixel));
            const lane = run.y.div(PASS).add(0.5); // a pass, not a seam, down the middle
            const edge = fract(lane).sub(0.5).mul(PASS).toVar();
            const seam = PASS / 2;
            const fromSeam = select(edge.greaterThan(0), edge.sub(seam), edge.add(seam)).div(0.13).toVar();
            const ridge = fromSeam.mul(exp(fromSeam.mul(fromSeam).negate())).mul(-0.42).mul(fresh).mul(smoothstep(0.4, 0.1, pixel));
            slope.addAssign(side.mul(ribs.add(ridge)).mul(worked));
            // Neighbouring passes went opposite ways, so they catch the light a little differently.
            tone.assign(mix(float(1), select(fract(lane.mul(0.5)).lessThan(0.5), float(0.965), float(1.02)), worked.mul(smoothstep(3, 0.6, pixel)).mul(fade).mul(clearness.mul(0.8).add(0.2))));

            const skied = smoothstep(0.35, 0.8, clear).mul(smoothstep(SKIED, SKIED - 6, off)).mul(smoothstep(0.3, 0.08, pixel)).mul(fresh).toVar();
            If(skied.greaterThan(0.01), () => {
              TRACKS.forEach(({ apart, used, turn }, n) => {
                const spot = run.y.div(apart).add(n * 0.37);
                const own = floor(spot).add(n * 57);
                const luck = (k) => fract(sin(own.mul(k).add(n * 3.1)).mul(4375.85));
                const swing = luck(12.99).mul(0.14).add(0.1).mul(apart);
                const bend = run.x.mul(2 * Math.PI).div(turn).mul(luck(7.71).mul(0.5).add(0.75)).add(luck(3.17).mul(6.28)).toVar();
                const middle = sin(bend).mul(swing);
                const lean = bend.cos().mul(swing).mul(2 * Math.PI / turn).toVar(); // how far across per metre down
                const square = lean.mul(lean).add(1).inverseSqrt();
                const d = fract(spot).sub(0.5).mul(apart).sub(middle).mul(square).toVar();
                // Two skis, a shoulder's width apart; each leaves a shallow groove.
                const ski = abs(d).sub(0.12).div(0.05).toVar();
                const push = ski.mul(exp(ski.mul(ski).negate())).mul(d.sign()).mul(0.36);
                const there = select(luck(39.35).lessThan(used), float(1), float(0));
                slope.addAssign(side.sub(ahead.mul(lean)).mul(square).mul(push).mul(there).mul(skied));
              });
            });
          });
        });
        // Off the groomed strip, wind has pushed the snow into long low waves.
        const wild = worked.oneMinus();
        // Ice: scraped smooth, a little blue, with ragged edges where snow still lies on it.
        bare.assign(smoothstep(0.3, 0.6, under.g.add(ripples.x.mul(0.06)).add(bumps.x.mul(1.2))).mul(max(settled.mul(1.4).min(1).oneMinus(), this.raced)).mul(fade));
        slope.addAssign(cross.mul(ripples.x.mul(0.05).add(drifts.x.mul(0.05))).add(wind.mul(ripples.y.mul(0.015).add(drifts.y.mul(0.02)))).mul(wild).mul(fade));
        slope.addAssign(bumps.mul(worked.mul(0.6).oneMinus()).mul(fade));
        slope.assign(mix(slope, both.xy, bare.mul(0.8)));
      });

      const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();
      const direct = sunlight.mul(max(dot(n, toSun), 0)).mul(light.x);
      // Hollows lose sky but gain light from the snow around them.
      const open = light.y.div(light.y.oneMinus().mul(0.93).oneMinus());
      const lit = mix(vec3(...SNOW), vec3(...ICE), bare).mul(tone).mul(direct.add(max(around(n), 0).mul(open))).div(Math.PI).toVar();

      If(this.night.on.greaterThan(0), () => {
        If(distance.lessThan(400), () => {
          lit.addAssign(mix(vec3(...SNOW), vec3(...ICE), bare).mul(this.night.lampsOn(point, n)).div(Math.PI));
        }).Else(() => {
          lit.addAssign(vec3(...SNOW).mul(this.night.townOn(xz)).mul(smoothstep(400, 1200, distance)).div(Math.PI));
        });
      });

      // Ice mirrors the sky, and the sun in a soft streak.
      If(bare.greaterThan(0.01), () => {
        const eye = ray.div(distance).negate().toVar();
        const mirrored = pow(max(dot(n, eye), 0).oneMinus(), 5).mul(0.6).add(0.03);
        const shine = pow(max(dot(n, normalize(eye.add(toSun))), 0), 180).mul(0.35).mul(light.x);
        const back = skyColour(vec3(ray.x, abs(ray.y), ray.z), float(0.35));
        lit.addAssign(back.mul(mirrored).add(sunlight.mul(shine)).mul(bare));
      });

      // Invented sparkle: a few crystals per square metre happen to mirror the sun at the eye.
      If(distance.lessThan(14), () => {
        const place = xz.div(0.045);
        const crystal = floor(place);
        const dice = (a, b, m) => fract(sin(dot(crystal.mod(977), vec2(a, b))).mul(m));
        const facing = normalize(vec3(dice(12.99, 78.23, 4375.85).sub(0.5), 0.6, dice(39.35, 11.14, 2843.17).sub(0.5)));
        const mirror = normalize(toSun.sub(ray.div(distance)));
        const centre = vec2(dice(26.65, 36.12, 5331.7), dice(63.7, 10.87, 3911.3)).mul(0.7).add(0.15);
        // Never thinner than a pixel, or distant crystals would flicker.
        const radius = max(float(0.05), distance.mul(0.02));
        const speck = smoothstep(radius, radius.mul(0.3), fract(place).sub(centre).length()).mul(float(0.0025).div(radius.mul(radius)));
        const glint = pow(max(dot(facing, mirror), 0), 500).mul(speck).mul(smoothstep(14, 4, distance));
        lit.addAssign(sunlight.mul(min(glint, 1).mul(0.14)).mul(light.x).mul(this.grain));
      });

      // ---- Forest beyond the single trees: seen from afar, crowns cover more of the ground the lower you look.
      const beyond = max(max(info[0].origin.sub(xz), xz.sub(info[0].end)), 0);
      const past = max(beyond.x, beyond.y).toVar();
      If(past.greaterThan(0), () => {
        const read = (map, uv, scale) => texture(map, uv).grad(across.div(scale), down.div(scale));
        const patchy = read(grainMap, xz.div(1500), 1500).r.mul(0.35).add(read(grainMap, turned.div(420), 420).g.mul(0.35)).toVar();
        const far = info[2];
        const percent = read(coverMap, uvOf(far), far.size.mul(far.cell)).r.mul(255 * COVER_STEP).mul(patchy.add(1).max(0.1)).toVar();
        const branches = min(percent.div(5), 1).mul(percent.mul(0.0095).add(0.15)).min(0.95).toVar();
        const road = read(roadMap, xz.sub(roadPlace.xy).div(roadPlace.zw), roadPlace.zw).r.toVar();
        lit.mulAssign(mix(vec3(1), vec3(...ROAD), road.mul(0.85)));
        const single = smoothstep(BELT, BELT - BELT_FADE, past).mul(planted);
        // Among planted trees, the snow between them lies partly in their shade.
        lit.mulAssign(branches.mul(0.75).mul(smoothstep(0, 60, past)).oneMinus());
        const level = max(dot(n, ray.div(distance).negate()), 0.04).toVar();
        const slant = level.mul(level).oneMinus().max(0).sqrt().div(level).min(4);
        const hidden = pow(branches.oneMinus(), slant.mul(1.5).add(1)).oneMinus().mul(single.oneMinus()).mul(road.mul(0.7).oneMinus());
        const crowns = vec3(...FOREST)
          .mul(sunlight.mul(light.x).mul(max(dot(n, toSun), 0).mul(0.5).add(0.2)).add(around(n).max(0).mul(open).mul(0.6)))
          .mul(patchy.mul(1.3).add(1).max(0.5)).div(Math.PI);
        lit.assign(mix(lit, crowns, hidden));
      });

      return snowAir(lit);
    })();

    this.ground = new THREE.Mesh(shapes, snow);
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);

    /** The sun's and the sky's share there. y: how high it is, if that is known already. */
    const lightAt = (xz, y = groundHeight(xz)) => {
      const read = (tier) => sunThen(texture(tier.light, xz.sub(tier.origin).div(tier.lightCell).add(0.5).div(tier.lightSize)).level(0));
      const light = mix(read(info[1]), read(info[0]), cover(info[0], xz, FEATHER.near));
      return light.mul(vec2(clouds.sunAt(vec3(xz.x, y, xz.y)), 1));
    };
    this.shared = { toSun, sunlight, around, throughAir, airTo, lightAt, groundHeight, skyColour, shade, snow: SNOW, ice: ICE, rough: (at) => texture(grainMap, at).rg, curve: EARTH_CURVE, clearness, settled, survives, night: this.night, clouds };
    this.snowfall = new Snowfall(this.small ? 4000 : 9000);
    this.snowfall.build(this.shared);

    const far = tiers[2];
    const bounds = { minX: far.x, maxX: far.maxX, minZ: far.z, maxZ: far.maxZ };
    this.tree = new Quadtree(bounds, (x, z) => this.terrain.heightAt(x, z), this.small ? FEWER : LEAF);

    // ---- Lake: a flat plane. The ground beneath is sunk, so the real shoreline cuts it. ----
    const { level, minX, maxX, minZ, maxZ } = meta.lake;
    const plane = new THREE.PlaneGeometry(maxX - minX + 400, maxZ - minZ + 400, 48, 72).rotateX(-Math.PI / 2);
    plane.translate((minX + maxX) / 2, level, (minZ + maxZ) / 2);
    const water = new THREE.MeshBasicNodeMaterial();
    const away = positionGeometry.xz.sub(cameraPosition.xz);
    water.positionNode = vec3(positionGeometry.x, positionGeometry.y.sub(dot(away, away).mul(EARTH_CURVE)), positionGeometry.z);
    const surface = varying(water.positionNode, 'vWater');
    const waterAir = airTo(water.positionNode, 'Water');
    water.colorNode = waterAir(lakeColour(surface, { ...this.shared, wind: WIND, now: this.tide, level, grain: grainMap, daylight }));
    this.lake = new THREE.Mesh(plane, water);
    this.lake.frustumCulled = false;
    this.scene.add(this.lake);

    this.frustum = new THREE.Frustum();
    this.box = new THREE.Box3();
    this.matrix = new THREE.Matrix4();
  }

  /**
   * Light the scene for a time of day. sun: its height and bearing. sky: from loadSky(). planes: how much of the
   * sun each spot sees, per tier. brighter: extra exposure, for a run mostly in
   * shade. The trees' shadows are redrawn too, except the first time, before there is a path.
   */
  setTime(light) {
    this.light = light;
    this.coming = this.passing = null;
    this.horizons?.stop();
    this.horizons = null;
    this.relight();
  }

  relight() {
    const { light } = this;
    if (light.night && this.furnished) this.lightUp();
    this.day.sweeping.value = 0;
    this.terrain.tiers.forEach((_, k) => this.fillSun(light, k));
    this.shade.setSun(light.sun);
    this.shadeSnow();
    this.shine();
  }

  /** Put a known time's hill shadows in, for tier k. */
  fillSun(light, k) {
    const { near } = this.terrain;
    if (!k && !near.heights) return;
    const plane = k ? light.planes[k] : light.sun ? (light.shaded ??= shadeMoguls(near, light.planes[0], light.sun)) : light.planes[0];
    const map = this.day.lights[k];
    const { data } = map.image;
    for (let i = 0, to = 0; i < plane.length; i++, to += 4) data[to] = plane[i];
    map.needsUpdate = true;
  }

  /**
   * Let the day pass, from a minute of it on. day: from day.js. at: gives that minute. Settles once the hills' shadows are known, a moment later:
   * true, or false if another time was set meanwhile. Then call passTo() as it goes.
   */
  async letPass(day, at) {
    const coming = (this.coming = {});
    const { tiers, near } = this.terrain;
    let [horizons, fine, first, planes] = [];
    do {
      horizons?.stop();
      fine = near.heights; // it can arrive while the rest is being worked out
      horizons = new Horizons(tiers, this.small);
      const { keys, turning } = day.light(at());
      first = keys[Math.round(turning)]; // the nearer one will do to begin with
      try {
        planes = await horizons.toward(first.azimuth);
      } catch (error) {
        horizons.stop();
        if (this.coming === coming) this.coming = null;
        throw error;
      }
      if (this.coming !== coming) {
        horizons.stop();
        return false;
      }
    } while (fine !== near.heights);
    this.coming = null;
    this.horizons?.stop();
    this.horizons = horizons;
    const { night, brighter } = day.moon;
    this.light = { night, brighter, moon: day.moon };
    this.passing = { day, held: [first, null], filling: null };
    planes.forEach((plane, k) => this.fillHorizon(0, plane, k));
    this.day.turning.value = 0;
    this.day.lights.forEach((map) => (map.needsUpdate = Boolean(map.image.data)));
    this.day.sweeping.value = 1;
    if (this.furnished) this.lightUp();
    this.jumpTo(at());
    return true;
  }

  /** Put horizons in one of the two places for them, for tier k, or a part of them. Returns whether that was the last part. */
  fillHorizon(place, plane, k, from = 0, count = Infinity) {
    if (!plane) return true;
    const { data } = this.day.lights[k].image;
    const end = Math.min(plane.length, from + count);
    for (let i = from, to = from * 4 + place * 2; i < end; i++, to += 4) data[to] = plane[i];
    return end === plane.length;
  }

  /**
   * Hills' shadows while the day passes. The horizon is held toward two bearings and mixed. When the sun has passed the second, the first, which no longer
   * shows, makes way for the next: readied a part a picture, then handed to the graphics card one tier a picture, so that nothing stutters.
   */
  sweep(now) {
    const { passing, horizons } = this;
    const { held } = passing;
    const [a, b] = now.keys;
    this.day.height.value = now.height;
    if (passing.filling && !now.keys.includes(passing.filling.key)) { // the time has jumped, so it is no longer of use
      held[passing.filling.place] = null;
      passing.filling = null;
    }
    if (!passing.filling) {
      const wanted = (now.turning > 0.5 ? [b, a] : [a, b]).find((key) => !held.includes(key)); // the nearer one first
      if (wanted) {
        const other = held.indexOf(wanted === a ? b : a);
        const place = other >= 0 ? 1 - other : this.day.turning.value > 0.5 ? 0 : 1;
        const filling = (passing.filling = { place, key: wanted, planes: null, tier: 0, from: 0, sent: 0 });
        horizons.toward(wanted.azimuth).then((planes) => (filling.planes = planes), (error) => {
          console.error(error);
          if (this.horizons !== horizons || passing.failed) return; // one more go, no more
          passing.failed = true;
          horizons.stop();
          this.horizons = new Horizons(this.terrain.tiers, this.small);
          passing.filling = null;
        });
      } else if (now.next) horizons.toward(now.next.azimuth);
    }
    const { filling } = passing;
    if (!filling) {
      this.day.turning.value = a === b ? held.indexOf(a) : held[0] === a ? now.turning : 1 - now.turning;
      return;
    }
    const { place, planes } = filling;
    this.day.turning.value = 1 - place;
    if (!planes) return;
    if (filling.tier < planes.length) {
      if (this.fillHorizon(place, planes[filling.tier], filling.tier, filling.from, AT_ONCE)) Object.assign(filling, { tier: filling.tier + 1, from: 0 });
      else filling.from += AT_ONCE;
    } else {
      const map = this.day.lights[filling.sent++];
      map.needsUpdate = Boolean(map.image.data);
      if (filling.sent < planes.length) return;
      held[place] = filling.key;
      passing.filling = null;
    }
  }

  /** The light of a minute of the day that is passing. dt: seconds since the last. */
  passTo(minute, dt = 0) {
    const { passing } = this;
    const { day } = passing;
    const now = day.light(minute);
    Object.assign(passing, { minute, now });
    this.sweep(now);
    // Shadows of trees are drawn afresh, over and over, as the sun moves on.
    if (this.standing && this.ridden) {
      const casts = now.byMoon ? day.moon.sun : now.sun;
      const still = now.byMoon ? this.shade.showing === casts : now.sun.altitude < 0.03; // the moon stays where it is
      this.shade.follow(still ? null : casts, dt, this.small ? 160 : 80, (...slice) => this.trees.drawShade(this.renderer, ...slice));
    }
    this.shine();
  }

  /** The same for quite another minute than the last: the trees' shadows are put right at once. */
  jumpTo(minute) {
    const { byMoon, sun } = this.passing.day.light(minute);
    this.shade.setSun(byMoon ? this.passing.day.moon.sun : sun);
    this.shadeSnow();
    this.passTo(minute);
  }

  /** The town's lights, made the first time night falls. */
  lightUp() {
    if (this.lights) return;
    const lights = townLights(this.town, new Set(this.lodges.map((l) => l.number)), (x, z) => this.terrain.heightAt(x, z));
    this.night.gather(lights);
    this.lights = this.onScreen(buildLights(lights, this.shared));
    this.scene.add(this.lights);
  }

  /** A night with the moon where the sun stands at midday, so that its shadows are known already. */
  get moonlight() {
    return { sun: this.midday.sun, sky: moonlit(this.midday.sky), planes: this.midday.planes, brighter: DIMMER, night: true };
  }

  /** 'clear'; 'snow': cloud instead of sun, falling snow, and air one can't see far through; or 'moving': as in clouds.js. */
  setWeather(kind) {
    const snowing = kind === 'snow';
    this.weather = kind;
    this.snowing = snowing;
    this.clouds.set(kind === 'moving');
    this.snowfall.blown(kind === 'moving');
    this.snowfall.mesh.visible = snowing;
    this.day.settled.value = snowing ? 0.12 : 0; // it was snowing before you came, a little
    this.shine();
  }

  /** Set the sun, the sky and all the light that comes from them. */
  shine() {
    if (this.passing) return this.shinePassing();
    const { brighter = 1, night = false } = this.light;
    const sky = this.skyOf(this.light);
    this.showSkies([sky]);
    this.day.skyShares.value.set(1, 0, 0);
    const { azimuth, altitude } = this.light.sun;
    this.day.skyways.value.set(Math.sin(azimuth), -Math.cos(azimuth), 0, 1);
    this.pointSun(this.light.sun, sky.sun);
    this.day.glare.value = this.snowing ? 0 : night ? 0.5 : THREE.MathUtils.clamp((0.6 - altitude) / 0.3, 0, 1);
    this.soften(this.softOf(sky, this.light.sun));
    this.expose(brighter, night ? 1 : 0);
  }

  /** The same while the day passes: two skies mixed, the moon's on top, and soft light worked out once a minute of the day and mixed between. */
  shinePassing() {
    const { passing, day: shown } = this;
    const { day, now, minute } = passing;
    const { moon } = day;
    const weather = this.snowing ? 'snow' : 'clear';
    if (passing.weather !== weather) Object.assign(passing, { weather, skies: null, soft: new Map(), moonSky: this.skyOf(moon), overcast: new Map() });
    passing.moonSoft ??= {};
    const moonSoft = (passing.moonSoft[weather] ??= this.softOf(passing.moonSky, moon.sun));
    const skyOf = (sky) => passing.overcast.get(sky) ?? passing.overcast.set(sky, this.skyOf({ sky, sun: sky })).get(sky);
    if (passing.skies?.[0] !== now.skies[0]) {
      passing.skies = now.skies;
      this.showSkies([...now.skies.map(skyOf), passing.moonSky]);
    }
    shown.skyShares.value.set((1 - now.part) * now.left, now.part * now.left, now.moon);
    shown.skyways.value.set(Math.sin(now.sun.azimuth), -Math.cos(now.sun.azimuth), Math.sin(moon.sun.azimuth), -Math.cos(moon.sun.azimuth));
    const mix = (a, b, t) => a + (b - a) * t;
    const softAt = (m) => {
      if (!passing.soft.has(m)) {
        const then = day.light(m);
        const [a, b] = then.skies.map(skyOf);
        const sky = { pixels: a.pixels.map((v, i) => mix(v, b.pixels[i], then.part) * then.left), sun: a.sun.map((v, i) => (then.byMoon ? 0 : mix(v, b.sun[i], then.part))) };
        passing.soft.set(m, this.softOf(sky, then.sun));
        for (const old of passing.soft.keys()) if (passing.soft.size > 3) passing.soft.delete(old);
      }
      return passing.soft.get(m);
    };
    const before = Math.floor(minute);
    const [a, b] = [softAt(before), softAt(before + 1)];
    const join = (one, two, its) => one.map((v, i) => mix(v, two[i], minute - before) + its[i] * now.moon);
    this.soften({ coefficients: a.coefficients.map((c, i) => join(c, b.coefficients[i], moonSoft.coefficients[i])), level: join(a.level, b.level, moonSoft.level) });
    const [low, high] = now.skies.map(skyOf);
    this.pointSun(now.byMoon ? moon.sun : now.sun, now.byMoon ? passing.moonSky.sun.map((v) => v * now.moon) : low.sun.map((v, i) => mix(v, high.sun[i], now.part)));
    shown.glare.value = this.snowing ? 0 : now.byMoon ? 0.5 : THREE.MathUtils.clamp((0.6 - now.sun.altitude) / 0.3, 0, 1);
    this.expose(now.brighter, now.lit, now.dark);
  }

  /** A time's sky in today's weather. */
  skyOf({ sky, sun }) {
    return this.snowing ? overcast(sky, Math.max(sun.altitude, 0)) : sky;
  }

  /** Put skies on the graphics card, side by side. */
  showSkies(skies) {
    const { skyTexture } = this.day;
    const { data } = skyTexture.image;
    const across = SKY_WIDTH * 4;
    skies.forEach(({ pixels }, k) => {
      for (let j = 0, i = 0; j < SKY_HEIGHT; j++) for (let to = (j * SKIES + k) * across, end = to + across; to < end; to++, i++) data[to] = THREE.DataUtils.toHalfFloat(pixels[i]);
    });
    skyTexture.needsUpdate = true;
  }

  /** Light from all over the sky, and all there is on level ground. */
  softOf(sky, { altitude, azimuth }) {
    const soft = softLight(sky, Math.max(altitude, 0), azimuth, SNOW);
    return { coefficients: soft.coefficients, level: soft.flat.map((f, k) => f + sky.sun[k] * Math.max(Math.sin(altitude), 0)) };
  }

  soften({ coefficients, level }) {
    coefficients.forEach((c, i) => this.day.softColours.array[i].set(...c));
    this.day.daylight.value.set(...level);
  }

  pointSun({ altitude, azimuth }, colour) {
    this.day.toSun.value.set(Math.sin(azimuth) * Math.cos(altitude), Math.sin(altitude), -Math.cos(azimuth) * Math.cos(altitude));
    this.day.sunlight.value.set(...colour);
  }

  /** Set the camera for the light there is. lit, dark: as in Night.set(). */
  expose(brighter, lit, dark) {
    const { daylight, thick, clearness } = this.day;
    thick.value = this.snowing ? THICK : 0;
    clearness.value = this.snowing ? 0 : 1;
    this.brightest ??= daylight.value.y; // a clear midday comes first
    const snowy = BRIGHTER * (1 + (brighter - 1) * lit);
    this.exposure.value = this.renderer.toneMappingExposure = EXPOSURE * (this.brightest / daylight.value.y) ** ADAPTS * (this.snowing ? snowy : brighter);
    this.night.set(lit, this.exposure.value, EXPOSURE, dark);
    if (this.lights) this.lights.visible = lit > 0;
  }

  /**
   * Call after forest.clear() and forest.mapSight(), with every point the ride may pass: the shadows, trees and groomed
   * snow depend on which trees are left out, and everyone else keeps out of the way. gates: a slalom course, or none.
   * run: the line others ski alongside; Ridge Run when left out.
   */
  pathChanged(path, gates = [], run = null) {
    this.ridden = { path, run };
    this.night.among(this.night.blocked);
    const heights = path.map(([x, z]) => this.terrain.heightAt(x, z));
    this.clouds.lay(heights.reduce((a, b) => Math.min(a, b)), heights.reduce((a, b) => Math.max(a, b)));
    this.shadeSnow();
    Object.assign(this.pisteMap.image, { width: this.pistes.width, height: this.pistes.height });
    fill(this.pisteMap, clearPistes(this.pistes, this.trees.forest, this.town.buildings));
    this.setGates(gates, true);
    this.marks.lift(this.marks.crowd);
  }

  /** Put a slalom course up, or take it down with an empty list. Everyone else keeps off it. afresh: send all the skiers out anew. */
  setGates(gates, afresh = false) {
    this.gates.show(gates);
    const lanes = gates.flatMap((g, i) => {
      const next = gates[i + 1] ?? g;
      const poles = [-1, 0, 1].map((k) => [g.x - g.dz * g.half * k, g.z + g.dx * g.half * k]);
      return [...poles, ...Array.from({ length: 24 }, (_, k) => [g.x + ((next.x - g.x) * k) / 24, g.z + ((next.z - g.z) * k) / 24])];
    });
    const { path, run } = this.ridden;
    const all = [...path, ...lanes];
    all.push(...this.groomer.setOut(run ?? this.groomer.usual, nearLine(all, KEEP_OFF)));
    this.skiers.setOut(all, { line: run, eye: afresh ? null : this.camera.position });
    const taken = nearLine(all, CLEAR);
    this.life.show((x, z) => !taken(x, z));
    for (let who = 0; who < CROWD; who++) this.marks.lift(who); // the skiers may have new numbers
  }

  /** The groomers have been: no wear, and no tracks but those everyone lays from now on. */
  groom() {
    this.snow?.groom();
    this.marks?.groom();
  }

  /** Whether a spot is on the jumps or where people land from them. */
  inPark(x, z, room) {
    return inPark(this.terrain.near.jumps ?? [], x, z, room);
  }

  /** Everything but trees that a skier can run into: round things, and boxes. */
  get obstacles() {
    const legs = this.stations.flatMap(({ x, z, angle, long }) => [-0.27, 0.27].map((k) => ({ x: x + Math.cos(angle) * long * k, z: z + Math.sin(angle) * long * k, room: 0.7 })));
    const towers = this.lifts.lifts.flatMap(({ posts }) => posts.slice(1, -1).map(({ x, z }) => ({ x, z, room: 0.6 })));
    const { decks, stairs, racks, people } = this.life;
    const rails = this.rails.map((r) => ({ x: r.x + (r.dx * r.long) / 2, z: r.z + (r.dz * r.long) / 2, angle: Math.atan2(r.dz, r.dx), long: r.long, wide: r.wide, top: r.from + (r.climb * r.long) / 2, climb: r.climb }));
    return { posts: [...legs, ...towers], boxes: [...this.lodges, ...decks, ...stairs, ...racks, ...rails], waiting: people.filter((p) => p.skis || p.walks) };
  }

  /** A large picture of what render() would show: a promise of a JPEG, or of null. wide: pixels along the longer side. */
  async picture(pose, wide, ...others) {
    const { canvas, pixelRatio } = this;
    this.pixelRatio = Math.max(pixelRatio, Math.min(4, wide / Math.max(canvas.clientWidth, canvas.clientHeight)));
    this.resize();
    this.render(pose, 0, ...others);
    const made = new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92)); // in the same go, before the browser takes the picture away
    return made.finally(() => {
      this.pixelRatio = pixelRatio;
      this.resize();
    });
  }

  /** Leave out far-off detail, for a device that is still too slow with few pixels. level: 0 for none, up to 2. */
  setLevel(level) {
    this.level = level;
    this.trees?.setReach(this.reach * [1, 0.75, 0.55][level]);
    this.snowfall?.thin([1, 0.6, 0.35][level]);
  }

  resize() {
    const width = this.canvas.clientWidth || innerWidth;
    const height = this.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = viewHeight(this.camera.aspect);
    this.camera.updateProjectionMatrix();
  }

  /** Draw close squares first, so the card can skip shading the snow they hide. */
  nearestFirst(count, { x, z }) {
    const list = this.squares.array;
    const rows = [];
    for (let i = 0; i < count; i++) {
      const row = list.slice(i * 4, i * 4 + 4);
      row.away = Math.hypot(row[0] + row[2] / 2 - x, row[1] + row[2] / 2 - z);
      rows.push(row);
    }
    rows.sort((a, b) => a.away - b.away).forEach((row, i) => list.set(row, i * 4));
  }

  /** pose: x, y, z, yaw (clockwise from north), pitch, roll in radians. dt: seconds since the last picture.
   * zoom, in pose, optional: how many times nearer things look.
   * rider, optional: how one's own skis are moving, for marks.js and you.js. ghost, optional: the same for the ghost.
   * racers: from Rivals.bodies(). */
  render(pose, dt = 0, rider = null, ghost = null, racers = []) {
    const { camera, frustum, box } = this;
    this.clock = (this.clock ?? 0) + dt;
    this.tide.value = this.clock;
    if (this.grown) {
      const tall = this.canvas.height * (pose.zoom ?? 1); // zooming in is as good as a bigger picture
      this.lifts.move(this.clock, pose, tall);
      const { shadows } = this;
      this.groomer.working = Boolean(this.dusk && this.groomer.group.parent);
      this.groomer.step(dt, rider);
      this.night.step(pose, this.groomer.out ? { ...xyz(this.groomer.at.value), heading: this.groomer.heading } : null, this.headlamp, racers);
      shadows.clear();
      this.skiers.step(dt, pose, rider, tall, shadows, racers);
      this.marks.step(dt, pose, [...this.skiers.people, ...racers.map((r) => ({ ...r, who: CROWD + r.who }))], rider);
      this.you.show(rider, dt, { seen: Boolean(rider?.outside), shadows });
      this.ghost.show(ghost, dt);
      this.life.step(dt, pose, tall, shadows);
      shadows.byLamps(this.night.lit ?? []);
      shadows.show();
      this.wild.step(dt, pose, this.snowing, this.clouds.on ? 1 + this.clouds.blow : 1);
      this.gates.step(dt, this.brushed);
      this.brushed = -1;
      const { grown } = this.trees;
      if (grown.value < 1) grown.value = Math.min(1, grown.value + (dt || 1) / SPROUTS);
      this.shade.drawn.value = this.planted.value * grown.value; // shadows come with what casts them
    }
    if (this.snowing) this.day.settled.value = Math.min(1, this.day.settled.value + dt / SETTLES);
    if (this.snow) this.snow.covered = this.day.settled.value;
    this.clouds.step(dt, pose, (x, z) => this.terrain.heightAt(x, z));
    if (this.clouds.on) this.snowfall.carry(this.clouds);
    this.snowfall.step(dt, pose);
    camera.position.set(pose.x, pose.y, pose.z);
    camera.rotation.set(pose.pitch, -pose.yaw, -pose.roll);
    const zoom = pose.zoom ?? 1;
    if (zoom !== camera.zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth);
    const count = this.tree.select(pose.x, pose.z, this.squares.array, (x, z, size, lo, hi) => {
      const far = Math.hypot(x + size / 2 - pose.x, z + size / 2 - pose.z) + size;
      box.min.set(x, lo - far * far * EARTH_CURVE, z);
      box.max.set(x + size, hi, z + size);
      return frustum.intersectsBox(box);
    });
    this.count = count;
    this.nearestFirst(count, pose);
    if (this.grown) this.trees.follow(camera);
    this.ground.geometry.instanceCount = count;
    this.squares.needsUpdate = true;
    this.renderer.render(this.scene, camera);
    if (!this.seen) return;
    const { device } = this.renderer.backend;
    if (device) device.queue.onSubmittedWorkDone().then(this.seen, this.seen);
    else this.seen();
    this.seen = null;
  }
}
