// Medals for the timed gates, and the course of the day. Nobody made up the times to beat: an automatic skier races each
// course on the same slope and snow as anyone else, and the medals are set by how long it takes.
import { FreeSki, GEAR } from './free.js';
import { Race } from './gates.js';
import { wrap } from './path.js';

export const MEDALS = [['gold', 1.04], ['silver', 1.18], ['bronze', 1.4]]; // best first, each with its share of the automatic skier's time
// Metres per second squared it trusts its edges with, and seconds it turns downhill to get past a bank it is stuck on.
// The later ones are for when those before never get it down.
const TRIES = [[4, 2], [6, 2], [9, 2], [9, 1], [6, 1], [9, 0.6], [6, 0.6], [4, 1]];
const BRAKES = 3.5; // and its brakes
const CLOSE = 1.2; // metres it keeps from the inside pole of a gate
const FAR = 45; // metres to a gate beyond which it follows the run instead
const AHEAD = 28; // metres along the run it looks then
const [FEELS, STEPS] = [1.6, 1.5]; // seconds ahead it looks for trees, and metres from one look to the next
const LONGEST = 420; // seconds before it gives up
const STEP = 1 / 60;

/** Seconds the automatic skier takes for a course down a line of points, penalties and all, or null when it never gets down. gear: from GEAR. */
export function pace(course, line, heightAt, snowAt, gear = GEAR.skis) {
  if (course.length < 3) return null;
  for (const [holds, round] of TRIES) {
    const took = ski(course, line, heightAt, snowAt, holds, round, gear);
    if (took) return took;
  }
  return null;
}

/** Steers a skier down a course by itself. */
export class Pilot {
  along = 0; // which point of the line it is beside
  stuck = 0; // seconds spent against a bank
  detour = 2; // seconds it turns downhill to get past one
  round = 0; // seconds left of turning downhill to get past it

  /** skier: a FreeSki. line: the middle of the run. holds: metres per second squared it trusts its edges with. close: metres it keeps from the inside pole of a gate. clear(x, z): whether a spot is free, to steer round what isn't. */
  constructor(skier, course, line, holds, close = CLOSE, clear = null) {
    Object.assign(this, { skier, line, holds, clear, race: new Race(course) });
    // The way through each gate that turns least: near the pole on the side the others are.
    this.aims = course.map((g) => {
      const across = g.side * Math.max(0, g.half - close);
      return { x: g.x + g.dz * across, z: g.z - g.dx * across };
    });
  }

  /** The heading nearest the one wanted that has nothing in the way. */
  clearWay(toward, far) {
    const { skier, clear } = this;
    const reach = Math.min(far, 6 + skier.speed * FEELS);
    let [best, longest] = [toward, -1];
    for (const aside of [0, 0.12, -0.12, 0.26, -0.26, 0.45, -0.45, 0.7, -0.7, 1, -1]) {
      const [dx, dz] = [Math.sin(toward + aside), -Math.cos(toward + aside)];
      let gone = STEPS;
      while (gone < reach && clear(skier.x + dx * gone, skier.z + dz * gone)) gone += STEPS;
      if (gone >= reach) return toward + aside;
      if (gone > longest) [best, longest] = [toward + aside, gone];
    }
    return best;
  }

