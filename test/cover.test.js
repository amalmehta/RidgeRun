import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { BELT, Cover, plantBelt, planted, underLift, treesPerHectare } from '../src/cover.js';
import { unpackTrees } from '../src/forest.js';
import { Tier } from '../src/terrain-data.js';

const near = new Tier({ x: 0, z: 0, width: 201, height: 201, cell: 1 }, []);
const far = { x: -4000, z: -4000, width: 201, height: 201, cell: 40 };
const trees = { count: 2, tall: Float32Array.of(3, 12), wide: Float32Array.of(1, 2) };
const uniform = (step) => new Cover(new Uint8Array(201 * 201).fill(step), far);

test('the belt matches the map: right density, nothing on bare ground or among the lidar trees', () => {
  const belt = plantBelt(trees, uniform(8), near); // 40 percent
  let inside = 0;
  for (let i = 0; i < belt.count; i++) {
    assert.ok(near.inset(belt.x[i], belt.z[i]) <= 1); // the lidar trees stop 1 m short of the edge
    assert.equal(belt.tall[i], 12); // too short to see from afar, the 3 m tree is never copied
    if (belt.x[i] > 300 && belt.x[i] < 800 && belt.z[i] > -300 && belt.z[i] < 500) inside++;
  }
  assert.ok(Math.abs(inside / 40 / treesPerHectare(40) - 1) < 0.05, `${inside / 40} per hectare`);
  assert.equal(plantBelt(trees, uniform(0), near).count, 0);
});

test('no trees are planted under a lift', () => {
  const lifts = [{ line: [[300, -500], [700, 600]] }];
  const cleared = underLift(lifts);
  assert.ok(cleared(500, 50) && cleared(504, 50) && !cleared(515, 50));
  const all = plantBelt(trees, uniform(8), near);
  const kept = plantBelt(trees, uniform(8), near, lifts);
  assert.ok(kept.count < all.count && kept.x.every((x, i) => !cleared(x, kept.z[i])));
});

test('the same forest is planted every time', () => {
  assert.deepEqual(plantBelt(trees, uniform(4), near), plantBelt(trees, uniform(4), near));
});

test('planted trees fade out before the belt ends', () => {
  assert.equal(planted(near, 300, 100), 1);
  assert.equal(planted(near, 200 + BELT, 100), 0);
});

test('the real map: no trees on the lake, and it agrees with the lidar around the run', () => {
  const data = new URL('../public/data/', import.meta.url);
  const meta = JSON.parse(readFileSync(new URL('terrain.json', data)));
  const [n, , f] = meta.tiers;
  const cover = new Cover(gunzipSync(readFileSync(new URL('cover.bin', data))), f);
  const { minX, maxX, minZ, maxZ } = meta.lake;
  assert.equal(cover.at((minX + maxX) / 2, (minZ + maxZ) / 2), 0);

  const real = unpackTrees(gunzipSync(readFileSync(new URL('trees.bin', data))), n);
  const width = (n.width - 1) * n.cell;
  const height = (n.height - 1) * n.cell;
  let expected = 0;
  for (let z = 20; z < height; z += 40) for (let x = 20; x < width; x += 40) expected += treesPerHectare(cover.at(n.x + x, n.z + z)) * 0.16;
  const counted = real.tall.filter((t) => t >= 6).length;
  assert.ok(Math.abs(expected / counted - 1) < 0.15, `map gives ${Math.round(expected)}, lidar ${counted}`);
});
