import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Day, ENDS, HEIGHTS, STARTS, clockTime, unpackSkies } from '../src/day.js';

const data = new URL('../public/data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('terrain.json', data)));
// Midday's finest ground can still be on its way when the day begins.
const planes = { morning: [new Uint8Array(4)], midday: [undefined], sunset: [new Uint8Array(4)] };
const skies = HEIGHTS.map((h) => ({ altitude: (h * Math.PI) / 180 }));
const day = new Day({ meta, skies, planes, moon: { brighter: 0.55, sun: meta.sun }, bright: 1.6 });

test('the sun stands where the terrain data has it at each known time', () => {
  for (const [minute, { altitude, azimuth }] of [[8.5 * 60, meta.times.morning], [12.25 * 60, meta.sun], [16 * 60 + 50, meta.times.sunset]]) {
    const sun = day.sunAt(minute);
    assert.ok(Math.abs(sun.altitude - altitude) < 1e-4 && Math.abs(sun.azimuth - azimuth) < 1e-4, clockTime(minute));
  }
});

test('the light never jumps, and the moon only takes over once no sunlight is left', () => {
  let last = null;
  const sum = (l) => l.keys.map((k, i) => [day.keys.indexOf(k), i ? l.turning : 1 - l.turning]);
  for (let m = STARTS; m <= ENDS; m += 0.1) {
    const now = day.light(m);
    for (const v of [now.turning, now.part, now.moon, now.lit, now.dark, now.left]) assert.ok(v >= 0 && v <= 1);
    if (last) {
      for (const k of ['brighter', 'moon', 'lit', 'dark', 'left']) assert.ok(Math.abs(now[k] - last[k]) < 0.02, `${k} at ${clockTime(m)}`);
      // The mix of hill shadows: each known time's share.
      const share = (l, k) => sum(l).reduce((n, [of, v]) => n + (of === k ? v : 0), 0);
      for (let k = 0; k < day.keys.length; k++) assert.ok(Math.abs(share(now, k) - share(last, k)) < 0.02, `shadows at ${clockTime(m)}`);
    }
    if (now.byMoon) assert.ok(now.sun.altitude < -0.03);
    last = now;
  }
  assert.ok(last.moon === 1 && last.lit === 1 && last.left === 0, 'night by the end');
  assert.ok(day.light(STARTS).lit === 0 && day.light(STARTS).moon === 0);
});

test('the skies for the day unpack, darker the lower the sun', () => {
  const bytes = gunzipSync(readFileSync(new URL('day.sky.bin', data)));
  const all = unpackSkies(new Uint8Array(bytes), [1, 1, 1]);
  const level = all.map(({ pixels }) => pixels.reduce((n, v, i) => n + (i % 4 === 1 ? v : 0), 0));
  for (let k = 1; k < level.length; k++) assert.ok(level[k] > level[k - 1]);
  assert.deepEqual(all[0].sun, [0, 0, 0]);
  assert.throws(() => unpackSkies(bytes.subarray(4), [1, 1, 1]), /wrong size/);
});
