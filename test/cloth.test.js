import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outside, wrapped } from '../src/cloth.js';

const limbs = [[[0, 0, 0], [0, 1, 0], 0.15, 0.1], [[0, 0.9, 0], [0.5, 0.6, 0], 0.07]];

test('clothes lie on the limbs, face outward and have no holes', () => {
  const { position: p, normal: n } = wrapped(limbs, { melt: 0.05 });
  assert.ok(p.length / 9 > 300);
  const edges = new Map();
  for (let i = 0; i < p.length; i += 9) {
    const c = [0, 3, 6].map((k) => p.slice(i + k, i + k + 3));
    const [u, v] = [1, 2].map((k) => c[k].map((x, q) => x - c[0][q]));
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [0, 1, 2].map((q) => n[i + q] + n[i + 3 + q] + n[i + 6 + q]);
    assert.ok(face[0] * m[0] + face[1] * m[1] + face[2] * m[2] > -1e-9, 'faces out');
    c.forEach((a, k) => {
      const [s, t] = [a, c[(k + 1) % 3]].map((x) => x.map((w) => w.toFixed(5)).join());
      const key = s < t ? `${s}|${t}` : `${t}|${s}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
    for (const a of c) assert.ok(Math.abs(outside(limbs, 0.05, ...a)) < 0.006);
  }
  assert.ok([...edges.values()].every((k) => k % 2 === 0), 'every edge has a face on both sides');
});

test('a hem is level', () => {
  const { position: p } = wrapped(limbs, { hem: 0.2 });
  const heights = p.filter((_, i) => i % 3 === 1);
  assert.equal(Math.min(...heights), 0.2);
});
