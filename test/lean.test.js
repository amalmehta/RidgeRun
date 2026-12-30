import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Tilt, readPad, steerFrom } from '../src/lean.js';

test('tipping the right edge down turns right, however the phone is held', () => {
  // Flat, then propped up toward the face, tipped about the way one looks.
  assert.ok(steerFrom({ beta: 0, gamma: 15 }) > 0.3);
  assert.ok(steerFrom({ beta: 45, gamma: 20 }) > 0.3 && steerFrom({ beta: 45, gamma: -20 }) < -0.3);
  // On its side, top to the left (90) and top to the right (270): there, beta tips it.
  assert.ok(steerFrom({ beta: 15, gamma: -60 }, 90) > 0.3 && steerFrom({ beta: -15, gamma: -60 }, 90) < -0.3);
  assert.ok(steerFrom({ beta: -15, gamma: 60 }, 270) > 0.3 && steerFrom({ beta: 15, gamma: 60 }, 270) < -0.3);
});

test('held level it goes straight, and a full tip is a full turn and no more', () => {
  for (const beta of [0, 30, 60, 90]) assert.equal(Math.abs(steerFrom({ beta, gamma: 0 })), 0);
  assert.equal(Math.abs(steerFrom({ beta: 0, gamma: 1.5 })), 0);
  assert.equal(steerFrom({ beta: 0, gamma: 40 }), 1);
  assert.equal(steerFrom({ beta: null, gamma: null }), 0);
});

const pad = (down = {}, axes = [0, 0, 0, 0]) => ({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (down[i] ?? 0) > 0.5, value: down[i] ?? 0 })) });

test('a controller steers with its stick or cross, and forgives a stick that rests off centre', () => {
  assert.equal(Math.abs(readPad(pad({}, [0.1, 0, -0.1, 0])).steer), 0);
  assert.equal(readPad(pad({}, [1, 0, 0, 0])).steer, 1);
  assert.equal(readPad(pad({ 14: 1 })).steer, -1);
  assert.equal(readPad(pad({ 6: 0.5 })).brake, 0.5);
  assert.ok(readPad(pad({ 0: 1 })).push && readPad(pad({ 7: 1 })).push && !readPad(pad()).push);
  assert.equal(readPad({ axes: [], buttons: [] }).steer, 0);
});

test('a button counts once each time it is pressed', () => {
  const first = readPad(pad({ 3: 1 }));
  assert.deepEqual(first.pressed, [3]);
  assert.deepEqual(readPad(pad({ 3: 1 }), first.down).pressed, []);
});

test('a refusal is told apart from a question that could not be put', async () => {
  const before = globalThis.DeviceOrientationEvent;
  globalThis.addEventListener ??= () => {};
  try {
    for (const [ask, heard] of [[async () => 'granted', true], [async () => 'denied', false], [async () => { throw new Error('not after a tap'); }, null], [undefined, true]]) {
      globalThis.DeviceOrientationEvent = { requestPermission: ask };
      const tilt = new Tilt();
      assert.equal(await tilt.start(), heard);
      assert.equal(tilt.asking, false);
    }
  } finally {
    globalThis.DeviceOrientationEvent = before;
  }
});