  /** What to do now: {steer, brake, push}, as FreeSki.step() takes them, and the speed it would go no faster than. */
  think(dt) {
    const { skier, line, race, aims, holds } = this;
    const beside = (k) => (line[k][0] - skier.x) ** 2 + (line[k][1] - skier.z) ** 2;
    let { along } = this;
    const [gate, after] = [aims[race.next], aims[race.next + 1]];
    const [x, z] = [gate.x - skier.x, gate.z - skier.z];
    const far = Math.max(1, Math.hypot(x, z));
    this.stuck = skier.speed < 1 ? this.stuck + dt : 0;
    if (this.stuck > 1) [this.stuck, this.round] = [0, this.detour];
    this.round -= dt;
    while (along + 1 < line.length && (beside(along + 1) <= beside(along) || beside(Math.min(line.length - 1, along + 12)) < beside(along))) along++;
    this.along = along;
    let toward = Math.atan2(x, -z);
    if (far > FAR) {
      let k = along;
      for (let gone = 0; k + 1 < line.length && gone < AHEAD; k++) gone += Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
      toward = Math.atan2(line[k][0] - skier.x, -(line[k][1] - skier.z));
    }
    if (this.clear) toward = this.clearWay(toward, far);
    const off = wrap((this.round > 0 ? skier.rise() : toward) - (skier.speed > 2 ? skier.going : skier.heading));
    let most = Math.sqrt((holds * far) / (2 * Math.max(0.02, Math.abs(Math.sin(off)))));
    if (after) {
      const [ax, az] = [after.x - gate.x, after.z - gate.z];
      const turn = Math.abs(wrap(Math.atan2(ax, -az) - Math.atan2(x, -z)));
      const there = Math.sqrt((holds * Math.hypot(ax, az)) / (2 * Math.max(0.02, Math.sin(Math.min(Math.PI / 2, turn)))));
      most = Math.min(most, Math.sqrt(there * there + 2 * BRAKES * far));
    }
    return { steer: Math.max(-1, Math.min(1, off * 5)), brake: skier.speed > most ? 1 : 0, push: skier.speed < most - 2, most };
  }
}

function ski(course, line, heightAt, snowAt, holds, detour, gear) {
  const skier = Object.assign(new FreeSki(heightAt, () => [], () => 1e6, snowAt), { gear });
  const pilot = Object.assign(new Pilot(skier, course, line, holds), { detour });
  const { race } = pilot;
  const [start] = course;
  skier.start(start.x - start.dx * 20, start.z - start.dz * 20, Math.atan2(start.dx, -start.dz), 3);
  for (let t = 0; t < LONGEST && race.state !== 'finished'; t += STEP) {
    const [fromX, fromZ] = [skier.x, skier.z];
    skier.step(STEP, pilot.think(STEP));
    race.step(STEP, fromX, fromZ, skier.x, skier.z);
  }
  return race.state === 'finished' ? race.total : null;
}

/** The time to beat for each medal, in whole seconds, best first: [{medal, time}]. */
export const targets = (seconds) => (seconds ? MEDALS.map(([medal, share]) => ({ medal, time: Math.ceil(seconds * share) })) : []);

/** The medal a time earns, or null. A time as shown on the clock counts, so 1:20.0 beats a target of 1:20. */
export const medalFor = (time, aims) => aims.find((a) => Math.floor(time * 10 + 1e-6) <= a.time * 10)?.medal ?? null;

/** Numbers 0 to 1 that follow from a whole number, the same on every machine. */
export function dice(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The course for the date on one's own calendar: {key, names, vary}. names: runs in the order to try them, as some
 * have no room for gates. Every run comes first once in each round; one without room gives its day to one half a round away. vary: for setCourse.
 */
export function courseOfTheDay(date, runs) {
  const day = Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5);
  const round = Math.floor(day / runs.length);
  const names = runs.map((r) => r.name).sort();
  const pick = dice(round);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(pick() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const today = day - round * runs.length;
  // From half a round away, or the same run would have two days in a row.
  const half = today + Math.floor(names.length / 2);
  const others = names.map((_, i) => names[(half + i) % names.length]).filter((name) => name !== names[today]);
  const throwOf = dice(day * 7919);
  const vary = { side: throwOf() < 0.5 ? -1 : 1, apart: 0.85 + throwOf() * 0.4, down: Math.floor(throwOf() * 20) };
  return { key: `day ${new Date(day * 864e5).toISOString().slice(0, 10)}`, names: [names[today], ...others], vary };
}

/** Best times without those of days gone by, which nobody can race again. */
export const withoutOldDays = (kept, today) => Object.fromEntries(Object.entries(kept).filter(([name]) => !name.startsWith('day ') || name.startsWith(today)));
