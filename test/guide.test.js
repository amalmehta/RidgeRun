import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { about, arrange, gather, inView, worth } from '../src/guide.js';
import { steepness } from '../src/path.js';

const flat = () => 0;

test('a ridge or a tree on the way hides a place, and a lower one does not', () => {
  const eye = { x: 0, y: 2, z: 0 };
  const ridge = (tall) => (x) => (Math.abs(x - 1000) < 60 ? tall : 0);
  assert.ok(inView(eye, 5000, 300, 0, flat));
  assert.ok(!inView(eye, 5000, 300, 0, ridge(80)));
  assert.ok(inView(eye, 5000, 300, 0, ridge(40)));
  assert.ok(!inView(eye, 5000, 300, 0, flat, (x) => (Math.abs(x - 50) < 3 ? 20 : 0)));
});

test('the curve of the earth hides what is low and far', () => {
  assert.ok(inView({ x: 0, y: 200, z: 0 }, 40000, 60, 0, flat));
  assert.ok(!inView({ x: 0, y: 2, z: 0 }, 40000, 60, 0, flat));
});

test('names never lie over each other, and the most worthwhile are kept', () => {
  const wanted = Array.from({ length: 30 }, (_, i) => ({ x: 60 + ((i * 137) % 900), y: 300 + ((i * 31) % 60), wide: 110, worth: i }));
  const kept = arrange(wanted, { width: 1000, most: 7 });
  assert.ok(kept.length >= 5 && kept.length <= 7);
  assert.equal(kept[0].worth, 29);
  for (const a of kept) for (const b of kept) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= 110 || Math.abs(a.y - a.row * 21 - b.y + b.row * 21) >= 40);
  assert.equal(arrange([{ x: 20, y: 300, wide: 110, worth: 1 }], { width: 1000, most: 7 }).length, 0); // half off the screen
});

test('what is said of a place', () => {
  assert.equal(about({ kind: 'peak', tall: 2967 }, 21400), '2,967 m high, 21 km away');
  assert.equal(about({ kind: 'lake', tall: 1898 }, 13000), '1,898 m above the sea');
  assert.equal(about({ kind: 'lift' }, 412), 'Lift, 400 m away');
  assert.ok(worth({ kind: 'lift' }, 5000) === 0 && worth({ kind: 'lake' }, 9000) > worth({ kind: 'peak', tall: 3305 }, 5000));
});

test('steepness is that of the whole path, and of its steepest 50 metres', () => {
  const ground = Array.from({ length: 101 }, (_, i) => 100 - (i < 50 ? 0 : Math.min(i - 50, 25) * 2)); // 200 m, level but for a 45 degree bank
  const { average, steepest } = steepness(ground, 200);
  assert.ok(Math.abs(steepest - 45) < 0.1);
  assert.ok(Math.abs(average - (Math.atan(0.25) * 180) / Math.PI) < 1e-9);
});

test('the list holds the peaks one sees from the run, at heights near those listed', { skip: !existsSync(new URL('../public/data/places.json', import.meta.url)) }, () => {
  const listed = JSON.parse(readFileSync(new URL('../public/data/places.json', import.meta.url)));
  const names = new Map(listed.map((p) => [p[0], p]));
  for (const name of ['Monument Peak', 'Freel Peak', 'Mount Tallac', 'Pyramid Peak', 'South Lake Tahoe']) assert.ok(names.has(name), name);
  const [, kind, x, z, tall] = names.get('Mount Tallac');
  assert.ok(kind === 'peak' && tall === 2967 && x < -10000 && Math.abs(z) < 15000);
  const lake = { level: 1898, minX: -5000, maxX: 0, minZ: -5000, maxZ: 0 };
  const all = gather(listed, [{ name: 'A lift', ends: [[0, 0], [100, 0]] }], lake, () => 1800);
  const kept = listed.filter((p) => p[4] === null || Math.abs(p[4] - 1800) <= 60); // on level ground at 1,800 m, few peaks are where they should be
  assert.equal(all.length, kept.length + 2 + 4);
});
