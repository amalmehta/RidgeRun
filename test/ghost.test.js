import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Race } from '../src/gates.js';
import { Ghosts, Tracer, compare, ghostAt, pack, unpack } from '../src/ghost.js';

const course = [0, 100, 200, 300, 400].map((z) => ({ x: 0, z, dx: 0, dz: 1, half: 4, side: 0 }));
/** Someone skiing in wide curves at about 12 m/s, their place asked at uneven moments. */
const at = (t) => [Math.sin(t / 3) * 8, t * 12];
const go = (long = 34) => {
  const tracer = new Tracer();
  for (let t = 0.004, k = 0; t < long; t += [0.016, 0.017, 0.05, 0.3][k++ % 4]) tracer.add(t, ...at(t));
  return tracer.trace;
};
const run = (total = 40) => ({ total, splits: [0, 9, 18, 27, total], trace: go() });
const store = () => {
  const kept = {};
  return () => ({ getItem: (k) => kept[k] ?? null, setItem: (k, v) => (kept[k] = v), removeItem: (k) => delete kept[k] });
};

test('a ghost skis where its owner did, at the same time', () => {
  const ghost = unpack(JSON.parse(JSON.stringify(pack(run()))));
  for (let t = 0.3; t < 33; t += 0.13) {
    const [x, z] = at(t);
    const g = ghostAt(ghost, t);
    assert.ok(Math.hypot(g.x - x, g.z - z) < 0.35, `${Math.hypot(g.x - x, g.z - z)} m off at ${t} s`);
    assert.ok(g.speed > 10 && g.speed < 14);
    assert.ok(Math.abs(Math.sin(g.heading - Math.PI)) < 0.35, 'it faces the way it goes');
  }
  const [end, later] = [ghostAt(ghost, 34), ghostAt(ghost, 500)];
  assert.ok(Math.hypot(end.x - later.x, end.z - later.z) < 1, 'it waits at the end');
});

test('it leans into its turns', () => {
  const ghost = unpack(pack(run()));
  // x swings right, seen going south, as it falls: heading grows clockwise.
  const lean = [2, 7, 11.5, 16.5].map((t) => ghostAt(ghost, t).edge);
  assert.ok(lean.every((v) => Math.abs(v) <= 1) && lean.some((v) => v > 0.02) && lean.some((v) => v < -0.02), `${lean}`);
});

test('only a real ghost for the same course is brought back', () => {
  const storage = store();
  const ghosts = new Ghosts(storage);
  ghosts.keep('A, 3 gates', run());
  const again = new Ghosts(storage);
  assert.equal(again.of('A, 3 gates', course).total, 40);
  assert.equal(again.of('B, 3 gates', course), null);
  assert.equal(again.of('constructor', course), null);
  assert.equal(again.of('A, 3 gates', course.slice(1)), null, 'another number of gates');
  assert.equal(again.of('A, 3 gates', course.map((g) => ({ ...g, x: 200 }))), null, 'a course that has moved');
  again.forget();
  assert.equal(new Ghosts(storage).of('A, 3 gates', course), null);
  for (const bad of [null, 3, {}, { total: 1, splits: [0, 1], steps: 'x' }, { ...pack(run()), total: NaN }, { ...pack(run()), steps: [1, 2, null] }, { ...pack(run()), steps: pack(run()).steps.slice(1) }]) assert.equal(unpack(bad), null);
});

test('storage that is full, blocked or nonsense never stops the skiing', () => {
  const blocked = new Ghosts(() => {
    throw new Error('blocked');
  });
  blocked.keep('A', run());
  assert.ok(blocked.of('A', course), 'kept for as long as the page is open');
  blocked.forget();
  for (const text of ['', '[1]', '"x"', '{', 'null']) assert.equal(new Ghosts(() => ({ getItem: () => text })).of('A', course), null);
});

test('no more than thirty courses are kept, the oldest going first', () => {
  const ghosts = new Ghosts(store());
  for (let k = 0; k < 33; k++) ghosts.keep(`course ${k}`, run());
  assert.equal(Object.keys(ghosts.kept).length, 30);
  assert.ok(!ghosts.of('course 0', course) && ghosts.of('course 32', course));
});

test('the clock at each gate counts the penalties, gates skipped or not', () => {
  const race = new Race(course);
  let z = -1;
  const upTo = (to, x) => {
    while (z < to) {
      race.step(0.05, x, z, x, z + 0.5);
      z += 0.5;
    }
  };
  upTo(150, 0);
  upTo(250, 20); // past the third gate
  upTo(401, 0);
  assert.equal(race.state, 'finished');
  const wanted = [0, 10, 23, 33, 43];
  race.splits.forEach((s, i) => assert.ok(Math.abs(s - wanted[i]) < 0.06, `${race.splits}`));
  assert.equal(race.splits.length, course.length);
  assert.ok(Math.abs(race.splits.at(-1) - race.total) < 1e-6);
});

test('ahead and behind are said plainly', () => {
  assert.equal(compare(10, 11.24), '1.2 s ahead of your ghost');
  assert.equal(compare(12.5, 11.24), '1.3 s behind your ghost');
  assert.equal(compare(11.24, 11.26), 'level with your ghost');
});

test('a go too long to write down to its end is not kept, and does not push out a good one', () => {
  const ghosts = new Ghosts(() => ({ getItem: () => null, setItem() {} }));
  ghosts.keep('A', run());
  const before = ghosts.kept.A;
  const tracer = new Tracer();
  for (let t = 0; t <= 1300; t += 1) tracer.add(t, t, 0);
  ghosts.keep('A', { total: 1300, splits: [0, 600, 1300], trace: tracer.trace });
  assert.equal(ghosts.kept.A, before);
});
