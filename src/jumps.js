// The park: a line of jumps, boxes and rails beside Ridge Run. Where they stand suits the real slope: steady, even and
// clear of trees. The park itself is invented. Its snow is part of the heights, like the moguls, so the picture and the skis agree about it.
import { curveThrough, resample } from './path.js';

export const HOME = 'Ridge Run'; // the run they stand beside
const ENTRY = 1968; // metres down the run where one sets off for them
const ENTRY_ASIDE = 5; // and how far to the right of its middle, clear of a tree on the straight way
export const PUSH = 7; // metres per second one sets off at
// Metres down the run to each lip and to the right of its middle, clear of every run's gates and trees, then how tall the jump is and how long its ramp. A box or a rail has a low ramp that
// leads level onto it, then how long and wide it is, in metres.
const LINE = [
  [2030, 16, 1.5, 8], [2086, 16, 2.1, 10.5], [2146, 16, 2.7, 12.5], [2210, 16, 3.2, 14],
  [2257, 22, 0.5, 6, { long: 7, wide: 0.6 }], [2297, 21, 0.5, 6, { long: 11, wide: 0.12 }],
  [2370, 18, 1.5, 9], [2414, 17, 0.55, 6, { long: 9, wide: 0.6 }], [2449, 17, 2, 10],
];
const GAP = 0.3; // metres between a ramp's lip and what it leads onto
export const HALF = 2.9; // metres from a jump's middle to where its sides start to fall
export const EDGE = 1.8; // metres the sides take to fall
const BACK = 1.6; // metres the far side takes to drop
const RUN_OUT = [30, 12]; // metres kept clear past a jump's lip for landing, and past the end of a box or a rail

/** Where each part stands, from the run's line: {x, z (the middle of its lip), dx, dz (the way over it), tall, long, rail, if it leads onto one: {long, wide}}; and the way in. */
export function layJumps(line) {
  const { points, step } = resample(curveThrough(line), 1);
  const at = (s, aside) => {
    const k = Math.min(points.length - 1, Math.round(s / step));
    const [a, b] = [points[Math.max(0, k - 12)], points[Math.min(points.length - 1, k + 12)]];
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [dx, dz] = [(b[0] - a[0]) / far, (b[1] - a[1]) / far];
    return { x: points[k][0] - dz * aside, z: points[k][1] + dx * aside, dx, dz };
  };
  const jumps = LINE.map(([s, aside, tall, long, rail]) => ({ ...at(s, aside), tall, long, ...(rail && { rail }) }));
  // Each points at the next, so that landing one lines a skier up for another.
  jumps.forEach((j, i) => {
    const next = jumps[i + 1] ?? at(LINE[i][0] + 50, LINE[i][1]);
    const far = Math.hypot(next.x - j.x, next.z - j.z);
    Object.assign(j, { dx: (next.x - j.x) / far, dz: (next.z - j.z) / far });
  });
  const { x, z } = at(ENTRY, ENTRY_ASIDE);
  const heading = Math.atan2(jumps[0].x - x, -(jumps[0].z - z));
  return { jumps, entry: { x, z, heading, dx: Math.sin(heading), dz: -Math.cos(heading) } };
}

const ease = (t) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** How much snow a jump adds at a spot: a ramp that steepens to its lip, or levels off to it before a rail, then a drop. */
export function mound({ x, z, dx, dz, tall, long, rail }, px, pz) {
  const [along, across] = [(px - x) * dx + (pz - z) * dz, Math.abs((pz - z) * dx - (px - x) * dz)];
  if (along <= -long || along >= BACK || across >= HALF + EDGE) return 0;
  const up = along > 0 ? 1 - ease(along / BACK) : rail ? ease((along + long) / long) : ((along + long) / long) ** 2;
  return tall * up * (1 - ease((across - HALF) / EDGE));
}

/** Whether (x, z) is on a jump, on the way up to it, or where people land. */
export function inPark(jumps, x, z, room = 0) {
  return jumps.some((j) => {
    const along = (x - j.x) * j.dx + (z - j.z) * j.dz;
    return along > -j.long - 14 && along < (j.rail ? RUN_OUT[1] + j.rail.long : RUN_OUT[0]) && Math.abs((z - j.z) * j.dx - (x - j.x) * j.dz) < HALF + EDGE + room;
  });
}

/** The boxes and rails among them, standing on the snow: {x, z (where one gets on), dx, dz, long, wide, from (height of the top there), climb (metres it rises per metre)}. */
export function layRails(jumps, heightAt) {
  return jumps.filter((j) => j.rail).map(({ x, z, dx, dz, tall, rail: { long, wide } }) => {
    const [x0, z0] = [x + dx * GAP, z + dz * GAP];
    // Level with the lip, whose own snow it stands clear of, and as high over the snow at its far end.
    const from = heightAt(x, z);
    const to = heightAt(x0 + dx * long, z0 + dz * long) + tall;
    return { x: x0, z: z0, dx, dz, long, wide, from, climb: (to - from) / long };
  });
}

/** Build the jumps into the fine tier's heights. */
export function raiseJumps(near, jumps) {
  near.jumps = jumps;
  const { heights, width, height, cell } = near;
  for (const j of jumps) {
    const reach = Math.hypot(j.long, HALF + EDGE) + 1;
    const [u, v, r] = [(j.x - near.x) / cell, (j.z - near.z) / cell, reach / cell];
    for (let b = Math.max(0, Math.ceil(v - r)); b <= Math.min(height - 1, v + r); b++)
      for (let a = Math.max(0, Math.ceil(u - r)); a <= Math.min(width - 1, u + r); a++) heights[b * width + a] += mound(j, near.x + a * cell, near.z + b * cell);
  }
}
