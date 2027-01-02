import assert from 'node:assert/strict';
import test from 'node:test';
import { Column, Marks } from '../src/marks.js';

const column = () => ({ rows: new Map(), begin() {}, put(i, v) { this.rows.set(i, [...v]); } });
function marks() {
  const m = new Marks(2, () => 0);
  Object.assign(m, { from: column(), to: column(), how: column(), when: column(), start: column(), thrown: column(), gear: {} });
  return m;
}
const eye = { x: 0, y: 1.7, z: 0 };
/** Skis north for a while from z = 0, and says how it left the snow. */
const ski = (m, more, seconds = 2, z0 = 0) => {
  for (let k = 0; k < seconds * 60; k++) m.step(1 / 60, eye, [], { x: 0, z: z0 - k / 6, heading: 0, speed: 10, edge: 0, skid: 0, air: 0, ...more });
  return m;
};

test('a track is laid in one unbroken line', () => {
  const m = ski(marks(), {});
  const [from, to] = [[...m.from.rows.values()], [...m.to.rows.values()]];
  assert.ok(from.length > 10);
  for (let i = 1; i < from.length; i++) assert.deepEqual(from[i], to[i - 1]);
});

test('no track is laid in the air, or across a jump to somewhere else', () => {
  assert.equal(ski(marks(), { air: 0.5 }).from.rows.size, 0);
  const m = ski(ski(marks(), {}), {}, 2, 500);
  for (const [i, a] of m.from.rows) assert.ok(Math.hypot(a[0] - m.to.rows.get(i)[0], a[1] - m.to.rows.get(i)[1]) < 3);
});

test('standing still, paused or turning on the spot, leaves the snow alone', () => {
  const m = ski(marks(), { speed: 0, edge: 1 });
  assert.equal(m.from.rows.size + m.thrown.rows.size, 0);
});

test('a hard turn throws more snow than gliding, and mostly to the outside', () => {
  const [glide, turn] = [ski(marks(), {}), ski(marks(), { edge: 1 })];
  assert.ok(turn.thrown.rows.size > 3 * glide.thrown.rows.size);
  for (const [x] of turn.thrown.rows.values()) assert.ok(x < 0); // turning right, heading north: out to the west
});

test('with nobody riding, no skis are shown', () => {
  const m = marks();
  m.step(1 / 60, eye, [], null);
  assert.equal(m.gear.visible, false);
});

test('braking scrapes the snow, powder leaves its depth, and a race starts on clean snow', () => {
  const how = (m) => [...m.how.rows.values()].at(-1);
  assert.equal(how(ski(marks(), {}))[3], 0);
  assert.ok(how(ski(marks(), { brake: 1 }))[3] > 0.6);
  const sunk = (how) => [...ski(marks(), how).from.rows.values()].at(-1)[3];
  assert.ok(Math.abs(sunk({ deep: 0.8, set: 1 }) - 0.8) < 1e-9);
  assert.ok(sunk({ deep: 0.8 }) < 0.6 && sunk({ deep: 0.8 }) > 0.5, 'less where no turn presses it down');
  const m = ski(marks(), {});
  m.when = new Column(8, 1);
  const { array, updateRanges } = m.when.attribute;
  array.fill(5);
  m.groom();
  assert.ok(array.every((v) => v === 0) && !m.trails[2].last);
  assert.deepEqual(updateRanges, [{ start: 0, count: 8 }]);
});

test('tracks laid before the first picture are all still waiting to be sent', () => {
  const column = new Column(1000, 4);
  const waits = (i) => column.attribute.updateRanges.some(({ start, count }) => start <= i * 4 && start + count >= i * 4 + 4);
  for (let i = 0; i < 700; i++) {
    column.begin();
    column.put(i, [i, 0, 0, 1]);
    assert.ok(column.attribute.updateRanges.length < 220); // without the list growing for ever
  }
  for (let i = 0; i < 700; i++) assert.ok(waits(i), `piece ${i}`);
});
