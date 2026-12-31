// Weather that moves: clouds that drift over and shade the slopes, a bank of fog lying across the run, and wind that picks up on
// the ridge. All of it is invented. The clouds overhead and their shadows come from one map, so that they belong together.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, cameraPosition, clamp, exp, float, log2, max, min, mix, select, smoothstep, texture, uniform, vec4 } from 'three/tsl';

const HIGH = 4300; // metres above the sea; about 1400 over the top of the run
const TILE = 7000; // metres of sky one map covers before it repeats
const SIZE = 256; // dots along it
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
/** How hard it blows, 0 to 1, for a spot standing `above` metres over the land 120 m around it. */
export const windAt = (t, above) => (0.12 + 0.88 * ease(1, 13, above)) * (0.55 + 0.3 * Math.sin(t / 5.3) + 0.15 * Math.sin(t / 1.9 + 1));
/** Where a bank of fog lies for a run between two heights: its middle and how deep it is, in metres. */
export const bankFor = (low, high) => ({ middle: low + (high - low) * 0.5, deep: Math.min(24, Math.max(6, (high - low) * 0.1)) });

/** Metres of the thickest fog that `far` metres of a sight line from height a to height b amount to. Its thickness fades up and down as 1 / cosh², which adds up exactly. */
export function fogBetween(a, b, far, { middle, deep }) {
  const [p, q] = [(a - middle) / deep, (b - middle) / deep];
  return far * (Math.abs(q - p) < 0.02 ? 1 - Math.tanh((p + q) / 2) ** 2 : (Math.tanh(q) - Math.tanh(p)) / (q - p));
}

/** Soft lumps, the same at opposite edges, 0 to 255. */
function lumps() {
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sum = new Float32Array(SIZE * SIZE);
  let most = 0;
  for (let cells = 4, strong = 1; cells <= 64; cells *= 2, strong *= 0.5) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (i, j) => lattice[(j % cells) * cells + (i % cells)];
    most += strong;
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const [u, v] = [(i * cells) / SIZE, (j * cells) / SIZE];
        const [a, b] = [Math.floor(u), Math.floor(v)];
        const [x, y] = [ease(0, 1, u - a), ease(0, 1, v - b)];
        sum[j * SIZE + i] += strong * ((at(a, b) * (1 - x) + at(a + 1, b) * x) * (1 - y) + (at(a, b + 1) * (1 - x) + at(a + 1, b + 1) * x) * y);
      }
  }
  return Uint8Array.from(sum, (v) => (v / most) * 255);
}

export class Clouds {
  /** wind: [east, south] it blows toward. */
  constructor(wind) {
    Object.assign(this, { wind, on: false, now: 0, blow: 0, bank: bankFor(2700, 3000) });
    this.there = uniform(0); // 1 in this weather, 0 in any other
    this.least = uniform(1); // how lumpy the map must be for there to be cloud
    this.shift = uniform(new THREE.Vector2()); // how far they have come
    this.fog = uniform(new THREE.Vector3(2850, 20, 0)); // the height of its middle, how deep, how thick
    // Blank until it is first wanted, as it takes a moment to work out.
    this.map = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
    this.map.magFilter = THREE.LinearFilter;
    this.map.minFilter = THREE.LinearMipmapLinearFilter;
    this.map.generateMipmaps = true;
  }

  /** The nodes the scene's materials share. toSun, daylight: as in scene.js. */
  build({ toSun, daylight }) {
    const level = (y) => y.sub(this.fog.x).div(this.fog.y);
    const tanh = (x) => {
      const e = exp(clamp(x, -8, 8).mul(2));
      return e.sub(1).div(e.add(1));
    };
    const thickAt = (xz, blur) => {
      const at = xz.sub(this.shift).div(TILE);
      return smoothstep(this.least, this.least.add(0.2), texture(this.map, at).level(blur).r.add(texture(this.map, at.mul(4.3)).level(blur.add(2)).r.sub(0.5).mul(0.16)));
    };
    /** The share of light that fog lets through between the eye and a point. */
    this.through = Fn(([point]) => {
      const lets = float(1).toVar();
      If(this.there.greaterThan(0), () => {
        const ray = point.sub(cameraPosition);
        const far = max(ray.length(), 0.01);
        const near = min(far, NEAR);
        const from = level(cameraPosition.y);
        const to = level(cameraPosition.y.add(ray.y.mul(near.div(far))));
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
    /** The clouds in a direction, and how much they cover. */
    this.overhead = Fn(([d]) => {
      const up = max(d.y, 0.02);
      const far = float(HIGH).sub(cameraPosition.y).div(up).toVar();
      const at = cameraPosition.xz.add(d.xz.mul(far)).toVar();
      const blur = max(log2(far.mul(4e-5).div(up)), 0).toVar();
      const thick = thickAt(at, blur).toVar();
      // Dark where there is more cloud on the way to the sun, white at the edge that faces it.
      const behind = thickAt(at.add(toSun.xz.mul(420)), blur.add(1));
      const near = max(d.dot(toSun), 0);
      const shine = mix(float(0.92), float(0.42), thick.mul(0.5).add(behind.mul(0.5))).add(near.pow(24).mul(thick.oneMinus()).mul(0.7));
      return vec4(daylight.mul(shine.div(Math.PI)), thick.mul(0.94).mul(smoothstep(0.03, 0.16, d.y)).mul(this.there));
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
    else if (this.map.image.width === 1) {
      this.map.dispose();
      Object.assign(this.map.image, { data: lumps(), width: SIZE, height: SIZE });
      this.map.needsUpdate = true;
    }
    this.step(0, null);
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
    for (const [axis, k] of [['x', 0], ['y', 1]]) this.shift.value[axis] = (this.wind[k] * DRIFTS * t) % (TILE * 10); // where both layers of the map repeat
    this.least.value = 0.66 - 0.3 * cloudyAt(t);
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
