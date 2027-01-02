import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS, Sharpness } from '../src/sharpness.js';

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

test('with the fewest pixels and still slow, far-off detail goes too, and comes back first', () => {
  const s = new Sharpness(1.5);
  const cost = () => 8.5 + s.ratio * 16 + (2 - s.level) * 3;
  for (let i = 0; i < 2000; i++) s.frame(cost());
  assert.equal(s.level, LEVELS);
  assert.ok(Math.abs(s.ratio - 0.7) < 1e-9);
  for (let i = 0; i < 90 * 7; i++) s.frame(16.7);
  assert.equal(s.level, LEVELS - 1);
  assert.ok(Math.abs(s.ratio - 0.7) < 1e-9);
  for (let i = 0; i < 20000; i++) s.frame(16.7);
  assert.deepEqual([s.level, s.ratio], [0, 1.5]);
});

test('where pixels make no difference but detail does, only the detail goes', () => {
  const s = new Sharpness(1.5);
  for (let i = 0; i < 3000; i++) s.frame(26 - s.level * 4);
  assert.deepEqual([s.level, s.ratio], [LEVELS, 1.5]);
});

test('a display that is simply slower keeps its sharpness', () => {
  assert.equal(run(new Sharpness(1.5), 3000, () => 33.3), 1.5);
  const s = new Sharpness(1.5);
  assert.equal(run(s, 3000, () => 20), 1.5);
  assert.equal(s.level, 0);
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

/** A display that waits for its next turn, and a card that takes `cost` ms over a picture. */
const shown = (s, frames, cost, turn = 16.7) => {
  for (let i = 0; i < frames; i++) {
    const ms = cost(s.ratio);
    if (i % 10 === 0) s.took(ms);
    s.frame(Math.ceil(ms / turn) * turn);
  }
  return s.ratio;
};

test('a card with room to spare draws finer than usual, one without does not', () => {
  assert.equal(shown(new Sharpness(1.5, 2), 1000, (r) => r * r * 2), 2);
  assert.equal(shown(new Sharpness(1.5, 2), 5000, (r) => r * r * 4), 1.5); // 16 ms at 2, which only just fits
  assert.equal(shown(new Sharpness(1.5), 1000, () => 1), 1.5); // not asked to
});

test('a fast display keeps its pace', () => {
  assert.equal(shown(new Sharpness(1.5, 2), 5000, (r) => r * r * 2, 8.35), 1.5); // 8 ms of 8.35
  assert.equal(shown(new Sharpness(1.5, 2), 5000, (r) => r * r, 8.35), 2);
});

test('it comes back to the usual when finer turns out slower, and seldom tries again', () => {
  const s = new Sharpness(1.5, 2);
  let tries = 0;
  for (let i = 0, was = 1.5; i < 40000; i++) {
    if (i % 10 === 0) s.took(4);
    s.frame(s.ratio > 1.5 ? 20 : 16.7);
    if (s.ratio > was) tries++;
    was = s.ratio;
  }
  assert.ok(tries > 0 && tries < 6, `${tries} tries`);
  assert.equal(s.level, 0);
});

test('it comes back when only some frames come late, which the usual frame time would hide', () => {
  const s = new Sharpness(1.5, 2);
  assert.equal(shown(s, 1000, (r) => r * r * 2), 2); // an easy view
  for (let i = 0; i < 900; i++) s.frame(i % 5 < 2 && s.ratio > 1.5 ? 33.4 : 16.7); // then deep forest
  assert.equal(s.ratio, 1.5);
});

test('it comes back when the card is almost always busy', () => {
  const s = new Sharpness(1.5, 2);
  shown(s, 1000, (r) => r * r * 2);
  for (let i = 0; i < 200; i++) {
    s.took(16);
    s.frame(16.7);
  }
  assert.equal(s.ratio, 1.5);
});
