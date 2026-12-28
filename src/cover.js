// The forest beyond the lidar, known only as a share of each 40 m square under trees (tools/build_cover.py).
// For BELT metres past the lidar trees, single trees are planted to match that share. Further out, the
// ground itself is coloured as forest (scene.js).
import { BLOCK } from './forest.js';
import { gunzip } from './terrain-data.js';

export const COVER_STEP = 5; // percent; as in tools/build_cover.py
export const BELT = 1800; // metres
export const BELT_FADE = 700; // planted trees thin out, and the colour takes over, across this last part
const SHORTEST = 6; // metres; shorter trees can't be seen from this far

// The map reads low: checked against the lidar trees around the run, these turn its percentage into
// trees over 6 m per hectare, and into the share of ground really under branches.
export const treesPerHectare = (percent) => Math.min(1, percent / 5) * (75 + 4.2 * percent);
export const underBranches = (percent) => Math.min(1, percent / 5) * (0.15 + 0.0095 * percent);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Cover {
  constructor(steps, far) {
    if (steps.length !== far.width * far.height) throw new Error('Tree cover file is the wrong size');
    this.far = far;
    this.steps = steps;
  }

  /** Percent of the ground under trees, by the map. */
  at(x, z) {
    const { far, steps } = this;
    const u = clamp((x - far.x) / far.cell, 0, far.width - 1.001);
    const v = clamp((z - far.z) / far.cell, 0, far.height - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const k = j * far.width + i;
    const mix = (a, b, f) => a + (b - a) * f;
    return COVER_STEP * mix(mix(steps[k], steps[k + 1], u - i), mix(steps[k + far.width], steps[k + far.width + 1], u - i), v - j);
  }
}

/** How much of the forest at a point is planted trees (1) rather than coloured ground (0). Mirrored in scene.js. */
export function planted(near, x, z) {
  const out = Math.max(near.x - x, x - near.maxX, near.z - z, z - near.maxZ, 0);
  const t = clamp((BELT - out) / BELT_FADE, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Trees for the belt around the lidar area, block by block. Each borrows its height and width from a random
 * lidar tree. The same seed always plants the same forest.
 */
export function plantBelt(trees, cover, near) {
  let seed = 20270210;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const models = [];
  for (let i = 0; i < trees.count; i++) if (trees.tall[i] >= SHORTEST) models.push(i);
  const x = [];
  const z = [];
  const model = [];
  const from = -Math.ceil(BELT / BLOCK);
  const across = Math.ceil((near.maxX - near.x + BELT) / BLOCK);
  const down = Math.ceil((near.maxZ - near.z + BELT) / BLOCK);
  for (let b = from; b < down; b++)
    for (let a = from; a < across; a++) {
      const left = near.x + a * BLOCK;
      const top = near.z + b * BLOCK;
      if (left > near.x && left + BLOCK < near.maxX && top > near.z && top + BLOCK < near.maxZ) continue;
      let thickest = 0;
      for (let v = 0; v <= 2; v++)
        for (let u = 0; u <= 2; u++) thickest = Math.max(thickest, cover.at(left + (u * BLOCK) / 2, top + (v * BLOCK) / 2));
      const most = (treesPerHectare(thickest) * BLOCK * BLOCK) / 1e4;
      for (let k = 0; k < most; k++) {
        const px = left + random() * BLOCK;
        const pz = top + random() * BLOCK;
        const chance = random();
        if (near.inset(px, pz) > 0) continue;
        if (chance * most >= ((treesPerHectare(cover.at(px, pz)) * BLOCK * BLOCK) / 1e4) * planted(near, px, pz)) continue;
        x.push(px);
        z.push(pz);
        model.push(models[Math.floor(random() * models.length)]);
      }
    }
  return {
    count: x.length,
    x: Float32Array.from(x),
    z: Float32Array.from(z),
    tall: Float32Array.from(model, (i) => trees.tall[i]),
    wide: Float32Array.from(model, (i) => trees.wide[i]),
  };
}

export async function loadCover(url, far) {
  return new Cover(await gunzip(url), far);
}
