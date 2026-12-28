import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PISTE_CELL, clearPistes, layPistes } from '../src/piste.js';
import { Tier } from '../src/terrain-data.js';

const mapPistes = (runs, area, trees, buildings) => {
  const laid = layPistes(runs, area);
  return { ...laid, data: clearPistes(laid, trees, buildings) };
};
const near = new Tier({ x: 0, z: 0, width: 401, height: 401, cell: 1 }, []);
const none = { count: 0 };
const run = (line, level = 'intermediate') => ({ level, line });
const reader = ({ data, width }) => (x, z) => {
  const [along, side, dx, dz] = data.subarray((z / PISTE_CELL * width + x / PISTE_CELL) * 4);
  return { along, side, dx, dz, clear: Math.hypot(dx, dz) };
};

test('distance down the run and to the side of it are right', () => {
  const at = reader(mapPistes([run([[200, 40], [200, 360]])], near, none)); // straight south
  const east = at(208, 200);
  const west = at(192, 200);
  assert.ok(Math.abs(east.along - 160) < 0.1);
  assert.ok(Math.abs(Math.abs(east.side) - 8) < 0.01 && Math.abs(east.side + west.side) < 0.01);
  // Stepping along the stored direction by a metre must raise the sideways distance by a metre.
  assert.ok(Math.abs(east.dx * 8 - east.side) < 0.01 && Math.abs(east.dz) < 0.01);
  assert.equal(at(300, 200).clear, 0);
  for (const z of [16, 24, 32, 368, 376]) for (const x of [200, 208, 216]) assert.equal(at(x, z).clear, 0, 'nothing is groomed past either end');
});

test('steep runs, trees and places where runs meet are left ungroomed', () => {
  assert.equal(reader(mapPistes([run([[200, 40], [200, 360]], 'advanced')], near, none))(200, 200).clear, 0);
  const tree = { count: 1, x: [208], z: [200], wide: [2] };
  const wooded = reader(mapPistes([run([[200, 40], [200, 360]])], near, tree));
  assert.equal(wooded(208, 200).clear, 0);
  assert.ok(wooded(208, 240).clear > 0.99);
  // On the run's own line too, unless the ride has cleared that tree away.
  const middle = { count: 1, x: [200], z: [200], wide: [2], hidden: [0] };
  assert.equal(reader(mapPistes([run([[200, 40], [200, 360]])], near, middle))(200, 200).clear, 0);
  assert.ok(reader(mapPistes([run([[200, 40], [200, 360]])], near, { ...middle, hidden: [1] }))(200, 200).clear > 0.99);
  const lodge = { count: 1, x: [204], z: [200], long: [20], wide: [8] };
  assert.equal(reader(mapPistes([run([[200, 40], [200, 360]])], near, none, lodge))(208, 204).clear, 0);
  const two = mapPistes([run([[200, 40], [200, 360]]), run([[224, 40], [224, 360]])], near, none);
  // No cell may mix the numbers of two runs: every corner of such a cell must be marked unusable.
  const at = reader(two);
  for (let x = 180; x < 244; x += PISTE_CELL) {
    const [a, b] = [at(x, 200), at(x + PISTE_CELL, 200)];
    if (Math.abs(Math.abs(a.side - b.side) - PISTE_CELL) > 0.01) assert.ok(a.clear === 0 && b.clear === 0, `x ${x}`);
  }
});
