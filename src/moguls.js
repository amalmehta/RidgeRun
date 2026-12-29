// Moguls: the bumps skiers carve on steep runs that are never groomed. The runs' lines are mapped and the slope is
// measured, but every bump is invented. They are added to the heights themselves, so the picture, the camera, the
// skis and the shadows of people all agree about them.
import { curveThrough, resample } from './path.js';

export const APART = 4.4; // metres between neighbouring bumps, about one short turn
export const TALL = 0.95; // metres from trough to top on the steepest snow, before the 1 m grid rounds it off
const CELL = 4; // metres per spot on the map of where bumps stand
const FULL = 9; // metres each side of a run's middle with bumps at their tallest
const GONE = 17; // and where they have died away
const KEPT_FLAT = [15, 25]; // metres from a groomed run's middle: none nearer than the first, all beyond the second
const STEEP = [0.22, 0.36]; // slope at which bumps start, and are full
const WOODED = /wood|glade/i; // runs through trees, where nobody has mapped bumps

const ramp = (v, from, to) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Metres to the nearest of some lines, for every spot of a grid; `most` where they are further than that. */
function distanceMap(lines, { x: x0, z: z0 }, w, h, most) {
  const far = new Float32Array(w * h).fill((most / CELL) ** 2);
  for (const line of lines)
    for (const [x, z] of resample(curveThrough(line), 3).points) {
      const [u, v, r] = [(x - x0) / CELL, (z - z0) / CELL, most / CELL];
      for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(h - 1, v + r); j++)
        for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(w - 1, u + r); i++) {
          const away = (i - u) ** 2 + (j - v) ** 2;
          if (away < far[j * w + i]) far[j * w + i] = away;
        }
    }
  return far.map((d) => Math.sqrt(d) * CELL);
}

// How far each heap is nudged, worked out once for a patch of 64 by 64 heaps that repeats every 280 m.
const PATCH = 64;
const NUDGE = Float32Array.from({ length: PATCH * PATCH * 2 }, (_, k) => {
  const s = Math.sin((k + 1) * 127.1) * 43758.5453;
  return (s - Math.floor(s) - 0.5) * 0.5;
});

/** One bump's shape at a spot, 0 in the troughs to 1 on top: rounded heaps, each reaching to its nearest neighbours. */
export function bump(x, z) {
  // Rows are offset by half a step, like bricks, then every heap is nudged out of line.
  const row = Math.floor(z / (APART * 0.87));
  let near = Infinity;
  let next = Infinity;
  for (let j = row - 1; j <= row + 1; j++) {
    const shift = (j & 1) * 0.5;
    const col = Math.floor(x / APART - shift);
    for (let i = col - 1; i <= col + 1; i++) {
      const k = ((j & (PATCH - 1)) * PATCH + (i & (PATCH - 1))) * 2;
      const cx = (i + shift + 0.5 + NUDGE[k]) * APART;
      const cz = (j + 0.5 + NUDGE[k + 1]) * APART * 0.87;
      const d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2);
      if (d < near) [near, next] = [d, near];
      else if (d < next) next = d;
    }
  }
  // 0 exactly halfway between two heaps, so the ruts between them join up.
  const t = Math.min(1, (next - near) / (APART * 0.8));
  return Math.sqrt(t) * (1.5 - 0.5 * t);
}
const MIDDLE = 0.71; // the average of bump(), taken off so that the slope as a whole keeps its measured height

/** Answers how tall the bumps are at a spot, 0 to 1, from the map raiseMoguls() left on the near tier. */
export function bumpiness({ x: x0, z: z0, bumpy: { share, w, h } }) {
  return (x, z) => {
    const u = (x - x0) / CELL;
    const v = (z - z0) / CELL;
    const i = Math.floor(u);
    const j = Math.floor(v);
    if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return 0;
    const fx = u - i;
    const fz = v - j;
    const k = j * w + i;
    return (share[k] * (1 - fx) + share[k + 1] * fx) * (1 - fz) + (share[k + w] * (1 - fx) + share[k + w + 1] * fx) * fz;
  };
}

/**
 * Raises moguls in the near tier's heights. buildings: from the town, kept level. Returns a function giving how
 * tall the bumps are at a spot, 0 to 1.
 */
