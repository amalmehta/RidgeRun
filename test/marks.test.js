import assert from 'node:assert/strict';
import test from 'node:test';
import { Marks } from '../src/marks.js';

const column = () => ({ rows: new Map(), begin() {}, put(i, v) { this.rows.set(i, [...v]); } });
const uniform = () => ({ value: { set(...v) { this.now = v; } } });
function marks() {
  const m = new Marks(2, () => 0);
  Object.assign(m, { from: column(), to: column(), how: column(), start: column(), thrown: column(), gear: {}, skiAt: uniform(), skiPose: uniform(), handAt: uniform(), handPose: uniform() });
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
