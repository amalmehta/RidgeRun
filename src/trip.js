// A trip from one place on the mountain to another, by the mapped lifts and runs, on nothing harder than one wants. It knows only
// what is mapped: not what is open today, nor what the snow is like.
import { curveThrough, resample } from './path.js';
import { DIFFICULTY, INSIDE } from './runs.js';

export const LIMITS = ['green', 'blue', 'black']; // from the easiest
const EVERY = 12; // metres between the places on a run where one can cross to another
const CROSSES = 45; // metres over the snow from one run to the next, at most
const TO_A_LIFT = 110; // metres between a run and the bottom of a lift
const BEYOND = 330; // metres between them where the run goes on past the edge of the detailed snow, and from the top of a lift to a run
const RISES = 2; // metres one can carry one's speed up
const [SKIS, RIDES, BOARDS] = [11, 5, 90]; // metres a second on snow and on a lift, and seconds to get on one: only for choosing between routes
const CHANGES = 45; // seconds it must save to be worth changing runs, and as many again for a sharp turn
const SHORTEST = 100; // metres; anything shorter between two lifts is walked
const LEVEL = 0.02; // and so is anything flatter than this
const HERE = 15; // metres round a spot within which one may start or finish on any of the runs there
const ASTRAY = 120; // metres short of a spot that still counts as getting there
const PASSING = 60; // metres on a run too short to speak of it

/** Everywhere on the mountain that lifts and runs lead. trails, lifts: as listed. inset(x, z): metres in from the edge of the detailed snow. */
export function joinUp(trails, lifts, inset, heightAt) {
  const places = []; // { x, z, y, colour, run, way, on: [[place, seconds, lift]] }
  const mapped = [...trails.runs.filter((r) => r.name !== 'Ridge Run'), { name: 'Ridge Run', level: 'intermediate', line: trails.ridgeRun }];
  const runs = [];
  for (const { name, level, line } of mapped) {
    if (!DIFFICULTY[level] || line.length < 2) continue; // how hard it is isn't known
    const { points } = resample(curveThrough(line), EVERY);
    if (heightAt(...points[0]) < heightAt(...points.at(-1))) points.reverse();
    let last = null;
    points.forEach(([x, z], i) => {
      if (inset(x, z) < INSIDE) {
        if (last) last.cut = true;
        return void (last = null);
      }
      const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const place = { x, z, y: heightAt(x, z), colour: DIFFICULTY[level], run: name, line: runs.length, way: [(b[0] - a[0]) / long, (b[1] - a[1]) / long], on: [] };
      if (last) last.on.push([place, Math.hypot(x - last.x, z - last.z) / SKIS]);
      places.push((last = place));
    });
    runs.push(name);
  }
  const cells = new Map();
  const cell = (x, z) => `${Math.floor(x / BEYOND)} ${Math.floor(z / BEYOND)}`;
  for (const p of places) cells.set(cell(p.x, p.z), [...(cells.get(cell(p.x, p.z)) ?? []), p]);
  const near = ({ x, z }, reach) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(cell(x + i * BEYOND, z + j * BEYOND)) ?? [])).map((p) => [p, Math.hypot(p.x - x, p.z - z)]).filter(([, away]) => away < reach);
  for (const p of [...places])
    for (const [q, away] of near(p, CROSSES)) {
      if (q.line === p.line || q.y > p.y + RISES) continue;
      const turns = ({ way }) => (away < 3 ? 0 : 1 - (way[0] * (q.x - p.x) + way[1] * (q.z - p.z)) / away);
      p.on.push([q, away / SKIS + CHANGES * (1 + turns(p) + turns(q))]);
    }
  for (const lift of lifts) {
    const [bottom, top] = lift.ends.map(([x, z]) => ({ x, z, y: heightAt(x, z), colour: 'green', run: null, on: [] }));
    const long = Math.hypot(top.x - bottom.x, top.z - bottom.z);
    bottom.on.push([top, long / RIDES + BOARDS, { name: lift.name, length: long }]);
    for (const [p, away] of near(bottom, BEYOND)) if ((away < TO_A_LIFT || p.cut) && bottom.y < p.y + RISES) p.on.push([bottom, away / 2]);
    for (const [p, away] of near(top, BEYOND)) if (p.y < top.y + RISES) top.on.push([p, away / 2]);
    places.push(bottom, top);
  }
  return places;
}

const allows = (limit, { colour }) => LIMITS.indexOf(colour) <= LIMITS.indexOf(limit);

/** Spots to choose from by name, { name, at: [x, z] }: both ends of each lift and of each run. runs: from listRuns(). */
export const spotsOf = (lifts, runs) => [
  ...lifts.flatMap(({ name, ends: [bottom, top] }) => [{ name: `Top of ${name}`, at: top }, { name: `Bottom of ${name}`, at: bottom }]),
  ...runs.flatMap(({ name, line }) => [{ name: `Top of ${name}`, at: line[0] }, { name: `Bottom of ${name}`, at: line.at(-1) }]),
];

