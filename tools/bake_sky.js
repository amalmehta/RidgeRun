// Bakes the sky for each sun position in public/data/terrain.json: node tools/bake_sky.js
import { readFileSync, writeFileSync } from 'node:fs';
import { bakeSky, packSky } from '../src/sky.js';

const data = new URL('../public/data/', import.meta.url);
const { sun, times } = JSON.parse(readFileSync(new URL('terrain.json', data)));
const EYE_ALTITUDE = 2900; // metres, about the middle of Ridge Run
for (const [file, { altitude }] of [['sky', sun], ...Object.entries(times).map(([name, at]) => [`${name}.sky`, at])]) {
  writeFileSync(new URL(`${file}.bin`, data), packSky(bakeSky(EYE_ALTITUDE, altitude)));
  console.log(`Wrote public/data/${file}.bin`);
}
