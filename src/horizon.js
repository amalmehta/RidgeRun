// How high the land stands against the sky toward a bearing, as seen from every spot: a spot is in the hills' shadow while the sun is
// lower than that. Worked out again and again as a day passes, in the background (horizon-worker.js), so that shadows really move.
import { Tier } from './terrain-data.js';

export const HIGHEST = 0.7; // radians: what 255 stands for. The sun gets no higher on that day.
const FURTHEST = [60, 3000, 15000]; // metres to look over each tier; beyond that the next, coarser one knows enough

/**
 * The steepest climb (a tangent) from each spot of a grid up to anything within `reach` metres along `azimuth`, as in
 * tools/build_terrain.py. start: the least it can be, per spot, from a coarser grid.
 */
export function horizon(z, width, height, cell, azimuth, reach, start = null) {
  const [dx, dy] = [Math.sin(azimuth), -Math.cos(azimuth)];
  const best = start ?? new Float32Array(z.length).fill(-10);
  const steps = [];
  for (let step = 1; step * cell <= reach; step = Math.max(step + 1, step * 1.15)) {
    const [i, j] = [Math.round(step * dx), Math.round(step * dy)];
    const last = steps.at(-1);
    if ((i || j) && Math.abs(i) < width && !(last && last[0] === i && last[1] === j)) steps.push([i, j, 1 / (Math.hypot(i, j) * cell)]);
  }
  // A row at a time, so that what is at hand in the processor's own memory gets used again.
  for (let y = 0; y < height; y++)
    for (const [i, j, per] of steps) if (y + j >= 0 && y + j < height) climb(z, best, y * width + Math.max(0, -i), y * width + width - Math.max(0, i), j * width + i, per);
  return best;
}

function climb(z, best, from, end, to, per) {
  for (let k = from; k < end; k++) best[k] = Math.max(best[k], (z[k + to] - z[k]) * per);
}

/** Every `by`-th height of a tier, as light maps have them. */
export function thinned({ heights, width, lightWidth: w, lightHeight: h }, by) {
  const out = new Float32Array(w * h);
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) out[k] = heights[j * by * width + i * by];
  return out;
}

/** What the worker needs of each tier; null for one whose heights aren't here yet. */
export const layers = (tiers) => tiers.map((t) => t.heights && { x: t.x, z: t.z, width: t.lightWidth, height: t.lightHeight, cell: t.lightCell, heights: thinned(t, Math.round(t.lightCell / t.cell)) });

/** A layer with every second height. */
function halved({ heights, width, height, cell, ...rest }) {
  const half = { ...rest, width: (width + 1) >> 1, height: (height + 1) >> 1, cell: cell * 2 };
  half.heights = new Float32Array(half.width * half.height);
  for (let j = 0, k = 0; j < half.height; j++) for (let i = 0; i < half.width; i++, k++) half.heights[k] = heights[j * 2 * width + i * 2];
  return half;
}

/** What a coarser layer has, at the spots of this one. */
function onto(coarser, { x, z, width, height, cell }) {
  const out = new Float32Array(width * height);
  for (let j = 0, k = 0; j < height; j++) for (let i = 0; i < width; i++, k++) out[k] = coarser.heightAt(x + i * cell, z + j * cell);
  return out;
}

/**
 * Per tier, how high the horizon is toward a bearing, from 0 for level (or below) to 255 for HIGHEST. null for a tier without heights.
 * quick: the middle tier, which takes longest, from every second height.
 */
export function horizons(land, azimuth, quick = false) {
  let coarser = null;
  const out = [];
  for (let k = land.length - 1; k >= 0; k--) {
    const l = land[k];
    if (!l) {
      out[k] = null;
      continue;
    }
    const on = quick && k === 1 ? (l.half ??= halved(l)) : l;
    let best = horizon(on.heights, on.width, on.height, on.cell, azimuth, FURTHEST[k], coarser && onto(coarser, on));
    if (on !== l) best = onto(new Tier(on, best), l);
    coarser = new Tier(l, best);
    out[k] = Uint8Array.from(best, (v) => (v > 0 ? Math.min(255, Math.round((Math.atan(v) / HIGHEST) * 255)) : 0));
  }
  return out;
}

/** Asks the worker. quick: as in horizons(). */
export class Horizons {
  constructor(tiers, quick) {
    this.worker = new Worker(new URL('./horizon-worker.js', import.meta.url), { type: 'module' });
    this.asked = new Map(); // by bearing
    this.worker.onmessage = ({ data: { azimuth, planes } }) => this.asked.get(azimuth)?.done(planes);
    this.worker.onerror = (event) => {
      event.preventDefault?.();
      for (const { failed } of this.asked.values()) failed(new Error('Could not work out the shadows of the hills'));
    };
    const land = layers(tiers);
    this.worker.postMessage({ land, quick }, land.filter(Boolean).map((l) => l.heights.buffer));
  }

  /** The planes toward a bearing, from horizons(). Only the last few are kept. */
  toward(azimuth) {
    if (!this.asked.has(azimuth)) {
      const one = {};
      one.planes = new Promise((done, failed) => Object.assign(one, { done, failed }));
      one.planes.catch(() => {}); // dealt with by whoever waits for it
      this.asked.set(azimuth, one);
      this.worker.postMessage({ azimuth });
      for (const old of this.asked.keys()) if (this.asked.size > 4) this.asked.delete(old);
    }
    return this.asked.get(azimuth).planes;
  }

  stop() {
    this.worker.terminate();
  }
}
