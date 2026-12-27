import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRID, LEAF, Quadtree, morphAt, slide } from '../src/lod.js';

const bounds = { minX: -35000, maxX: 49000, minZ: -44000, maxZ: 32000 };
const tree = new Quadtree(bounds, (x, z) => 2500 + 300 * Math.sin(x / 700) * Math.cos(z / 900));
const squares = (x, z) => {
  const out = new Float32Array(4 * 4096);
  const n = tree.select(x, z, out);
  return Array.from({ length: n }, (_, i) => out.slice(i * 4, i * 4 + 4));
};

test('the squares cover the world once, with no gaps or overlaps', () => {
  const list = squares(123, -456);
  assert.ok(list.length < 2000, `${list.length} squares`);
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 4000; k++) {
    const reach = 10 ** (1 + random() * 3.6);
    const x = Math.min(48999, Math.max(-34999, 123 + (random() - 0.5) * reach));
    const z = Math.min(31999, Math.max(-43999, -456 + (random() - 0.5) * reach));
    const hits = list.filter(([sx, sz, s]) => x >= sx && x < sx + s && z >= sz && z < sz + s);
    assert.equal(hits.length, 1);
  }
  assert.ok(list.some((s) => s[2] === LEAF));
});

test('where a small square meets a big one, their edges line up exactly', () => {
  for (const [cx, cz] of [[0, 0], [37.3, -911.7], [-1000, 800]]) {
    const list = squares(cx, cz);
    let checked = 0;
    for (const [x, z, s] of list)
      for (const [bx, bz, bs] of list) {
        if (bs <= s) continue;
        assert.ok(!(touching(x, z, s, bx, bz, bs) && bs > 2 * s), 'neighbours differ by more than one size');
        if (!touching(x, z, s, bx, bz, bs)) continue;
        // Each small-square vertex on the shared edge must land on a vertex the big square also has,
        // after both have slid. Vertices are compared along the edge, in metres.
        const alongX = z === bz + bs || z + s === bz;
        const from = alongX ? x : z;
        const bigFrom = alongX ? bx : bz;
        const line = alongX ? (z === bz + bs ? z : bz) : x === bx + bs ? x : bx;
        const away = (at) => (alongX ? Math.hypot(at - cx, line - cz) : Math.hypot(line - cx, at - cz));
        const big = Array.from({ length: GRID + 1 }, (_, k) => bigFrom + (slide(k, (i) => away(bigFrom + (i * bs) / GRID), bs) * bs) / GRID);
        for (let k = 0; k <= GRID; k++) {
            const at = from + (k * s) / GRID;
            const lands = from + (slide(k, (i) => away(from + (i * s) / GRID), s) * s) / GRID;
            const miss = Math.min(...big.map((b) => Math.abs(b - lands)));
            assert.ok(morphAt(away(at), s) === 1, 'edge vertex has not finished its first slide');
            assert.ok(miss < 1e-6, `gap of ${miss} m along the edge`);
            checked++;
        }
      }
    assert.ok(checked > 100);
  }
});

function touching(x, z, s, bx, bz, bs) {
  const gapX = Math.max(bx - (x + s), x - (bx + bs));
  const gapZ = Math.max(bz - (z + s), z - (bz + bs));
  return Math.max(gapX, gapZ) === 0 && Math.min(gapX, gapZ) < 0;
}
