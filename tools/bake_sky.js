// Bakes the sky for the sun position in public/data/terrain.json: node tools/bake_sky.js
import { readFileSync, writeFileSync } from 'node:fs';
import { bakeSky, packSky } from '../src/sky.js';

const data = new URL('../public/data/', import.meta.url);
const { sun } = JSON.parse(readFileSync(new URL('terrain.json', data)));
const EYE_ALTITUDE = 2900; // metres, about the middle of Ridge Run
writeFileSync(new URL('sky.bin', data), packSky(bakeSky(EYE_ALTITUDE, sun.altitude)));
console.log('Wrote public/data/sky.bin');
