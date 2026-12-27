import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bakeSky, skyAt, softLight, sunlightAt } from '../src/sky.js';

const RAD = Math.PI / 180;
const sky = bakeSky(2900, 37 * RAD);

test('the sky is blue overhead, paler at the horizon', () => {
  const up = skyAt(sky, 80 * RAD, Math.PI);
  const low = skyAt(sky, 2 * RAD, Math.PI);
  assert.ok(up[2] > 2.5 * up[0], `overhead ${up}`);
  assert.ok(low[2] / low[0] < up[2] / up[0] / 1.5, `horizon ${low}`);
  assert.ok(low[1] > up[1]);
});

test('a lower sun is redder and dimmer', () => {
  const high = sunlightAt(2900, Math.sin(60 * RAD));
  const low = sunlightAt(2900, Math.sin(3 * RAD));
  assert.ok(low[2] / low[0] < high[2] / high[0]);
  assert.ok(low[1] < high[1]);
});

test('sky light is a small share of sunlight on a clear day', () => {
  // Measured clear-sky diffuse share is roughly 5 to 20 percent with a mid-height sun.
  const { flat } = softLight(sky, 37 * RAD, Math.PI, [0.92, 0.93, 0.95]);
  const direct = sky.sun[1] * Math.sin(37 * RAD);
  const share = flat[1] / (flat[1] + direct);
  assert.ok(share > 0.04 && share < 0.2, `share ${share}`);
});
