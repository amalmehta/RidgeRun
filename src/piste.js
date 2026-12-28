// Where the snow has been groomed: for each spot near a mapped run, how far down the run it is and how far
// to the side of its middle. The shader in scene.js draws groomer lines and ski tracks from those two numbers.
// The runs' lines are mapped, and clearings come from the lidar trees. The width and the marks are invented.
import { curveThrough, resample } from './path.js';

export const PISTE_CELL = 4; // metres
export const GROOMED = 13; // metres each side of a run's middle
export const SKIED = 20; // metres each side with ski tracks
const REACH = 28; // metres each side that get numbers at all, so blending never meets a blank
const GROOMABLE = ['easy', 'intermediate'];

/**
 * Four numbers per cell: metres down the run, metres to the side, and the sideways direction in x and z.
 * That direction's length is how clear the spot is: 0 off the runs, under trees, and where two runs meet.
 */
export function mapPistes(runs, near, trees) {
  const w = Math.ceil((near.maxX - near.x) / PISTE_CELL) + 1;
  const h = Math.ceil((near.maxZ - near.z) / PISTE_CELL) + 1;
  const data = new Float32Array(w * h * 4);
  const best = new Float32Array(w * h).fill(REACH);
  const owner = new Uint8Array(w * h); // 0 is nobody
  runs.forEach(({ level, line }, r) => {
    if (!GROOMABLE.includes(level) || line.length < 2) return;
    const { points, step } = resample(curveThrough(line), 4);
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
          // Past either end of the run there is nothing to measure from.
          if ((k === 1 && along < 0) || (k === points.length - 1 && along > step)) continue;
          const t = Math.min(step, Math.max(0, along));
          const away = Math.hypot(px - dx * t, pz - dz * t);
          const at = j * w + i;
          if (away >= best[at]) continue;
          best[at] = away;
          owner[at] = r + 1;
          const side = Math.sign(pz * dx - px * dz) || 1;
          data.set([(k - 1) * step + t, side * away, -dz, dx], at * 4);
        }
    }
  });

  const clear = new Float32Array(w * h).fill(1);
  for (let t = 0; t < trees.count; t++) {
    const room = trees.wide[t] + 1;
    const x = (trees.x[t] - near.x) / PISTE_CELL;
    const z = (trees.z[t] - near.z) / PISTE_CELL;
    for (let j = Math.max(0, Math.floor(z)); j <= Math.min(h - 1, Math.floor(z) + 1); j++)
      for (let i = Math.max(0, Math.floor(x)); i <= Math.min(w - 1, Math.floor(x) + 1); i++) {
        const at = j * w + i;
        if (best[at] < 4) continue; // the line itself is open: trees on it are left out of the scene
        clear[at] = Math.min(clear[at], Math.max(0, (Math.hypot(i - x, j - z) * PISTE_CELL - room) / PISTE_CELL));
      }
  }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) {
          const by = b * w + a;
          // Numbers from two runs, or from both arms of a tight bend, can't be blended.
          if (owner[by] !== owner[at] || Math.abs(data[by * 4] - data[at * 4]) > PISTE_CELL * 4) clear[at] = 0;
        }
      data[at * 4 + 2] *= clear[at];
      data[at * 4 + 3] *= clear[at];
    }
  return { data, width: w, height: h };
}
