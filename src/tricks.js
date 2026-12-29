// What a jump was worth: time in the air, spins and grabs, and how cleanly it was landed. The points are invented.
const SPINS = [0, 120, 340, 640, 1000, 1500]; // points for each half turn
const [AIR, GRAB] = [100, 200]; // points for each second in the air, and for each second of holding a grab
const CLEAN = 0.3; // radians off straight that still counts as clean
const ROUGH = 0.55; // and from which it counts as rough
const AGAIN = 0.5; // share of the points for a trick already done on this run
const GRABBED = 0.15; // seconds; shorter than this isn't a grab

/** A landing from FreeSki, {time, turned, held, askew}, as {name, points, how}. fell: whether they stayed up. seen: names of the tricks done so far. */
export function judge({ time, turned, held, askew }, fell, seen = new Set()) {
  const half = Math.min(SPINS.length - 1, Math.round(Math.abs(turned) / Math.PI));
  const grab = held > GRABBED;
  const name = [half ? `${half * 180}` : grab ? '' : 'Straight air', grab && (half ? 'with a grab' : 'Grab')].filter(Boolean).join(' ');
  if (fell) return { name, points: 0, how: 'fell' };
  const how = askew < CLEAN ? 'clean' : askew < ROUGH ? 'landed' : 'rough';
  const worth = (AIR * time + SPINS[half] + (grab ? GRAB * held : 0)) * { clean: 1.2, landed: 1, rough: 0.6 }[how] * (seen.has(name) ? AGAIN : 1);
  return { name, points: Math.round(worth / 10) * 10, how };
}

/** Adds up one run's tricks. */
export class Tally {
  total = 0;
  count = 0;
  seen = new Set();

  /** Returns what to say about it. */
  add(landed, fell) {
    const trick = judge(landed, fell, this.seen);
    this.count++;
    if (fell) return { ...trick, says: `${trick.name}, but not landed. No points.` };
    const again = this.seen.has(trick.name);
    this.seen.add(trick.name);
    this.total += trick.points;
    return { ...trick, says: `${trick.how === 'clean' ? `${trick.name}, landed clean` : trick.how === 'rough' ? `${trick.name}, a rough landing` : trick.name}: ${trick.points} points${again ? ', half as you had done it already' : ''}` };
  }
}