/** The place on the mountain nearest a spot that runs no harder than `limit`, or lifts, lead to. */
export function placeNear(places, [x, z], limit) {
  let [found, closest] = [null, Infinity];
  for (const p of places) {
    const away = Math.hypot(p.x - x, p.z - z);
    if (away < closest && allows(limit, p)) [found, closest] = [p, away];
  }
  return found;
}

/** The quickest way from a place to near a spot on runs no harder than `limit`, as the places and lifts passed, or null. */
function search(places, from, [x, z], limit) {
  const starts = places.filter((p) => allows(limit, p) && Math.hypot(p.x - from.x, p.z - from.z) < HERE);
  const best = new Map(starts.map((p) => [p, { cost: 0 }]));
  const done = new Set();
  // A heap, soonest first.
  const heap = starts.map((p) => [0, p]);
  const swap = (i, j) => ([heap[i], heap[j]] = [heap[j], heap[i]]);
  const pop = () => {
    swap(0, heap.length - 1);
    const out = heap.pop();
    for (let i = 0; ;) {
      const [a, b] = [2 * i + 1, 2 * i + 2];
      const least = [i, a, b].filter((k) => k < heap.length).reduce((m, k) => (heap[k][0] < heap[m][0] ? k : m), i);
      if (least === i) return out;
      swap(i, least);
      i = least;
    }
  };
  while (heap.length) {
    const [cost, here] = pop();
    if (done.has(here)) continue;
    done.add(here);
    for (const [next, seconds, lift] of here.on) {
      if (!allows(limit, next) || !(cost + seconds < (best.get(next)?.cost ?? Infinity))) continue;
      best.set(next, { cost: cost + seconds, before: here, lift });
      heap.push([cost + seconds, next]);
      for (let i = heap.length - 1; i && heap[i][0] < heap[(i - 1) >> 1][0]; i = (i - 1) >> 1) swap(i, (i - 1) >> 1);
    }
  }
  // As near as one can get to the spot. Of the runs there, the one that is soonest reached.
  const off = (p) => Math.hypot(p.x - x, p.z - z);
  let closest = Infinity;
  for (const p of done) closest = Math.min(closest, off(p));
  if (closest > off(placeNear(places, [x, z], limit)) + ASTRAY) return null;
  let end = null;
  for (const p of done) if (off(p) < closest + HERE && !(best.get(p).cost >= best.get(end)?.cost)) end = p;
  const way = [];
  for (let p = end; p; p = best.get(p).before) way.unshift({ place: p, lift: best.get(p).lift });
  return way;
}

/**
 * A trip between two spots, each [x, z], or null when none is mapped. from, to: the places it really starts and ends. parts:
 * in order, { lift, length } or { points, length, drop, runs: [{ name, colour }] }. Pieces too short to ski are left out.
 */
export function planTrip(places, start, finish, limit) {
  const from = placeNear(places, start, limit);
  const way = from && search(places, from, finish, limit);
  if (!way) return null;
  const parts = [];
  let skied = [];
  const ski = () => {
    const spots = skied;
    skied = [];
    if (spots.length < 3) return;
    // Every other place, so that where runs meet they flow into one another.
    const points = spots.filter((_, i) => i % 2 === 0 && i < spots.length - 2).concat(spots.at(-1)).map(({ x, z }) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
    const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
    const drop = spots[0].y - spots.at(-1).y;
    if (length < SHORTEST || drop < length * LEVEL) return;
    const runs = [];
    for (const { run: name, colour } of spots) {
      if (runs.at(-1)?.name !== name || runs.at(-1).colour !== colour) runs.push({ name, colour, long: 0 });
      runs.at(-1).long += EVERY;
    }
    const told = runs.filter((r) => r.long >= PASSING);
    parts.push({ points, length, drop, runs: (told.length ? told : runs).map(({ name, colour }) => ({ name, colour })) });
  };
  for (const { place, lift } of way) {
    if (lift) {
      ski();
      parts.push({ lift: lift.name, length: lift.length });
    }
    if (place.run !== null) skied.push(place); // the way over to a lift, or from it, may leave the detailed snow or climb, so it isn't skied
  }
  ski();
  return parts.length ? { from: way[0].place, to: way.at(-1).place, parts } : null;
}

const joined = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]);
/** The runs of one part in words. Those without a name are only spoken of where there is no other. */
const runsIn = ({ runs }) => joined([...new Set(runs.map((r) => r.name).filter(Boolean))]) ?? `a ${runs[0].colour} run without a name`;
/** The whole trip in words. */
export function tell(parts) {
  const words = parts.map((p) => (p.lift ? `${p.lift} up` : runsIn(p))).join(', then ');
  return `${words[0].toUpperCase()}${words.slice(1)}.`;
}
