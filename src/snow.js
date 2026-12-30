// What the snow is like underfoot: packed on the runs, deep beside them, icy here and there where a run is steep.
// Where the groomers go follows the mapped runs and the slope is measured, but the powder and the ice are invented.
// One map serves the skiing, the sound and the picture, so what looks icy is icy.
import { PISTE_CELL } from './piste.js';

const PACKED = [13, 22]; // metres from a groomed run's middle: packed as far as the first, deep from the second on
const STEEP = [0.15, 0.27]; // slope at which ice starts to show, and shows most
const PATCHES = 17; // metres across a typical patch of ice, before its edges are broken up
const ICY = [0.64, 0.75]; // of the noise that places it, 0 to 1: where a patch starts, and is bare ice
const SPOT = 2; // metres; how finely wear is kept
const PACKS = 0.3; // share of the powder that one pass presses down
const HARDENS = 0.035; // how much icier each pass leaves a groomed spot
export const HARDEST = 0.3; // and the most that skiing alone can do
const NEW_SNOW = 0.45; // how deep a snowfall leaves the groomed runs, once everything is covered

const ramp = (v, from, to) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Smooth noise, 0 to 1, with bumps about 1 unit apart. */
export function noiseAt(x, z) {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const at = (a, b) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const ease = (t) => t * t * (3 - 2 * t);
  const [u, v] = [ease(x - i), ease(z - j)];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

export class Snow {
  /**
   * pistes: from layPistes(). bumpyAt(x, z): how tall the moguls are. slopeAt(x, z): how steep it is. flattened:
   * [{x, z, room}], places people have trodden down. packedAt(x, z): true where snow is always packed, such as the jumps.
   */
  constructor(pistes, { bumpyAt = () => 0, slopeAt, flattened = [], packedAt = () => false }) {
    const { data, owner, width: w, height: h, near } = pistes;
    Object.assign(this, { width: w, height: h, near, packedAt, covered: 0, worn: new Map(), here: null });
    this.map = new Uint8Array(w * h * 2); // how deep, how icy
    for (let j = 0, k = 0; j < h; j++)
      for (let i = 0; i < w; i++, k++) {
        const [x, z] = [near.x + i * PISTE_CELL, near.z + j * PISTE_CELL];
        const side = owner[k] ? Math.abs(data[k * 4 + 1]) : Infinity;
        const bumps = side > PACKED[0] ? bumpyAt(x, z) : 0;
        const deep = ramp(side, ...PACKED) * (1 - 0.85 * Math.min(1, bumps * 2)) * (0.75 + 0.25 * noiseAt(x / 60, z / 60));
        const skied = Math.max(1 - ramp(side, 9, 14), Math.min(1, bumps * 1.4));
        let ice = 0;
        if (skied > 0) {
          const patch = noiseAt(x / PATCHES, z / PATCHES) * 0.72 + noiseAt(x / 7 + 40, z / 7) * 0.28;
          if (patch > ICY[0]) ice = ramp(patch, ...ICY) * ramp(slopeAt(x, z), ...STEEP) * skied;
        }
        this.map[k * 2] = Math.round(deep * 255);
        this.map[k * 2 + 1] = Math.round(ice * 255);
      }
    for (const { x, z, room } of flattened) {
      const [u, v, r] = [(x - near.x) / PISTE_CELL, (z - near.z) / PISTE_CELL, (room + 8) / PISTE_CELL];
      for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(h - 1, v + r); j++)
        for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(w - 1, u + r); i++) {
          const k = (j * w + i) * 2;
          this.map[k] *= ramp(Math.hypot(i - u, j - v) * PISTE_CELL, room, room + 8);
          this.map[k + 1] *= ramp(Math.hypot(i - u, j - v) * PISTE_CELL, room, room + 8);
        }
    }
  }

  /** As at(), on the snow as the groomers leave it, which is what every race is on. */
  asGroomed(x, z) {
    return this.at(x, z, true);
  }

  /** What is underfoot: `deep`, 0 packed to 1 powder over the boots, and `ice`, 0 to 1. */
  at(x, z, groomed = false) {
    if (this.packedAt(x, z)) return { deep: 0, ice: 0 };
    const { width: w, height: h, near, map } = this;
    const covered = groomed ? 0 : this.covered;
    const u = Math.min(w - 1.001, Math.max(0, (x - near.x) / PISTE_CELL));
    const v = Math.min(h - 1.001, Math.max(0, (z - near.z) / PISTE_CELL));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fx, fz, k] = [u - i, v - j, (j * w + i) * 2];
    const read = (c) => ((map[k + c] * (1 - fx) + map[k + 2 + c] * fx) * (1 - fz) + (map[k + w * 2 + c] * (1 - fx) + map[k + w * 2 + 2 + c] * fx) * fz) / 255;
    const passes = groomed ? 0 : this.worn.get(this.spot(x, z)) ?? 0;
    const deep = Math.max(read(0), covered * NEW_SNOW) * (1 - PACKS) ** passes;
    const ice = Math.max(read(1), Math.min(HARDEST, passes * HARDENS) * (1 - Math.min(1, read(0) * 4)));
    return { deep, ice: ice * (1 - covered) };
  }

  spot(x, z) {
    return Math.floor(x / SPOT) * 65536 + Math.floor(z / SPOT);
  }

  /** Someone skied over (x, z). Counts once for each time they come by. */
  wear(x, z) {
    const spot = this.spot(x, z);
    if (spot === this.here) return;
    // The spot just left, not the one arrived at, or one would be skiing on one's own first pass.
    if (this.here !== null) this.worn.set(this.here, Math.min(12, (this.worn.get(this.here) ?? 0) + 1));
    this.here = spot;
  }

  /** The groomers have been: as good as new. */
  groom() {
    this.worn.clear();
    this.here = null;
  }
}
