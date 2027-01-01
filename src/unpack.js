// Turns packed files into what the page needs: a tier's heights, light and slopes for the graphics card, or the forest.
// It is seconds of plain arithmetic on a phone, so it runs away from the page, in unpack-worker.js.
import { fetched } from './fetched.js';
import { sowForest } from './forest.js';
import { hollowMoguls, raiseMoguls } from './moguls.js';
import { layJumps, raiseJumps } from './jumps.js';
import { Tier, gunzip, unpackHeights, unpackLight } from './terrain-data.js';
import { loadTown } from './town-data.js';

const float = new Float32Array(1);
const bits = new Uint32Array(float.buffer);

/** A number as the 16-bit kind graphics cards use. */
export function toHalf(v) {
  float[0] = v;
  const x = bits[0];
  const sign = (x >>> 16) & 0x8000;
  const power = ((x >>> 23) & 255) - 112;
  const rest = x & 0x7fffff;
  if (power >= 31) return sign | 0x7bff;
  if (power > 0) return sign | (power << 10) | (rest >> 13);
  return power < -10 ? sign : sign | ((rest | 0x800000) >> (14 - power));
}

/** Slope in x and z for every cell, as pairs. Slopes average correctly in smaller copies; normals would not. */
export function slopesOf({ width: w, height: h, heights, cell }) {
  const data = new Uint16Array(w * h * 2);
  for (let j = 0, k = 0; j < h; j++) {
    const up = j ? w : 0;
    const down = j < h - 1 ? w : 0;
    const tall = ((up + down) / w) * cell;
    for (let i = 0; i < w; i++, k++) {
      const left = i ? 1 : 0;
      const right = i < w - 1 ? 1 : 0;
      data[k * 2] = toHalf((heights[k + right] - heights[k - left]) / ((left + right) * cell));
      data[k * 2 + 1] = toHalf((heights[k + down] - heights[k - up]) / tall);
    }
  }
  return data;
}

/** The first of every pair. */
export function evens(pairs) {
  const out = new Uint8Array(pairs.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = pairs[i * 2];
  return out;
}

/** Pairs to fours, as graphics cards want them: room for the sun's share at a second time of day. */
function widened(pairs) {
  const out = new Uint8Array(pairs.length * 2);
  for (let i = 0; i < pairs.length; i += 2) [out[i * 2], out[i * 2 + 1]] = [pairs[i], pairs[i + 1]];
  return out;
}

/**
 * base: where the data is. info: the tier's entry in terrain.json. moguls: raise them, for which the runs and
 * buildings are read too. onBytes: told of every piece that arrives.
 */
export async function unpackTier({ base, info, moguls = false }, onBytes) {
  const [h, l, trails, town] = await Promise.all([
    gunzip(`${base}${info.name}.height.bin`, onBytes),
    gunzip(`${base}${info.name}.light.bin`, onBytes),
    moguls && fetched(`${base}trails.json`).then((r) => r.json()),
    moguls && loadTown(`${base}town.bin`),
  ]);
  const tier = new Tier(info, unpackHeights(h, info), unpackLight(l, info));
  const sunny = evens(tier.light); // before the light changes with the time of day
  if (moguls) {
    raiseMoguls(tier, trails.runs, town.buildings);
    hollowMoguls(tier);
    raiseJumps(tier, layJumps(trails.ridgeRun).jumps);
  }
  return { heights: tier.heights, light: widened(tier.light), sunny, slopes: slopesOf(tier), bumpy: tier.bumpy, jumps: tier.jumps };
}

/** The trees, sown but not yet stood on the ground. */
async function unpackForest({ base, forest: { cover, lifts, near, far } }) {
  const [trees, town] = await Promise.all([gunzip(`${base}trees.bin`), loadTown(`${base}town.bin`)]);
  return sowForest([trees, cover], new Tier(near), new Tier(far), lifts, town);
}

/** The files a job reads. */
export const needs = (job) => (job.forest ? ['trees.bin', 'town.bin'] : [`${job.info.name}.height.bin`, `${job.info.name}.light.bin`, ...(job.moguls ? ['trails.json', 'town.bin'] : [])]);

/** Do a job, whichever it is. */
export const made = (job, onBytes) => (job.forest ? unpackForest(job) : unpackTier(job, onBytes));
