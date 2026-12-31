import assert from 'node:assert/strict';
import test from 'node:test';
import { Cup, POINTS, RUNS } from '../src/cup.js';

/** Standings with people in this order: -1 is you. */
const order = (...who) => who.map((i) => ({ i, out: false }));

test('points add up over the races, and the most wins', () => {
  const cup = new Cup('easy');
  assert.equal(cup.run, RUNS[0]);
  cup.award(order(-1, 0, 1, 2, 3, 4));
  cup.award(order(0, 1, -1, 2, 3, 4));
  assert.ok(!cup.over && cup.place === 2);
  cup.award(order(-1, 4, 3, 2, 1, 0));
  assert.ok(cup.over && cup.place === 1);
  const [me] = cup.table();
  assert.deepEqual([me.points, me.places], [POINTS[0] * 2 + POINTS[2], [1, 3, 1]]);
  cup.award(order(4, 3, 2, 1, 0, -1));
  assert.equal(cup.table()[0].points, me.points, 'nothing counts after the last race');
});

test('giving up or having no room to start earns nothing', () => {
  const cup = new Cup('hard');
  cup.award([{ i: 1, out: false }, { i: -1, out: false }, { i: 0, out: true }]);
  const points = Object.fromEntries(cup.table().map((s) => [s.i, s.points]));
  assert.deepEqual([points[1], points[-1], points[0], points[3]], [POINTS[0], POINTS[1], 0, 0]);
});

test('level on points, more wins count, then the last race', () => {
  const cup = new Cup('medium');
  cup.award(order(0, -1, 1));
  cup.award(order(-1, 0, 1));
  assert.deepEqual(cup.table().slice(0, 2).map((s) => s.i), [-1, 0], 'the same places, so the later win decides');
});
