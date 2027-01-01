import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { HIGHEST, horizon, horizons, layers } from '../src/horizon.js';
import { unpackHeights, unpackSuns } from '../src/terrain-data.js';

const data = new URL('../public/data/', import.meta.url);
const open = (name) => gunzipSync(readFileSync(new URL(name, data)));
const { times, tiers } = JSON.parse(readFileSync(new URL('terrain.json', data)));
const share = (code, altitude) => {
  const t = Math.min(1, Math.max(0, (altitude - (code / 255) * HIGHEST + 0.0047) / 0.0094));
  return t * t * (3 - 2 * t);
};

test('a wall hides the sky up to its top, from one side only', () => {
  const [w, h] = [40, 5];
  const z = new Float32Array(w * h);
  for (let j = 0; j < h; j++) z[j * w + 30] = 50; // 10 m apart, so 300 m along
  const east = horizon(z, w, h, 10, Math.PI / 2, 300);
  assert.ok(Math.abs(east[2 * w + 28] - 50 / 20) < 1e-6);
  assert.ok(east[2 * w + 25] > 0.8 && east[2 * w + 35] <= 0);
});

test('the shadows of hills agree with those worked out ahead of time', () => {
  const land = layers(tiers.map((t) => ({ ...t, heights: unpackHeights(open(`${t.name}.height.bin`), t) })));
  for (const [name, quick] of [['morning', false], ['sunset', true]]) {
    const { altitude, azimuth } = times[name];
    const baked = unpackSuns(open(`${name}.sun.bin`), tiers);
    horizons(land, azimuth, quick).forEach((plane, k) => {
      let off = 0;
      let wrong = 0;
      for (let i = 0; i < plane.length; i++) {
        const d = Math.abs(share(plane[i], altitude) - baked[k][i] / 255);
        off += d;
        wrong += d > 0.5;
      }
      assert.ok(off / plane.length < (quick ? 0.015 : 0.005) && wrong / plane.length < (quick ? 0.015 : 0.002), `${name}, ${tiers[k].name}: ${off / plane.length} ${wrong / plane.length}`);
    });
  }
});

test('ground that is not here yet is left out', () => {
  const t = { x: 0, z: 0, width: 4, height: 4, cell: 1, lightWidth: 4, lightHeight: 4, lightCell: 1, heights: new Float32Array(16) };
  const [near, far] = horizons(layers([{ ...t, heights: null }, t]), 1);
  assert.ok(near === null && far.length === 16 && far.every((v) => v === 0));
});
