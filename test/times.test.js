import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { unpackSuns } from '../src/terrain-data.js';

const data = new URL('../public/data/', import.meta.url);
const { sun, times, tiers } = JSON.parse(readFileSync(new URL('terrain.json', data)));

test('every time of day on the page has a low sun, a sky and shadows that fit the terrain', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const offered = [...page.match(/<select id="time">[^]*?<\/select>/)[0].matchAll(/value="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(offered.sort(), ['day', 'midday', 'night', ...Object.keys(times)].sort());
  for (const [name, at] of Object.entries(times)) {
    assert.ok(at.altitude > 0.05 && at.altitude < sun.altitude / 2);
    assert.equal(readFileSync(new URL(`${name}.sky.bin`, data)).length, readFileSync(new URL('sky.bin', data)).length);
    const bytes = gunzipSync(readFileSync(new URL(`${name}.sun.bin`, data)));
    const planes = unpackSuns(bytes, tiers);
    planes.forEach((p, k) => assert.equal(p.length, tiers[k].lightWidth * tiers[k].lightHeight));
    const lit = planes[0].reduce((n, v) => n + (v > 127), 0) / planes[0].length;
    assert.ok(lit > 0.3 && lit < 0.75, `${name}: ${lit}`);
    assert.throws(() => unpackSuns(bytes.subarray(1), tiers), /wrong size/);
  }
  assert.ok(times.morning.azimuth < Math.PI && times.sunset.azimuth > Math.PI, 'east in the morning, west in the evening');
});
