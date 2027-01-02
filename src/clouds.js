// Weather that moves: clouds that drift over and shade the slopes, a bank of fog lying across the run, and wind that picks up on
// the ridge. All of it is invented. The clouds overhead and their shadows come from one map, so that they belong together.
import * as THREE from 'three/webgpu';
import { Dome, billows } from './dome.js';
import { Fn, If, abs, cameraPosition, clamp, exp, float, max, min, select, smoothstep, texture, uniform, vec4 } from 'three/tsl';

const HIGH = 4300; // metres above the sea; about 1400 over the top of the run
const DEEP = 700; // metres from a cloud's flat foot to its highest top
const DOMES = 0.3; // how much higher the map must be for there still to be cloud at the very top
const WISPS = [1.9, 620]; // how far fog's top rises and falls, as a share of its depth, and over how many metres; finer wisps lie on those
const TILE = 7000; // metres of sky one map covers before it repeats
const SIZE = 384; // dots along it
const HEAPS = [[8, 0.5], [17, 0.3]]; // how many rounded heaps lie along it, and how high they stand; large ones carry smaller ones
const SUNNY = 0.43; // how bright a cloud's sunny side is
const DRIFTS = 14; // metres per second
const DARK = 0.8; // how much of the sun the thickest cloud stops
const FOG = 3.9 / 130; // the share of light lost per metre where it is thickest: one sees about 130 m there
const NEAR = 1100; // metres round the eye in which there is fog, so that the lake can still be seen over it
const SCATTERS = 0.3; // how much of the light that fog takes from the sun doesn't come down some other way
const BLOWS = 13; // metres per second of the snow it carries, in a strong gust

const ease = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How cloudy the sky is at a time in seconds, 0 to 1. */
export const cloudyAt = (t) => 0.5 + 0.2 * Math.sin(t / 47) + 0.12 * Math.sin(t / 19 + 2);
/** How high the map must be then for there to be cloud, 0 to 1. */
export const leastAt = (t) => 0.84 - 0.68 * cloudyAt(t);
/** How hard it blows, 0 to 1, for a spot standing `above` metres over the land 120 m around it. */
export const windAt = (t, above) => (0.12 + 0.88 * ease(1, 13, above)) * (0.55 + 0.3 * Math.sin(t / 5.3) + 0.15 * Math.sin(t / 1.9 + 1));
/** Where a bank of fog lies for a run between two heights: its middle and how deep it is, in metres. */
export const bankFor = (low, high) => ({ middle: low + (high - low) * 0.5, deep: Math.min(24, Math.max(6, (high - low) * 0.1)) });

/** Metres of the thickest fog that `far` metres of a sight line from height a to height b amount to. Its thickness fades up and down as 1 / cosh², which adds up exactly. */
export function fogBetween(a, b, far, { middle, deep }) {
  const [p, q] = [(a - middle) / deep, (b - middle) / deep];
  return far * (Math.abs(q - p) < 0.02 ? 1 - Math.tanh((p + q) / 2) ** 2 : (Math.tanh(q) - Math.tanh(p)) / (q - p));
}

/** Numbers from 0 to 1 that are the same each time. */
function chances(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Soft lumps, the same at opposite edges, 0 to 1. finest: how many of the smallest lie along the map. */
function* lumps(size, finest, random) {
  const sum = new Float32Array(size * size);
  let most = 0;
  for (let cells = 4, strong = 1; cells <= finest; cells *= 2, strong *= 0.5) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    most += strong;
    // The same steps along each row, so they are worked out once.
    const steps = Array.from({ length: size }, (_, i) => [Math.floor((i * cells) / size), ease(0, 1, ((i * cells) / size) % 1)]);
    const line = new Float32Array(cells + 1);
    for (let j = 0; j < size; j++) {
      const [b, y] = steps[j];
      for (let a = 0; a <= cells; a++) line[a] = lattice[b * cells + (a % cells)] * (1 - y) + lattice[((b + 1) % cells) * cells + (a % cells)] * y;
      for (let i = 0; i < size; i++) {
        const [a, x] = steps[i];
        sum[j * size + i] += strong * (line[a] * (1 - x) + line[a + 1] * x);
      }
    }
    yield;
  }
  return sum.map((v) => v / most);
}

