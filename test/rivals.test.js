import assert from 'node:assert/strict';
import test from 'node:test';
import { setCourse } from '../src/gates.js';
import { dice, pace, targets } from '../src/medals.js';
import { LEVELS, RIVALS, Rivals } from '../src/rivals.js';

const line = Array.from({ length: 801 }, (_, i) => [0, i]);
const hill = (x, z) => 500 - z * 0.2;
const packed = () => ({ deep: 0, ice: 0 });
const mountain = { heightAt: hill, touching: () => [], inset: () => 1e6, snowAt: packed };
const gates = setCourse(line, 1, hill, () => true);
const far = { x: 900, z: 0, y: 0 };

/** Run a race to its end, or for so many seconds. */
function run(rivals, rider = far, seconds = 300) {
  for (let t = 0; t < seconds && rivals.people.some((p) => p.done === null && !p.out); t += 1 / 60) rivals.step(1 / 60, rider);
  return rivals.people;
}

test('they line up apart, and all reach the finish at different times, about as fast as the medals', () => {
  const rivals = new Rivals(gates, line, mountain, () => true, 'medium', dice(5));
  assert.equal(rivals.people.length, RIVALS);
  for (const a of rivals.people) for (const b of rivals.people) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2);
  const times = run(rivals).map((p) => p.done + p.pilot.race.missed * 3);
  const [gold, , bronze] = targets(pace(gates, line, hill, packed)).map((a) => a.time);
  assert.ok(Math.min(...times) > gold * 0.8 && Math.max(...times) < bronze * 1.6, `${times} ${gold} ${bronze}`);
  assert.equal(new Set(times.map((t) => t.toFixed(1))).size, RIVALS);
});

test('a narrow start has room for fewer', () => {
  const rivals = new Rivals(gates, line, mountain, (x) => Math.abs(x) < 3.4, 'medium', dice(5));
  assert.ok(rivals.people.length > 0 && rivals.people.length < RIVALS + 1);
  assert.equal(new Rivals(gates, line, mountain, () => false, 'medium', dice(5)).people.length, 0);
});

test('your place counts those ahead, and penalties move it', () => {
  const rivals = new Rivals(gates, line, mountain, () => true, 'medium', dice(5));
  const race = { gates, next: 0, missed: 0 };
  run(rivals, far, 15);
  assert.equal(rivals.place(race, { x: 0, z: -20 }), RIVALS + 1, 'left behind at the start');
  assert.equal(rivals.place({ gates, next: gates.length - 1, missed: 0 }, { x: 0, z: 760 }), 1, 'nearly there');
  run(rivals);
  const last = Math.max(...rivals.people.map((p) => p.done + p.pilot.race.missed * 3));
  rivals.clock = Math.min(...rivals.people.map((p) => p.done)) - 1;
  rivals.finish(0);
  assert.equal(rivals.place(race, far), 1);
  rivals.finish(100);
  assert.ok(rivals.mine > last && rivals.place(race, far) === RIVALS + 1);
});

test('one who falls among the trees walks back to the run', () => {
  const trees = (x) => Math.abs(x) < 9;
  const rivals = new Rivals(gates, line, mountain, trees, 'medium', dice(5));
  const [p] = rivals.people;
  run(rivals, far, 10);
  p.skier.start(14, p.skier.z, 0, 0);
  // Shut in: every way is blocked until they are back.
  p.skier.touching = (x) => (Math.abs(x) > 9.5 ? [{ nx: 0, nz: 0, deep: 0 }] : []);
  run(rivals);
  assert.ok(p.done !== null && !p.out);
});

test('they are drawn as people are, some on boards, and gone once they have finished', () => {
  const rivals = new Rivals(gates, line, mountain, () => true, 'medium', dice(5));
  run(rivals, far, 5);
  const bodies = rivals.bodies(hill, 1 / 60);
  assert.equal(bodies.length, RIVALS);
  assert.ok(bodies.some((b) => b.board) && bodies.some((b) => !b.board));
  for (const { body } of bodies) for (const list of Object.values(body)) assert.ok(list.length === 4 && list.every(Number.isFinite));
  run(rivals);
  for (let t = 0; t < 20; t += 1 / 60) rivals.step(1 / 60, far);
  assert.equal(rivals.bodies(hill, 1 / 60).length, 0);
});

test('they keep to their own lanes at the start, and the middle is left free', () => {
  const rivals = new Rivals(gates, line, mountain, () => true, 'medium', dice(5));
  for (let t = 0; t < 30 && rivals.people.some((p) => p.pilot.race.state === 'ready'); t += 1 / 60) {
    rivals.step(1 / 60, far);
    for (const p of rivals.people) if (p.pilot.race.state === 'ready') assert.ok(Math.abs(p.x) > 1.2, `${p.who.name} is ${p.x} m from the middle`);
  }
  assert.ok(rivals.people.every((p) => p.pilot.race.state !== 'ready'), 'all of them start');
});

test('harder racers are quicker, and the results are in order', () => {
  const took = Object.keys(LEVELS).map((level) => {
    const rivals = new Rivals(gates, line, mountain, () => true, level, dice(5));
    run(rivals);
    const all = rivals.standings({ gates, next: 0, missed: 0, state: 'ready' }, { x: 0, z: 0 });
    assert.equal(all.at(-1).i, -1, 'you have not set off');
    assert.equal(new Set(all.map((p) => p.name)).size, RIVALS + 1);
    return all.slice(0, -1).reduce((sum, p) => sum + p.time, 0) / RIVALS;
  });
  assert.ok(took[0] > took[1] * 1.05 && took[1] > took[2] * 1.02, took.join());
});
