// The ghost: your best go at a course, kept in this browser and skied again beside you.
import { blur, wrap } from './path.js';

const STORE = 'ridge-run-ghosts';
export const EVERY = 0.2; // seconds between the places kept
export const LONGEST = 1200; // seconds; a slower go than this isn't kept
const MOST = 60; // courses remembered, the newest first to stay
const GRAVITY = 9.81;
const STRAY = 45; // metres a ghost may start or end from the course's own start and finish

/** Writes down one go: where the skier is each fifth of a second, from the starting line on. */
export class Tracer {
  trace = [];
  last = null;

  /** time: on the race clock. */
  add(time, x, z) {
    const { last, trace } = this;
    if (!last) trace.push([x, z]); // near enough to the line
    else while (trace.length * EVERY <= time && trace.length * EVERY <= LONGEST) {
      const f = time > last.time ? Math.max(0, (trace.length * EVERY - last.time) / (time - last.time)) : 1;
      trace.push([last.x + (x - last.x) * f, last.z + (z - last.z) * f]);
    }
    this.last = { time, x, z };
  }
}

/** Small enough to keep: steps in decimetres, each from where the last one really ended. */
export function pack({ total, splits, trace }) {
  const steps = [];
  let before = [0, 0];
  for (const p of trace) {
    const now = p.map((v) => Math.round(v * 10));
    steps.push(now[0] - before[0], now[1] - before[1]);
    before = now;
  }
  return { total: Math.round(total * 100) / 100, splits: splits.map((s) => Math.round(s * 100) / 100), steps };
}

/** Back from pack(), with the heading, speed and lean at each place. null for anything that isn't a ghost. */
export function unpack(kept) {
  const numbers = (list, least, most) => Array.isArray(list) && list.length >= least && list.length <= most && list.every(Number.isFinite);
  if (!kept || !Number.isFinite(kept.total) || !numbers(kept.splits, 2, 200) || !numbers(kept.steps, 20, (LONGEST / EVERY + 2) * 2) || kept.steps.length % 2) return null;
  const trace = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < kept.steps.length; i += 2) {
    x += kept.steps[i];
    z += kept.steps[i + 1];
    trace.push([x / 10, z / 10]);
  }
  const last = trace.length - 1;
  const [turned, speed] = [[], []];
  trace.forEach((_, i) => {
    const [i0, i1] = [Math.max(0, i - 1), Math.min(last, i + 1)];
    const [dx, dz] = [trace[i1][0] - trace[i0][0], trace[i1][1] - trace[i0][1]];
    const far = Math.hypot(dx, dz);
    speed.push(far / ((i1 - i0) * EVERY));
    const h = Math.atan2(dx, -dz);
    // Standing still, one goes on facing the same way.
    turned.push(i ? turned[i - 1] + (far > 0.3 ? wrap(h - turned[i - 1]) : 0) : h);
  });
  const heading = blur(turned, 1);
  const edge = blur(heading.map((_, i) => {
    const [i0, i1] = [Math.max(0, i - 1), Math.min(last, i + 1)];
    const pull = ((heading[i1] - heading[i0]) / ((i1 - i0) * EVERY)) * speed[i];
    return Math.max(-1, Math.min(1, pull / GRAVITY));
  }), 1);
  return { total: kept.total, splits: kept.splits, trace, heading, speed, edge };
}

/** Where the ghost is at a time on the race clock. It waits at the end. */
export function ghostAt({ trace, heading, speed, edge }, time, out = {}) {
  const u = Math.min(trace.length - 1.0001, Math.max(0, time / EVERY));
  const i = Math.floor(u);
  const mix = (a, b) => a + (b - a) * (u - i);
  out.x = mix(trace[i][0], trace[i + 1][0]);
  out.z = mix(trace[i][1], trace[i + 1][1]);
  out.heading = mix(heading[i], heading[i + 1]);
  out.speed = mix(speed[i], speed[i + 1]);
  out.edge = mix(edge[i], edge[i + 1]);
  return out;
}

/** "0.8 s ahead of your ghost", for the clock with penalties at a gate against the ghost's there. */
export function compare(mine, ghosts, whose = 'your ghost') {
  const by = Math.round((mine - ghosts) * 10) / 10;
  return by === 0 ? `level with ${whose}` : `${Math.abs(by).toFixed(1)} s ${by < 0 ? 'ahead of' : 'behind'} ${whose}`;
}

/** Whether a ghost was skied on this very course. */
export function fits(ghost, course) {
  const near = ([x, z], g) => Math.hypot(x - g.x, z - g.z) < STRAY;
  return Boolean(ghost && course.length && ghost.splits.length === course.length && near(ghost.trace[0], course[0]) && near(ghost.trace.at(-1), course.at(-1)));
}

/** Every ghost kept in this browser, by course. */
export class Ghosts {
  constructor(storage = () => globalThis.localStorage) {
    this.storage = storage;
    this.kept = {};
    try {
      const kept = JSON.parse(storage().getItem(STORE));
      if (kept && typeof kept === 'object' && !Array.isArray(kept)) this.kept = Object.fromEntries(Object.entries(kept).slice(-MOST));
    } catch {
      // Nothing kept, or storage is blocked.
    }
  }

  /** The ghost for a course, or null when there is none or the course has moved since. */
  of(name, course) {
    const ghost = Object.hasOwn(this.kept, name) ? unpack(this.kept[name]) : null;
    return fits(ghost, course) ? ghost : null;
  }

  /** A go too long to have been written down to its end isn't kept, and leaves what was there alone. */
  keep(name, run) {
    if ((run.trace.length - 1) * EVERY >= LONGEST) return;
    delete this.kept[name];
    this.kept = Object.fromEntries([...Object.entries(this.kept), [name, pack(run)]].slice(-MOST));
    try {
      this.storage().setItem(STORE, JSON.stringify(this.kept));
    } catch {
      // Blocked or full: the ghost still skis until the page is closed.
    }
  }

  forget() {
    this.kept = {};
    try {
      this.storage().removeItem(STORE);
    } catch {
      // Nothing was kept.
    }
  }
}
