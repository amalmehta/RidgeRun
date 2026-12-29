import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mix } from '../src/sound.js';

test('it is silent standing still, louder with speed, and the skis bite in turns', () => {
  const still = mix(0, 1);
  assert.deepEqual([still.wind, still.skis], [0, 0]);
  assert.ok(mix(20, 0).wind > mix(10, 0).wind && mix(20, 0).pitch > mix(10, 0).pitch);
  assert.ok(mix(17, 1).skis > 3 * mix(17, 0).skis);
  const most = mix(100, 9);
  assert.ok(most.wind + most.skis < 1, 'never loud enough to distort');
});

test('skis make no sound in the air, and a tower hums only nearby', () => {
  assert.equal(mix(15, 1, false, 0, false).skis, 0);
  assert.equal(mix(15, 1).lift, 0);
  assert.ok(mix(0, 0, false, 1).lift > 0);
});

test('skis scrape when they slide sideways on the snow', () => {
  assert.equal(mix(10, 0, false, 0, true, 0).scrape, 0);
  assert.ok(mix(10, 0, false, 0, true, 3).scrape > 0.05);
  assert.equal(mix(10, 0, false, 0, false, 3).scrape, 0);
});
