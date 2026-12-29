import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { INSIDE, listRuns } from '../src/runs.js';

const trails = JSON.parse(readFileSync(new URL('../public/data/trails.json', import.meta.url)));
const near = JSON.parse(readFileSync(new URL('../public/data/terrain.json', import.meta.url))).tiers[0];
const inset = (x, z) => Math.min(x - near.x, near.x + near.width - 1 - x, z - near.z, near.z + near.height - 1 - z);
const slope = (x, z) => 3000 + z * 0.2; // the mountain falls to the north

test('every run offered is named once, goes downhill and stays on the detailed snow', () => {
  const runs = listRuns(trails, { inset }, slope);
  assert.ok(runs.length > 12);
  assert.equal(new Set(runs.map((r) => r.name)).size, runs.length);
  for (const r of runs.slice(1)) {
    assert.ok(slope(...r.line[0]) > slope(...r.line.at(-1)), r.name);
    assert.ok(r.line.every((p) => inset(...p) >= INSIDE - 1), r.name);
    assert.ok(r.length >= 250 && r.line.length < 2000);
  }
});

test('Ridge Run comes first, exactly as mapped', () => {
  const [first] = listRuns(trails, { inset }, slope);
  assert.equal(first.name, 'Ridge Run');
  assert.equal(first.line, trails.ridgeRun);
});

test('a run mapped from below a crest starts on the crest', () => {
  const line = Array.from({ length: 21 }, (_, i) => [near.x + 1000, near.z + 1000 + i * 25]);
  const top = near.z + 1040;
  const hump = (x, z) => 3000 - Math.abs(z - top) * 0.3;
  const [, run] = listRuns({ ridgeRun: trails.ridgeRun, runs: [{ name: 'Humped', level: 'easy', line }] }, { inset }, hump);
  assert.ok(Math.abs(run.line[0][1] - top) < 3, `${run.line[0][1] - top}`);
  assert.equal(run.length, 460);
});