/** Rounded heaps side by side with creases between them, the same at opposite edges, 0 to 1. */
function* heaps(size, cells, random) {
  const out = new Float32Array(size * size);
  const wide = size / cells;
  // Heap by heap rather than dot by dot, as each only reaches as far as the next cell.
  for (let b = 0; b < cells; b++) {
    for (let a = 0; a < cells; a++) {
      const [x, y] = [(a + random()) * wide, (b + random()) * wide];
      for (let j = Math.ceil(y - wide); j < y + wide; j++) {
        const down = ((j - y) / wide) ** 2;
        const row = ((j + size) % size) * size;
        for (let i = Math.ceil(x - wide); i < x + wide; i++) {
          const high = 1 - down - ((i - x) / wide) ** 2;
          const k = row + ((i + size) % size);
          if (high > out[k]) out[k] = high;
        }
      }
    }
    if (b % Math.ceil(cells / 8) === 0) yield;
  }
  return out;
}

/** The clouds' map, four numbers a dot, 0 to 255: how high cloud is piled there, soft lumps for the top of the fog, and nothing twice. It takes a while,
 * so it stops for breath: each next() does a little more, and the last returns the map. */
export function* cloudMap(size = SIZE) {
  const random = chances(23);
  const soft = yield* lumps(size, 64, random);
  const broad = yield* lumps(size, 8, random);
  const piled = broad.map((v) => v * 1.15 - 0.36);
  for (const [cells, high] of HEAPS) {
    const heap = yield* heaps(size, cells, random);
    // Small heaps only stand on what is already piled up, so that the sky between clouds is clear.
    for (let k = 0; k < piled.length; k++) piled[k] += high * (heap[k] - 0.6) * ease(0, 0.35, piled[k]) + (cells === HEAPS[0][0] ? high * (heap[k] - 0.5) * 0.8 : 0);
  }
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < piled.length; k++) {
    data[k * 4] = Math.min(255, Math.max(0, piled[k] * 255));
    data[k * 4 + 1] = soft[k] * 255;
  }
  return data;
}

export class Clouds {
  /** wind: [east, south] it blows toward. */
  constructor(wind) {
    Object.assign(this, { wind, on: false, now: 0, blow: 0, bank: bankFor(2700, 3000) });
    this.there = uniform(0); // 1 in this weather, 0 in any other
    this.least = uniform(1); // how high the map must be for there to be cloud
    this.shift = uniform(new THREE.Vector2()); // how far they have come
    this.creep = uniform(new THREE.Vector2()); // and how far the fog has, which is slower
    this.fog = uniform(new THREE.Vector3(2850, 20, 0)); // the height of its middle, how deep, how thick
    // Blank until it is first wanted, as it takes a moment to work out.
    this.map = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
    this.map.magFilter = THREE.LinearFilter;
    this.map.minFilter = THREE.LinearMipmapLinearFilter;
    this.map.generateMipmaps = true;
  }

  /** The nodes the scene's materials share. toSun, daylight, sunlight: as in scene.js. small: on a phone or tablet. */
  build({ toSun, daylight, sunlight, small }) {
    const level = (y) => y.sub(this.fog.x).div(this.fog.y);
    const tanh = (x) => {
      const e = exp(clamp(x, -8, 8).mul(2));
      return e.sub(1).div(e.add(1));
    };
    const piled = (xz, blur) => texture(this.map, xz.sub(this.shift).div(TILE)).level(blur).r;
    const thickAt = (xz, blur) => smoothstep(this.least, this.least.add(0.16), piled(xz, blur));
    /** How much higher or lower the fog lies at a spot than usual, as a share of its depth. It drifts slower than the clouds. */
    const wisps = (xz) => texture(this.map, xz.sub(this.creep).div(WISPS[1] * 4)).level(0).g.sub(0.5).mul(WISPS[0]);
    /** The share of light that fog lets through between the eye and a point. */
    this.through = Fn(([point]) => {
      const lets = float(1).toVar();
      If(this.there.greaterThan(0), () => {
        const ray = point.sub(cameraPosition);
        const far = max(ray.length(), 0.01);
        const near = min(far, NEAR);
        const from = level(cameraPosition.y);
        const share = near.div(far);
        // Its top is taken as it is at the far end, so that what is seen past it has a ragged edge. Close by there is none, or the view would flicker.
        // Not on a phone: everything on the mountain is drawn through this, and there it makes getting ready take much longer.
        const ragged = small ? 0 : wisps(cameraPosition.xz.add(ray.xz.mul(share))).mul(smoothstep(20, 260, near));
        const to = level(cameraPosition.y.add(ray.y.mul(share))).sub(ragged);
        const [a, b] = [tanh(from), tanh(to)];
        const mean = select(abs(to.sub(from)).lessThan(0.02), a.mul(a).oneMinus(), b.sub(a).div(select(abs(to.sub(from)).lessThan(0.02), float(1), to.sub(from))));
        lets.assign(exp(mean.mul(near).mul(this.fog.z).negate()));
      });
      return lets;
    });
    this.white = daylight.mul(0.7 / Math.PI); // the fog's own colour: light from all sides
    /** The share of the sun that gets down to a point, past clouds and fog. For corners; it is smooth enough. */
    this.sunAt = Fn(([point]) => {
      const lets = float(1).toVar();
      If(this.there.greaterThan(0), () => {
        const up = max(toSun.y, 0.12);
        const cloud = thickAt(point.xz.add(toSun.xz.div(up).mul(float(HIGH).sub(point.y))), float(0)).mul(this.there);
        const fog = tanh(level(point.y)).oneMinus().mul(this.fog.y).mul(this.fog.z).mul(SCATTERS).div(up);
        lets.assign(cloud.mul(DARK).oneMinus().mul(exp(fog.negate())));
      });
      return lets;
    });
    this.toSun = toSun;
    this.dome = new Dome(small ? { wide: 1024, looks: 36, parts: 128 } : { wide: 2048, looks: 56, parts: 128 }).build({ map: this.map, high: HIGH, deep: DEEP, domes: DOMES, tile: TILE });
    /** The clouds in a direction: their light, and how much they cover. The light is that of what is covered only. */
    this.overhead = (d) => {
      const seen = this.dome.look(d, cameraPosition, this.shift).toVar();
      // What faces the sun takes its colour, which tells at sunrise and sunset.
      return vec4(daylight.mul(seen.r).add(sunlight.mul(seen.g).mul(SUNNY)).div(Math.PI), seen.a).mul(this.there);
    };
    /** The share of the sky that fog leaves to be seen in a direction. */
    this.above = (d) => this.through(cameraPosition.add(d.mul(NEAR)));
  }

