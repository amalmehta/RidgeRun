// Weather that moves: clouds that drift over and shade the slopes, a bank of fog lying across the run, and wind that picks up on
// the ridge. All of it is invented. The clouds overhead and their shadows come from one map, so that they belong together.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, cameraPosition, clamp, exp, float, log2, max, min, mix, select, smoothstep, texture, uniform, vec4 } from 'three/tsl';

const HIGH = 4300; // metres above the sea; about 1400 over the top of the run
const DEEP = 700; // metres from a cloud's flat foot to its highest top
const LOOKS = 8; // taken through that depth, to find where a sight line enters a cloud
const FEWER = 3; // on a phone, where sky fills most of an upright screen and each look costs more
const DOMES = 0.3; // how much higher the map must be for there still to be cloud at the very top
const SUNWARD = 110; // metres toward the sun at which a heap is felt for, to tell its bright side from its shaded one
const WISPS = [1.9, 620]; // how far fog's top rises and falls, as a share of its depth, and over how many metres; finer wisps lie on those
const TILE = 7000; // metres of sky one map covers before it repeats
const SIZE = 384; // dots along it
const HEAPS = [[8, 0.5], [17, 0.3]]; // how many rounded heaps lie along it, and how high they stand; large ones carry smaller ones
const KNOBS = [[39, 0.65], [83, 0.35]]; // the same for the smallest, which are too small to follow through a cloud's depth and are only laid on its face
const KNOBBLY = 0.2; // how far those stand out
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

