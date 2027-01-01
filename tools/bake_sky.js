// Bakes the sky for each sun position in public/data/terrain.json, and for the day that passes: node tools/bake_sky.js
// With "day", only the latter.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { HEIGHTS } from '../src/day.js';
import { bakeSky, packSky } from '../src/sky.js';

const data = new URL('../public/data/', import.meta.url);
const { sun, times } = JSON.parse(readFileSync(new URL('terrain.json', data)));
const EYE_ALTITUDE = 2900; // metres, about the middle of Ridge Run
const fixed = process.argv[2] === 'day' ? [] : [['sky', sun], ...Object.entries(times).map(([name, at]) => [`${name}.sky`, at])];
for (const [file, { altitude }] of fixed) {
  writeFileSync(new URL(`${file}.bin`, data), packSky(bakeSky(EYE_ALTITUDE, altitude)));
  console.log(`Wrote public/data/${file}.bin`);
}
// Three figures are plenty, and the rest zips badly.
const short = (v) => (v ? Number(v.toPrecision(3)) : 0);
const bits = new Uint32Array(1);
const real = new Float32Array(bits.buffer);
const clipped = (v) => ((real[0] = short(v)), (bits[0] = (bits[0] + 0x800) & 0xfffff000), real[0]);
const all = HEIGHTS.flatMap((degrees) => [...packSky(bakeSky(EYE_ALTITUDE, (degrees * Math.PI) / 180)).map(clipped)]);
writeFileSync(new URL('day.sky.bin', data), gzipSync(new Uint8Array(Float32Array.from(all).buffer), { level: 9 }));
console.log('Wrote public/data/day.sky.bin');
