import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Forest } from '../src/forest.js';
import { Tier } from '../src/terrain-data.js';
import { unpackTown } from '../src/town-data.js';

const data = new URL('../public/data/', import.meta.url);
const bytes = gunzipSync(readFileSync(new URL('town.bin', data)));

test('the real town unpacks, stands on dry land, and has its hotel towers', () => {
  const { buildings: b, roads } = unpackTown(bytes);
  assert.ok(b.count > 9000 && roads.length > 1000);
  assert.ok(roads.every(({ width, line }) => width >= 7 && line.length >= 2));
  const towers = [...b.tall].filter((t) => t > 40);
  assert.ok(towers.length >= 3 && Math.max(...towers) < 70, `${towers}`);
  // Highway 50 passes the hotels at Stateline.
  assert.ok(roads.some(({ width, line }) => width === 16 && line.some(([x, z]) => Math.hypot(x + 2650, z + 4600) < 250)));
  assert.throws(() => unpackTown(bytes.subarray(1)), /wrong size/);
});

test('no tree stands in a building', () => {
  const near = new Tier({ x: 0, z: 0, width: 101, height: 101, cell: 1 }, []);
  const terrain = { near, meta: { sun: {} }, heightAt: () => 0 };
  const xs = [50, 58, 50, 50];
  const zs = [50, 50, 58, 40];
  const f = new Forest({ count: 4, x: Float32Array.from(xs), z: Float32Array.from(zs), y: new Float32Array(4), tall: new Float32Array(4).fill(9), wide: new Float32Array(4).fill(1) },
    terrain, null, [], { roads: [], buildings: { count: 1, x: [50], z: [50], long: [20], wide: [6], angle: [0] } });
  f.clear([[0, 0]]);
  assert.deepEqual([...f.hidden], [1, 1, 0, 0]);
});
