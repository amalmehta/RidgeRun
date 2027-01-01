import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Day, ENDS, HEIGHTS, STARTS, clockTime, unpackSkies } from '../src/day.js';

const data = new URL('../public/data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('terrain.json', data)));
const skies = HEIGHTS.map((h) => ({ altitude: (h * Math.PI) / 180 }));
const day = new Day({ meta, skies, moon: { brighter: 0.55, sun: meta.sun }, bright: 1.6 });

test('the sun stands where the terrain data has it at each known time', () => {
  for (const [minute, { altitude, azimuth }] of [[8.5 * 60, meta.times.morning], [12.25 * 60, meta.sun], [16 * 60 + 50, meta.times.sunset]]) {
    const sun = day.sunAt(minute);
    assert.ok(Math.abs(sun.altitude - altitude) < 1e-4 && Math.abs(sun.azimuth - azimuth) < 1e-4, clockTime(minute));
  }
});

test('the light never jumps, and the moon only takes over once no sunlight is left', () => {
  let last = null;
  const facing = (l) => l.keys[0].azimuth * (1 - l.turning) + l.keys[1].azimuth * l.turning;
  for (let m = STARTS; m <= ENDS; m += 0.1) {
    const now = day.light(m);
    for (const v of [now.turning, now.part, now.moon, now.lit, now.dark, now.left]) assert.ok(v >= 0 && v <= 1);
    if (last) {
      for (const k of ['brighter', 'moon', 'lit', 'dark', 'left']) assert.ok(Math.abs(now[k] - last[k]) < 0.02, `${k} at ${clockTime(m)}`);
      if (now.byMoon === last.byMoon) assert.ok(Math.abs(facing(now) - facing(last)) < 0.001, `bearing at ${clockTime(m)}`);
    }
    if (now.byMoon) assert.ok(now.sun.altitude < -0.03 && now.keys[0].azimuth === meta.sun.azimuth);
    else assert.ok(Math.abs(facing(now) - now.sun.azimuth) < 0.003 && now.next, 'the horizon is taken toward the sun');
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
