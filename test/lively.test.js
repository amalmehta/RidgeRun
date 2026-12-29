import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Groomer, KEEP_OFF } from '../src/groomer.js';
import { Life, walk } from '../src/life.js';
import { birdAt } from '../src/wild.js';

const lodge = { x: 0, z: 0, y: 100, angle: 0.4, long: 20, wide: 12, eave: 4 };
const forest = (list) => ({ count: list.length, x: list.map((t) => t[0]), z: list.map((t) => t[1]), wide: list.map(() => 1.5), built: new Uint8Array(list.length) });
const level = () => 99.8;

test('walkers go to and fro on the snow, clear of trees, and never jump', () => {
  const clear = new Life([lodge], [], level, forest([]));
  const [walker] = clear.people.filter((p) => p.walks);
  assert.ok(walker);
  const tree = walker.to;
  const life = new Life([lodge], [], level, forest([tree]));
  const walkers = life.people.filter((p) => p.walks);
  assert.ok(walkers.length > 0);
  for (const p of walkers) {
    const seen = new Set();
    for (let k = 0; k < 4000; k++) {
      const [x, z] = [p.x, p.z];
      walk(p, 0.05, level);
      assert.ok(Math.hypot(p.x - x, p.z - z) < 0.1);
      assert.ok(Math.hypot(p.x - tree[0], p.z - tree[1]) > 1.5);
      seen.add(p.way);
    }
    assert.equal(seen.size, 2, 'turned back at an end');
  }
});

test('a walker whose way the ride crosses stays indoors', () => {
  const life = new Life([lodge], [], level, forest([]));
  const [p] = life.people.filter((q) => q.walks);
  const middle = [(p.from[0] + p.to[0]) / 2, (p.from[1] + p.to[1]) / 2];
  life.show((x, z) => Math.hypot(x - middle[0], z - middle[1]) > 1);
  assert.ok(p.gone);
  life.show(() => true);
  assert.ok(!p.gone);
});

test('the groomer keeps clear of the ride and the trees, turns round at each end, and only works at dusk', () => {
  const line = Array.from({ length: 20 }, (_, i) => [0, i * 30]);
  const tree = [10, 300];
  const groomer = new Groomer(line, (x, z) => -z * 0.1, { inset: () => 1000 }, (x, z) => Math.hypot(x - tree[0], z - tree[1]) > 2);
  const lane = groomer.setOut(line, (x) => Math.abs(x) < KEEP_OFF);
  assert.ok(lane.length > 70);
  Object.assign(groomer, { group: {} });
  groomer.step(0.1);
  assert.deepEqual([groomer.group.visible, groomer.solids.length], [false, 0]);
  groomer.working = true;
  const ways = new Set();
  groomer.step(0);
  for (let k = 0; k < 6000; k++) {
    const { x, z } = groomer.at.value.clone();
    groomer.step(0.05);
    const now = groomer.at.value;
    assert.ok(Math.hypot(now.x - x, now.z - z) < 0.5, 'jumped');
    assert.ok(Math.abs(now.x) >= KEEP_OFF && Math.hypot(now.x - tree[0], now.z - tree[1]) > 2);
    ways.add(groomer.way);
  }
  assert.equal(ways.size, 2);
  assert.equal(groomer.solids.length, 3);
  // It waits for someone right in front of it.
  const { x, z } = groomer.at.value.clone();
  const front = { x: x + Math.sin(groomer.heading) * 8, z: z - Math.cos(groomer.heading) * 8 };
  groomer.step(0.05, front);
  assert.ok(Math.hypot(groomer.at.value.x - x, groomer.at.value.z - z) < 1e-6);
  assert.deepEqual(groomer.setOut(line, () => true), [], 'no room, no groomer');
});

test('birds face the way they fly', () => {
  for (let i = 0; i < 10; i++) {
    const [a, b] = [birdAt(i, 50, { x: 0, y: 0, z: 0 }), birdAt(i, 50.05, { x: 0, y: 0, z: 0 })];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const along = (dx * Math.sin(a.heading) - dz * Math.cos(a.heading)) / Math.hypot(dx, dz);
    assert.ok(along > 0.9, `bird ${i}: ${along}`);
  }
});
