// A log of one's day on the snow: runs, lifts, distance, metres down, top speed and the line taken. It is kept in this browser only.
const SPACING = 10; // metres between points of the line
const MOST = 12000; // points kept. After that every other one goes, here and from then on.
const LEAPS = 40; // metres between two pictures that only going back to a start can explain
const COUNTS = 150; // metres after which a run counts as skied
const BOARDED = 30; // and a lift as taken
const KEEPS = 400; // runs and lifts listed at most
const SITTING = 36e5; // milliseconds without a move after which a new date is a new day
const WAVERS = 1; // metres the ground may rise and fall without counting

const empty = (date) => ({ date, runs: [], lifts: [], lines: [], distance: 0, down: 0, top: 0, spacing: SPACING });
/** Today, where the skier is, as 2027-02-10. */
export const dateOf = (now) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const good = (v, most) => Number.isFinite(v) && v >= 0 && v < most;
const text = (v) => typeof v === 'string' && v.length < 200;

/** A day as it was stored, or null if that can't be trusted. */
export function readDay(stored) {
  try {
    const d = JSON.parse(stored);
    const fine = /^\d{4}-\d\d-\d\d$/.test(d.date) && good(d.distance, 1e7) && good(d.down, 1e6) && good(d.top, 200) && good(d.spacing, 1e5) && d.spacing >= SPACING
      && Array.isArray(d.runs) && d.runs.length <= KEEPS && d.runs.every((r) => text(r.name) && ['green', 'blue', 'black', ''].includes(r.colour) && good(r.long, 1e6) && good(r.down, 1e5) && good(r.top, 200))
      && Array.isArray(d.lifts) && d.lifts.length <= KEEPS && d.lifts.every(text)
      && Array.isArray(d.lines) && d.lines.every((l) => Array.isArray(l.points) && l.points.length % 2 === 0 && l.points.every((v) => Number.isFinite(v) && Math.abs(v) < 1e5))
      && d.lines.reduce((n, l) => n + l.points.length / 2, 0) <= MOST * 1.1;
    const { date, runs, lifts, distance, down, top, spacing } = d;
    return fine ? { date, runs, lifts, distance, down, top, spacing, lines: d.lines.map((l) => ({ lift: Boolean(l.lift), points: l.points })) } : null;
  } catch {
    return null;
  }
}

const some = (day) => Boolean(day && (day.runs.length || day.lifts.length));

export class DayLog {
  /** stored: what toString() gave before, if anything. */
  constructor(stored) {
    this.read(stored);
  }

  read(stored) {
    this.day = readDay(stored);
    this.before = null; // the last day before this one
    try {
      this.before = readDay(JSON.stringify(JSON.parse(stored)?.before ?? null));
    } catch {
      // then there is none
    }
    this.moved = -Infinity;
    this.rest();
  }

  toString() {
    return JSON.stringify({ ...this.day, before: this.before });
  }

  /** The days with something in them, the latest first. */
  get days() {
    return [this.day, this.before].filter(some);
  }

  /** Forget one day, or all. */
  clear(day = null) {
    if (!day || day === this.day) {
      this.day = null;
      this.rest();
    }
    if (!day || day === this.before) this.before = null;
  }

  /** Whatever comes next starts somewhere else. */
  rest() {
    this.last = this.line = this.going = null;
    this.broken = false;
  }

  /** The same run may go on, but from where is not known yet: no line to there. */
  lift() {
    this.broken = true;
  }

  /**
   * Call once a picture while on the move. at: x, z, the ground's height y, speed in metres per second, and either
   * lift, its name, or run, {name, colour}. date: from dateOf(). now: milliseconds.
   */
  follow({ x, z, y, speed, lift = null, run = null }, date, now = 0) {
    // Skiing on past midnight is still the same day.
    const sitting = now - this.moved < SITTING;
    this.moved = now;
    if (!this.day || (this.day.date !== date && !sitting)) {
      if (some(this.day)) this.before = this.day;
      this.day = empty(date); // the first move of a new day
      this.rest();
    }
    const { day, last } = this;
    const name = (lift ?? run.name).slice(0, 150);
    const step = last ? Math.hypot(x - last.x, z - last.z) : 0;
    const goesOn = last && last.name === name && last.lift === Boolean(lift);
    if (!goesOn || step > LEAPS || this.broken) {
      // Moved further down the same run by hand: still the same go at it.
      const same = goesOn && (lift ? this.broken : y < last.y + WAVERS);
      this.broken = false;
      this.last = { x, z, y, name, lift: Boolean(lift), high: y };
      this.line = null;
      if (!same) this.going = { name, colour: run?.colour ?? '', long: 0, down: 0, top: 0, entry: null };
      this.mark(x, z, Boolean(lift));
      return;
    }
    if (!step) return;
    Object.assign(last, { x, z, y });
    const { going } = this;
    going.long += step;
    this.mark(x, z, Boolean(lift));
    if (lift) {
      if (!going.entry && going.long > BOARDED && day.lifts.length < KEEPS) day.lifts.push((going.entry = name));
      return;
    }
    const fell = last.high - y;
    if (fell < 0 || fell > WAVERS) last.high = y;
    const down = fell > WAVERS ? fell : 0;
    day.distance += step;
    day.down += down;
    day.top = Math.max(day.top, speed);
    going.down += down;
    going.top = Math.max(going.top, speed);
    if (!going.entry && going.long > COUNTS && day.runs.length < KEEPS) day.runs.push((going.entry = { name, colour: going.colour }));
    if (going.entry) Object.assign(going.entry, { long: going.long, down: going.down, top: going.top });
  }

  /** Put a point on the line, if the last is far enough back. */
  mark(x, z, lift) {
    const { day } = this;
    const put = (line) => line.points.push(Math.round(x), Math.round(z));
    if (!this.line) {
      this.line = { lift, points: [] };
      put(this.line);
      return; // a line of one point isn't worth keeping yet
    }
    const { points } = this.line;
    if (Math.hypot(x - points.at(-2), z - points.at(-1)) < day.spacing) return;
    put(this.line);
    if (points.length === 4) day.lines.push(this.line);
    if (day.lines.reduce((n, l) => n + l.points.length / 2, 0) > MOST) this.thin();
  }

  thin() {
    const { day } = this;
    day.spacing *= 2;
    for (const line of day.lines) line.points = line.points.filter((_, i) => i % 4 < 2 || i >= line.points.length - 2);
  }
}

/** Runs as listed: each name once, with how often, how far and how fast. */
export function summed(runs) {
  const list = new Map();
  for (const { name, colour, long, down, top } of runs) {
    const r = list.get(name) ?? { name, colour, times: 0, long: 0, down: 0, top: 0 };
    list.set(name, { ...r, times: r.times + 1, long: r.long + long, down: r.down + down, top: Math.max(r.top, top) });
  }
  return [...list.values()];
}
