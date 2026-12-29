import assert from 'node:assert/strict';
import test from 'node:test';
import { CLEAR, CROWD, Skiers, behindOthers, openGround, openStretch } from '../src/skiers.js';

const wide = { inset: (x, z) => Math.min(x + 1000, 1000 - x, z + 1000, 1000 - z) };
const line = Array.from({ length: 30 }, (_, i) => [Math.sin(i / 5) * 60, -700 + i * 50]);
const runs = [{ level: 'easy', line: line.map(([x, z]) => [x + 200, z]) }, { level: 'advanced', line: [[-500, 0], [-500, 600]] }];
const tree = [70, 100];
const open = (x, z) => Math.hypot(x - tree[0], z - tree[1]) > 3;
const step = (skiers) => ({ place: skiers.place.array, count: skiers.people.length });

function crowd() {
  const skiers = new Skiers(runs, line, wide, (x, z) => -z * 0.2, open);
  const attribute = () => ({ array: new Float32Array(CROWD * 4), needsUpdate: false });
  const body = () => ({ geometry: { attributes: { place: attribute(), stance: attribute(), style: attribute() } } });
  Object.assign(skiers, { place: attribute(), figures: body(), boarders: body(), shadows: { geometry: {} } });
  const path = [];
  for (let i = 1; i < line.length; i++) for (let k = 0; k < 50; k++) path.push([0, 1].map((c) => line[i - 1][c] + ((line[i][c] - line[i - 1][c]) * k) / 50));
  skiers.setOut(path);
  return { skiers, path };
}

test('the longest open stretch is found, wherever it is', () => {
  const track = Array.from({ length: 10 }, (_, x) => [x, 0]);
  assert.deepEqual(openStretch(track, (x) => x !== 3).map((p) => p[0]), [4, 5, 6, 7, 8, 9]);
  assert.deepEqual(openStretch(track, (x) => x !== 7).map((p) => p[0]), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(openStretch(track, () => true).length, 10);
  assert.equal(openStretch(track, () => false).length, 0);
});

test('nobody ever comes near the ride, a tree or an ungroomed run, and nobody jumps', () => {
  const { skiers, path } = crowd();
  assert.equal(skiers.people.length, CROWD);
  let before = null;
  for (let k = 0; k < 1500; k++) {
    skiers.step(0.05, { x: 0, z: 0 });
    const { place, count } = step(skiers);
    for (let i = 0; i < count; i++) {
      const [x, , z] = place.slice(i * 4, i * 4 + 3);
      if (k % 50 === 0) assert.ok(path.every(([a, b]) => Math.hypot(a - x, b - z) > CLEAR - 0.6), `too close to the ride at ${x}, ${z}`);
      assert.ok(open(x, z) || Math.hypot(x - tree[0], z - tree[1]) > 2.4, 'in a tree');
      assert.ok(x > -200, 'on an advanced run');
      if (before) {
        const moved = Math.hypot(before[i * 4] - x, before[i * 4 + 2] - z);
        const far = Math.min(Math.hypot(x, z), Math.hypot(before[i * 4], before[i * 4 + 2]));
        assert.ok(moved < 1 || far > 300, 'jumped in plain view');
      }
    }
    before = place.slice();
  }
});

test('skiers slow down behind someone standing in the way, but not for someone beside or behind them', () => {
  const me = { i: 0, x: 0, z: 0, dx: 0, dz: -1, v: 12 };
  const still = (x, z) => ({ i: 1, x, z, dx: 0, dz: -1, v: 0 });
  assert.equal(behindOthers(me, [me], 12), 12);
  assert.equal(behindOthers(me, [me, still(0, -2)], 12), 0);
  assert.ok(behindOthers(me, [me, still(0, -10)], 12) < 9);
  for (const o of [still(3, -5), still(0, 5), still(0, -40)]) assert.equal(behindOthers(me, [me, o], 12), 12);
  const facing = { i: 1, x: 0, z: -2, dx: 0, dz: 1, v: 0 };
  assert.ok(behindOthers(me, [me, facing], 12) === 12 && behindOthers(facing, [me, facing], 12) === 0, 'one of two goes on');
});

test('ground is open only a body width clear of trees and well clear of solid things', () => {
  const forest = { topAt: (x, z) => (Math.hypot(x, z) < 1 ? 5 : 0) };
  const at = openGround(forest, [{ x: 100, z: 0, long: 6, wide: 8 }]);
  assert.ok(!at(1.6, 0) && at(2, 0));
  assert.ok(!at(106, 0) && at(107, 0));
});

test('a path that leaves no room gets fewer skiers, not a crash', () => {
  const { skiers } = crowd();
  skiers.open = () => false;
  skiers.setOut([[0, 0]]);
  assert.equal(skiers.people.length, 0);
  skiers.step(0.1, { x: 0, z: 0 });
});

test('when a course goes up, those out of its way stay and newcomers appear out of sight', () => {
  const { skiers, path } = crowd();
  const before = new Map(skiers.people.map((p) => [p, [p.x, p.z]]));
  const lane = skiers.people[0].line;
  const eye = { x: skiers.people[1].x, z: skiers.people[1].z };
  skiers.setOut([...path, ...lane], { eye });
  assert.ok(![...before.keys()].slice(0, 1).some((p) => skiers.people.includes(p)));
  assert.ok(skiers.people.some((p) => before.has(p)));
  skiers.people.forEach((p, i) => {
    assert.equal(p.i, i);
    if (before.has(p)) assert.deepEqual([p.x, p.z], before.get(p));
    else assert.ok(Math.hypot(p.x - eye.x, p.z - eye.z) > 350);
  });
});