/** The clouds' map, four numbers a dot, 0 to 255: how high cloud is piled there, soft lumps for the top of the fog, the smallest heaps, and nothing. It takes a while,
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
  const knobs = [];
  for (const [cells] of KNOBS) knobs.push(yield* heaps(size, cells, random));
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < piled.length; k++) {
    data[k * 4] = Math.min(255, Math.max(0, piled[k] * 255));
    data[k * 4 + 1] = soft[k] * 255;
    data[k * 4 + 2] = (knobs[0][k] * KNOBS[0][1] + knobs[1][k] * KNOBS[1][1]) * 255;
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
    const looks = small ? FEWER : LOOKS;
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
    /** The clouds in a direction, and how much they cover. Looks are taken along the sight line, each a little higher and further off. */
    this.overhead = Fn(([d]) => {
      const up = max(d.y, 0.02).toVar();
      const far = float(HIGH).sub(cameraPosition.y).div(up).toVar();
      const from = cameraPosition.xz.add(d.xz.mul(far)).toVar();
      const blur = max(log2(far.mul(9e-5).div(up)), 0).toVar();
      const along = d.xz.div(up).mul(min(float(DEEP), up.mul(small ? 1100 : 2100))).toVar(); // low down the looks would be too far apart
      const over = (high) => piled(from.add(along.mul(high)), blur).sub(this.least).sub(high.max(0).pow(1.6).mul(DOMES));
      // How far the cloud's top is over the sight line at each look. Where that passes nothing, the line goes in.
      const [most, last, before] = [-1, -1, -1].map((v) => float(v).toVar());
      const [enters, steep, inside, closest] = [1, 1, 0, 0].map((v) => float(v).toVar());
      const highest = (value, high) => {
        closest.assign(select(value.greaterThan(most), high, closest));
        most.assign(max(most, value));
      };
      for (let k = 0; k < looks; k++) {
        const high = float(k / looks);
        const now = over(high).toVar();
        // Three looks in a row say how high it gets between them, or its outline would go in steps.
        if (k > 1) {
          const peak = before.sub(now).div(before.sub(last.mul(2)).add(now).min(-1e-3).mul(2)).toVar();
          const between = abs(peak).lessThan(0.5);
          highest(select(between, last.sub(before.sub(now).mul(peak).mul(0.25)), now), select(between, peak.add(k - 1).div(looks), high));
        } else highest(now, high);
        const first = now.greaterThan(0).and(inside.lessThan(0.5));
        if (k) {
          steep.assign(select(first, now.sub(last).mul(looks), steep));
          enters.assign(select(first, high.sub(now.div(steep.max(1e-3))), enters));
        } else enters.assign(select(first, 0, enters));
        inside.assign(select(first, 1, inside));
        before.assign(last);
        last.assign(now);
      }
      // A straight line between two looks is a little out, which would show as ripples, so look once more where it goes in.
      If(inside.greaterThan(0.5).and(enters.greaterThan(0)), () => {
        enters.subAssign(clamp(over(enters).div(steep.max(0.05)), -0.5 / looks, 0.5 / looks));
      });
      const high = clamp(select(inside.greaterThan(0.5), enters, closest), 0, 1).toVar();
      // The heap just sunward of there: higher, and this side is in its shade; lower, and this side faces the sun.
      const facing = piled(from.add(along.mul(high)).add(toSun.xz.mul(SUNWARD)), blur.add(0.5)).sub(this.least).sub(high.pow(1.6).mul(DOMES)).toVar();
      const bright = smoothstep(0.16, -0.05, facing).toVar();
      // Leaning with height, or on an upright side they would be drawn out into stripes.
      const knobAt = (height) => texture(this.map, from.add(along.mul(height)).add(height.mul(DEEP)).sub(this.shift).div(TILE)).level(blur).b.sub(0.66);
      const knob = knobAt(high).toVar();
      // The outline is roughened by those where the line runs deepest. Where it goes in jumps at the outline itself, which would leave a crack of sky along it.
      most.addAssign(knobAt(clamp(closest, 0, 1)).mul(KNOBBLY));
      const cover = smoothstep(-0.03, 0.09, most).toVar();
      const thin = smoothstep(0.2, 0, most).toVar();
      const near = max(d.dot(toSun), 0).toVar();
      const rim = near.pow(5).mul(0.35).add(near.pow(40).mul(1.1)).mul(thin); // light that comes through a thin edge
      const own = mix(float(0.47).add(thin.mul(0.2)), float(0.72), high).add(knob.mul(mix(float(0.12), float(0.4), high)));
      // What faces the sun takes its colour, which tells at sunrise and sunset.
      const lit = bright.mul(mix(float(0.2), float(0.42), high)).add(rim);
      return vec4(daylight.mul(own).add(sunlight.mul(lit)).div(Math.PI), cover.mul(smoothstep(0.03, 0.14, d.y)).mul(this.there));
    });
    /** The share of the sky that fog leaves to be seen in a direction. */
    this.above = (d) => this.through(cameraPosition.add(d.mul(NEAR)));
  }

  /** Turn it on or off. */
  set(on) {
    this.on = on;
    this.there.value = on ? 1 : 0;
    this.blow = 0;
    if (!on) this.fog.value.z = 0;
    else while (!this.draw());
    this.step(0, null);
  }

  /** Draw a little more of the map, so that it is there by the time it is wanted. Whether it is finished. */
  draw() {
    if (this.map.image.width > 1) return true;
    const { done, value } = (this.drawing ??= cloudMap()).next();
    if (!done) return false;
    this.drawing = null;
    this.map.dispose();
    Object.assign(this.map.image, { data: value, width: SIZE, height: SIZE });
    this.map.needsUpdate = true;
    return true;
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
      this.shift.value[axis] = (this.wind[k] * DRIFTS * t) % TILE; // where the map repeats
      this.creep.value[axis] = (this.wind[k] * DRIFTS * 0.2 * t) % (WISPS[1] * 4); // the same for the fog's
    }
    this.least.value = leastAt(t);
    this.fog.value.set(middle + deep * 0.4 * Math.sin(t / 31), deep, FOG * (0.85 + 0.15 * Math.sin(t / 23 + 1)));
    if (!eye) return;
    const around = [[1, 0], [-1, 0], [0, 1], [0, -1]].reduce((sum, [x, z]) => sum + heightAt(eye.x + x * 120, eye.z + z * 120) / 4, 0);
    const now = windAt(t, heightAt(eye.x, eye.z) - around);
    this.blow += (now - this.blow) * Math.min(1, dt * 1.5);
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
