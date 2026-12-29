import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SKY_HEIGHT, SKY_WIDTH, softLight } from '../src/sky.js';
import { mix } from '../src/sound.js';
import { overcast } from '../src/weather.js';

function clearSky() {
  const b = readFileSync(new URL('../public/data/sky.bin', import.meta.url));
  const v = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const pixels = new Float32Array(SKY_WIDTH * SKY_HEIGHT * 4).fill(1);
  for (let i = 3; i < v.length; i++) pixels[Math.floor((i - 3) / 3) * 4 + (i % 3)] = v[i];
  return { pixels, sun: [...v.subarray(0, 3)] };
}

test('cloud lets through a steady share of the light, evenly and nearly grey', () => {
  const [clear, altitude, snow] = [clearSky(), 0.6, [0.92, 0.93, 0.95]];
  const grey = overcast(clear, altitude);
  const level = (sky) => softLight(sky, altitude, 0, snow).flat.map((f, c) => f + sky.sun[c] * Math.sin(altitude));
  const [before, after] = [level(clear), level(grey)];
  const share = after.reduce((a, b) => a + b) / before.reduce((a, b) => a + b);
  assert.ok(share > 0.35 && share < 0.55, `${share}`);
  assert.ok(Math.max(...after) / Math.min(...after) < Math.max(...before) / Math.min(...before));
  assert.ok(grey.sun[1] < clear.sun[1] * 0.1);
  // The same all the way round.
  for (let i = 1; i < SKY_WIDTH; i++) assert.equal(grey.pixels[(40 * SKY_WIDTH + i) * 4], grey.pixels[40 * SKY_WIDTH * 4]);
  assert.ok(grey.pixels.every(Number.isFinite));
});

test('snowfall adds some wind, even standing still, and never gets too loud', () => {
  assert.equal(mix(0, 0).wind, 0);
  assert.ok(mix(0, 0, true).wind > 0 && mix(0, 0, true).wind < 0.15);
  assert.ok(mix(99, 1, true).wind <= 0.55);
});
