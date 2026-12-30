// Where the snow has been groomed: for each spot near a mapped run, how far down the run it is and how far
// to the side of its middle. The shader in scene.js draws groomer lines and ski tracks from those two numbers.
// The runs' lines are mapped, and clearings come from the lidar trees. The width and the marks are invented.
import { curveThrough, resample } from './path.js';

export const PISTE_CELL = 4; // metres
export const GROOMED = 13; // metres each side of a run's middle
export const SKIED = 20; // metres each side with ski tracks
const REACH = 28; // metres each side that get numbers at all, so blending never meets a blank
const END = 60; // metres from either end of a run in which a spot is checked for lying past it
const GROOMABLE = ['easy', 'intermediate'];

/** How many spots the grid has each way. */
export const pisteSize = (near) => ({ w: Math.ceil((near.maxX - near.x) / PISTE_CELL) + 1, h: Math.ceil((near.maxZ - near.z) / PISTE_CELL) + 1 });

/** Lays every groomed run on a grid: metres down the run, metres to the side, and the sideways direction in x and z. */
export function layPistes(runs, near) {
  const { w, h } = pisteSize(near);
  const data = new Float32Array(w * h * 4);
  const best = new Float32Array(w * h).fill(REACH);
  const owner = new Uint8Array(w * h); // 0 is nobody
  runs.forEach(({ level, line }, r) => {
    if (!GROOMABLE.includes(level) || line.length < 2) return;
    const { points, step } = resample(curveThrough(line), 4);
    const [first, last] = [points[0], points.at(-1)];
    const heading = (a, b) => [(b[0] - a[0]) / step, (b[1] - a[1]) / step];
    const setOff = heading(first, points[1]);
    const arrive = heading(points.at(-2), last);
    /** Past either end of the run there is nothing to measure from. */
    const past = (x, z, k) =>
      (k * step < END && (x - first[0]) * setOff[0] + (z - first[1]) * setOff[1] < 0) ||
      ((points.length - k) * step < END && (x - last[0]) * arrive[0] + (z - last[1]) * arrive[1] > 0);
    for (let k = 1; k < points.length; k++) {
      const [ax, az] = points[k - 1];
      const [dx, dz] = [(points[k][0] - ax) / step, (points[k][1] - az) / step];
      const reach = (from, a) => [Math.max(0, Math.ceil((a - from - REACH) / PISTE_CELL)), Math.floor((a - from + REACH) / PISTE_CELL)];
      const [i0, i1] = reach(near.x, ax);
      const [j0, j1] = reach(near.z, az);
      for (let j = j0; j <= Math.min(j1, h - 1); j++)
        for (let i = i0; i <= Math.min(i1, w - 1); i++) {
          const px = near.x + i * PISTE_CELL - ax;
          const pz = near.z + j * PISTE_CELL - az;
          const along = px * dx + pz * dz;
          const t = Math.min(step, Math.max(0, along));
          const away = Math.hypot(px - dx * t, pz - dz * t);
          const at = j * w + i;
          if (away >= best[at] || past(ax + px, az + pz, k)) continue;
          best[at] = away;
          owner[at] = r + 1;
          const side = Math.sign(pz * dx - px * dz) || 1;
          data.set([(k - 1) * step + t, side * away, -dz, dx], at * 4);
        }
    }
  });

  return { data, owner, width: w, height: h, near };
}

/**
 * The same grid with the sideways direction shortened to show how clear each spot is: 0 off the runs, under
 * trees, in buildings, and where two runs meet. Call again when a path changes which trees are left out.
 */
export function clearPistes({ data: laid, owner, width: w, height: h, near }, trees, buildings) {
  const data = laid.slice();
  const clear = new Float32Array(w * h).fill(1);
  for (let t = 0; t < trees.count; t++) {
    if (trees.hidden?.[t]) continue;
    const room = trees.wide[t] + 1;
    const x = (trees.x[t] - near.x) / PISTE_CELL;
    const z = (trees.z[t] - near.z) / PISTE_CELL;
    for (let j = Math.max(0, Math.floor(z)); j <= Math.min(h - 1, Math.floor(z) + 1); j++)
      for (let i = Math.max(0, Math.floor(x)); i <= Math.min(w - 1, Math.floor(x) + 1); i++) {
        const at = j * w + i;
        clear[at] = Math.min(clear[at], Math.max(0, (Math.sqrt((i - x) ** 2 + (j - z) ** 2) * PISTE_CELL - room) / PISTE_CELL));
      }
  }
  for (let k = 0; k < (buildings?.count ?? 0); k++) {
    const [x, z] = [(buildings.x[k] - near.x) / PISTE_CELL, (buildings.z[k] - near.z) / PISTE_CELL];
    const reach = Math.hypot(buildings.long[k], buildings.wide[k]) / 2 / PISTE_CELL + 1;
    for (let j = Math.max(0, Math.ceil(z - reach)); j <= Math.min(h - 1, z + reach); j++)
      for (let i = Math.max(0, Math.ceil(x - reach)); i <= Math.min(w - 1, x + reach); i++) if (Math.hypot(i - x, j - z) <= reach) clear[j * w + i] = 0;
  }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      if (!owner[at]) continue;
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) {
          const by = b * w + a;
          // Numbers from two runs, or from both arms of a tight bend, can't be blended.
          if (owner[by] !== owner[at] || Math.abs(data[by * 4] - data[at * 4]) > PISTE_CELL * 4) clear[at] = 0;
        }
      data[at * 4 + 2] *= clear[at];
      data[at * 4 + 3] *= clear[at];
    }
  return data;
}