  /** Turn it on or off. */
  set(on) {
    this.on = on;
    this.there.value = on ? 1 : 0;
    this.blow = 0;
    if (!on) this.fog.value.z = 0;
    else while (this.map.image.width === 1) this.draw(); // the billows can follow
    this.fresh = true; // the whole dome has to be painted
    this.step(0, null);
  }

  /** Draw a little more of the map, and then of the billows, so that they are there by the time they are wanted. Whether all of it is finished. */
  draw() {
    if (this.drawn) return true;
    const { done, value } = (this.drawing ??= this.map.image.width === 1 ? cloudMap() : billows(Dome.BILLOW, chances(31))).next();
    if (!done) return false;
    this.drawing = null;
    this.fresh = true;
    if (this.map.image.width === 1) {
      this.map.dispose();
      Object.assign(this.map.image, { data: value, width: SIZE, height: SIZE });
      this.map.needsUpdate = true;
      return false;
    }
    this.dome.fill(value);
    return (this.drawn = true);
  }

  /** Lay the fog across a run that goes between two heights. */
  lay(low, high) {
    this.bank = bankFor(low, high);
  }

  /** eye: where the camera is. heightAt(x, z): the snow. */
  step(dt, eye, heightAt) {
    if (!this.on) return;
    const t = (this.now += dt);
    const { middle, deep } = this.bank;
    for (const [axis, k] of [['x', 0], ['y', 1]]) {
      this.shift.value[axis] = this.wind[k] * DRIFTS * t; // not started over where the map repeats: the dome goes by how far they have come since it was painted
      this.creep.value[axis] = (this.wind[k] * DRIFTS * 0.2 * t) % (WISPS[1] * 4); // the same for the fog's
    }
    this.least.value = leastAt(t);
    this.fog.value.set(middle + deep * 0.4 * Math.sin(t / 31), deep, FOG * (0.85 + 0.15 * Math.sin(t / 23 + 1)));
    if (!eye) return;
    const around = [[1, 0], [-1, 0], [0, 1], [0, -1]].reduce((sum, [x, z]) => sum + heightAt(eye.x + x * 120, eye.z + z * 120) / 4, 0);
    const now = windAt(t, heightAt(eye.x, eye.z) - around);
    this.blow += (now - this.blow) * Math.min(1, dt * 1.5);
  }

  /** Paint some more of the sky, before the picture that shows it. eye: where the camera is. */
  paint(renderer, dt, eye) {
    if (!this.on) return;
    this.draw(); // on a first visit its turn may be a minute away, and without billows the clouds are plain lumps
    this.dome.step(renderer, dt, { eye, shift: this.shift.value, least: this.least.value, toSun: this.toSun.value }, this.fresh);
    this.fresh = false;
  }

  /** How thick the fog is at a height, 0 to 1. */
  foggy(y) {
    return this.on ? 1 - Math.tanh((y - this.fog.value.x) / this.fog.value.y) ** 2 : 0;
  }

  /** Which way the blown snow goes, in metres per second. */
  get carries() {
    return [this.wind[0] * BLOWS * (0.5 + this.blow), 0.15, this.wind[1] * BLOWS * (0.5 + this.blow)];
  }
}
