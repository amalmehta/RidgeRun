import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Cover } from '../src/cover.js';
import { BLOCK, Forest, shadeTop, unpackTrees } from '../src/forest.js';
import { lakeFinder } from '../src/path.js';
import { Tier } from '../src/terrain-data.js';

const near = new Tier({ x: 0, z: 0, width: 201, height: 201, cell: 1 }, new Float32Array(201 * 201).fill(100));
const sun = { altitude: Math.PI / 4, azimuth: Math.PI };
const lake = { level: 50, minX: -5000, maxX: 5000, minZ: -9000, maxZ: -1000 };
const flat = { near, meta: { sun, lake }, heightAt: (x, z) => (z < 0 ? 40 : near.heightAt(x, z)) };
const forestOf = (list) => {
  const n = list.length;
  const pick = (k) => Float32Array.from(list, (t) => t[k]);
  return new Forest({ count: n, x: pick(0), z: pick(1), tall: pick(2), wide: pick(3), y: new Float32Array(n) }, flat);
};

test('trees unpack to the places, heights and widths that were stored', () => {
  const at = (v) => [v & 255, v >> 8];
  const [a, b] = at(2000);
  const [c, d] = at(300);
  const t = unpackTrees(Uint8Array.of(a, b, c, d, 60, 40), { x: -10, z: 5 });
  assert.deepEqual([t.count, t.x[0], t.z[0]], [1, 90, 20]);
  assert.ok(Math.abs(t.tall[0] - 12) < 1e-5 && Math.abs(t.wide[0] - 2) < 1e-5);
  assert.throws(() => unpackTrees(new Uint8Array(7), { x: 0, z: 0 }));
});

test('the shade formula agrees with following sun rays through the cone', () => {
  const [tall, wide] = [12, 2];
  for (const climb of [0.4, 0.75, 1.2])
    for (const across of [0, 0.7, -1.6])
      for (let behind = -1.9; behind < 25; behind += 0.7) {
        // The highest start from which a ray toward the sun still touches the cone.
        let top = -Infinity;
        for (let t = 0; t < 40; t += 0.01) top = Math.max(top, tall * (1 - Math.hypot(across, behind - t) / wide) - t * climb);
        assert.ok(Math.abs(shadeTop(across, behind, tall, wide, climb) - top) < 0.05, `${climb} ${across} ${behind}`);
      }
});

test('trees on the path are left out, and come back for another path', () => {
  const f = forestOf([[100, 100, 10, 2], [100, 120, 10, 2]]);
  const line = Array.from({ length: 80 }, (_, i) => [60 + i, 101]);
  assert.equal(f.clear(line), 1);
  assert.deepEqual([...f.hidden], [1, 0]);
  assert.equal(f.clear([[10, 10], [11, 10]]), 0);
  assert.deepEqual([...f.hidden], [0, 0]);
});

test('asking about another path leaves the woods as they were', () => {
  const f = forestOf([[100, 100, 10, 2], [100, 120, 10, 2]]);
  f.clear([[100, 100]]);
  f.mapSight();
  const { sight } = f;
  assert.deepEqual(f.asIfCleared([[100, 120]], () => [...f.hidden, f.topAt(100, 120)]), [0, 1, 0]);
  assert.throws(() => f.asIfCleared([[100, 120]], () => { throw new Error('no'); }), /no/);
  assert.deepEqual([...f.hidden], [1, 0]);
  assert.equal(f.sight, sight);
  assert.ok(f.topAt(100, 120) > 5);
});

test('a path that swings past the lidar area clears the planted trees too', () => {
  const far = { x: -4000, z: -4000, width: 201, height: 201, cell: 40 };
  const f = new Forest({ count: 1, x: Float32Array.of(100), z: Float32Array.of(100), tall: Float32Array.of(12), wide: Float32Array.of(2), y: new Float32Array(1) },
    flat, new Cover(new Uint8Array(201 * 201).fill(10), far));
  const line = Array.from({ length: 200 }, (_, i) => [250, i]);
  assert.ok(f.clear(line) > 5);
  for (let i = 0; i < f.belt.count; i++)
    if (!f.belt.hidden[i] && f.belt.z[i] > 0 && f.belt.z[i] < 199) assert.ok(Math.abs(f.belt.x[i] - 250) > f.belt.wide[i] + 0.7);
});

test('a wall of trees hides the lake, and a gap in it does not', () => {
  const wall = Array.from({ length: 100 }, (_, i) => [i * 2 + 1, 60, 20, 2]);
  const blocked = forestOf(wall);
  blocked.mapSight();
  const open = forestOf([[5, 5, 10, 2]]);
  open.mapSight();
  const share = (f) => lakeFinder(flat, f)(100, 101.7, 100)?.share ?? 0;
  assert.ok(share(open) > 0.2);
  assert.ok(share(blocked) < share(open) / 2);
});

test('blocks cover every tree once', () => {
  const list = [[1, 1, 5, 1], [2, 3, 5, 1], [BLOCK + 1, 1, 5, 1], [1, BLOCK + 1, 5, 1]];
  const { blocks } = forestOf(list);
  assert.deepEqual(blocks.map((b) => [b.start, b.end]), [[0, 2], [2, 3], [3, 4]]);
});

test('a path clears the trees whose branches it would touch, and no others', () => {
  const xs = [0, 2, 5, 100];
  const f = new Forest({ count: 4, x: Float32Array.from(xs), z: new Float32Array(4).fill(7.9), tall: new Float32Array(4).fill(9), wide: new Float32Array(4).fill(1.5), y: new Float32Array(4) }, flat);
  assert.equal(f.clear([[0, 8.1], [0, 9]]), 2);
  assert.deepEqual([...f.hidden], [1, 1, 0, 0]);
});
