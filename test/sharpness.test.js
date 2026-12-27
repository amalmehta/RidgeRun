import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sharpness } from '../src/sharpness.js';

const run = (s, frames, cost) => {
  for (let i = 0; i < frames; i++) s.frame(cost(s.ratio));
  return s.ratio;
};

test('a slow card gets fewer pixels, and gets them back when it speeds up', () => {
  const s = new Sharpness(1.5);
  const low = run(s, 1000, (r) => 8 + r * r * 10);
  assert.ok(low < 1.5 && 8 + low * low * 10 <= 18.5, `settled at ${low}`);
  assert.equal(run(s, 5000, () => 16.7), 1.5);
});

test('a display that is simply slower keeps its sharpness', () => {
  assert.equal(run(new Sharpness(1.5), 3000, () => 33.3), 1.5);
  assert.equal(run(new Sharpness(1.5), 3000, () => 20), 1.5);
});

test('retries get rarer when sharper is too slow', () => {
  const s = new Sharpness(1.5);
  let changes = 0;
  let last = s.ratio;
  for (let i = 0; i < 60000; i++) {
    const r = s.frame(s.ratio > 1.1 ? 25 : 16.7);
    if (r !== last) changes++;
    last = r;
  }
  assert.ok(changes < 24, `${changes} changes`);
});