export function raiseMoguls(near, runs, buildings) {
  const w = Math.ceil((near.maxX - near.x) / CELL) + 2;
  const h = Math.ceil((near.maxZ - near.z) / CELL) + 2;
  const bumpy = runs.filter((r) => ['advanced', 'expert'].includes(r.level) && !WOODED.test(r.name ?? '') && r.line.length > 1);
  const groomed = runs.filter((r) => !['advanced', 'expert'].includes(r.level) && r.line.length > 1);
  const from = distanceMap(bumpy.map((r) => r.line), near, w, h, GONE);
  const clear = distanceMap(groomed.map((r) => r.line), near, w, h, KEPT_FLAT[1]);
  const share = new Float32Array(w * h);
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++, k++) {
      if (from[k] >= GONE) continue;
      const [x, z] = [near.x + i * CELL, near.z + j * CELL];
      const slope = Math.hypot(near.heightAt(x + 9, z) - near.heightAt(x - 9, z), near.heightAt(x, z + 9) - near.heightAt(x, z - 9)) / 18;
      share[k] = ramp(from[k], GONE, FULL) * ramp(clear[k], ...KEPT_FLAT) * ramp(slope, ...STEEP) * ramp(near.inset(x, z), 85, 120);
    }
  for (let b = 0; b < (buildings?.count ?? 0); b++) {
    if (near.inset(buildings.x[b], buildings.z[b]) < -50) continue;
    const reach = (Math.hypot(buildings.long[b], buildings.wide[b]) / 2 + 8) / CELL;
    const [u, v] = [(buildings.x[b] - near.x) / CELL, (buildings.z[b] - near.z) / CELL];
    for (let j = Math.max(0, Math.ceil(v - reach)); j <= Math.min(h - 1, v + reach); j++)
      for (let i = Math.max(0, Math.ceil(u - reach)); i <= Math.min(w - 1, u + reach); i++) if (Math.hypot(i - u, j - v) < reach) share[j * w + i] = 0;
  }
  near.bumpy = { share, w, h };
  const shareAt = bumpiness(near);
  const { heights, width, height, cell } = near;
  const across = Math.round(CELL / cell);
  for (let b = 0; b < h - 1; b++)
    for (let a = 0; a < w - 1; a++) {
      const k = b * w + a;
      if (!(share[k] || share[k + 1] || share[k + w] || share[k + w + 1])) continue;
      for (let j = b * across; j < Math.min(height, (b + 1) * across); j++)
        for (let i = a * across; i < Math.min(width, (a + 1) * across); i++) {
          const [x, z] = [near.x + i * cell, near.z + j * cell];
          heights[j * width + i] += shareAt(x, z) * TALL * (bump(x, z) - MIDDLE);
        }
    }
  near.bumpyAt = shareAt;
  return shareAt;
}

/** Calls visit(k, c) for each entry k of the light map among moguls; c is the height under its middle, as a place in near.heights. */
function overMoguls(near, visit) {
  const { jumps = [], bumpyAt, lightWidth: w, lightHeight: h, lightCell, cell, width, height } = near;
  if (near.moguls) return near.moguls.forEach(([k, c]) => visit(k, c));
  if (!bumpyAt) return;
  near.moguls = [];
  const each = lightCell / cell;
  const margin = REACH + 2;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const [u, v] = [Math.round(i * each), Math.round(j * each)];
      if (u < margin || v < margin || u >= width - margin || v >= height - margin) continue;
      const [x, z] = [near.x + u * cell, near.z + v * cell];
      // Jumps cast shadows as well.
      if (bumpyAt(x, z) > 0.05 || jumps.some((o) => Math.abs(o.x - x) < 16 && Math.abs(o.z - z) < 16)) near.moguls.push([j * w + i, v * width + u]);
    }
  near.moguls.forEach(([k, c]) => visit(k, c));
}

const REACH = 14; // heights toward the sun within which one bump may shade another

/**
 * The sun's visibility (a plane of near's light map, 0 to 255) with the moguls' own shadows, which the baked map can't
 * know. At midday the sun is too high for them to cast any.
 */
export function shadeMoguls(near, plane, { altitude, azimuth }) {
  const climb = Math.tan(altitude) * near.cell;
  if (climb > 0.7) return plane;
  const out = plane.slice();
  const { heights, width } = near;
  const steps = Array.from({ length: REACH }, (_, d) => Math.round(Math.sin(azimuth) * (d + 1)) - Math.round(Math.cos(azimuth) * (d + 1)) * width);
  overMoguls(near, (k, c) => {
    if (!plane[k]) return;
    // Four spots, as one entry covers several square metres and a shadow only part of them.
    let lit = 0;
    for (const from of [c, c - 1, c - width, c - width - 1]) {
      let over = 0;
      for (let d = 0; d < REACH; d++) {
        const up = heights[from + steps[d]] - heights[from] - (d + 1) * climb;
        if (up > over) over = up;
      }
      lit += 1 - Math.min(1, over / 0.12);
    }
    out[k] = Math.round((plane[k] * lit) / 4);
  });
  return out;
}

/** Darkens the ruts between moguls in near's map of how much sky each spot sees. Call once. */
export function hollowMoguls(near) {
  if (!near.light) return;
  const { heights, width } = near;
  const ring = [2, -2, 2 * width, -2 * width, 1 + width, 1 - width, -1 + width, -1 - width];
  overMoguls(near, (k, c) => {
    let around = 0;
    for (const r of ring) around += heights[c + r];
    const deep = around / ring.length - heights[c];
    near.light[k * 2 + 1] = Math.round(near.light[k * 2 + 1] * (1 - Math.min(0.3, Math.max(0, deep * 0.9))));
  });
}
