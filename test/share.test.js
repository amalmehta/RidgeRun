import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHash, holdsRace, toHash } from '../src/share.js';

/** Someone skiing in wide curves at about 12 m/s, a place each fifth of a second. */
const trace = (n) => Array.from({ length: n }, (_, i) => [Math.sin(i / 15) * 9 - 612.4, i * 2.4 + 80]);
const run = { total: 155.21, splits: [0, ...Array.from({ length: 64 }, (_, k) => 2.31 + k * 2.37), 155.21], trace: trace(777) };

test('a race comes out of its link as it went in', async () => {
  const hash = await toHash('Ridge Run', run);
  assert.match(hash, /^race=[\w-]+$/);
  assert.ok(hash.length < 1500, `${hash.length} characters`);
  const back = await fromHash(`#${hash}`);
  assert.equal(back.run, 'Ridge Run');
  assert.equal(back.total, 155.21);
  back.splits.forEach((s, i) => assert.ok(Math.abs(s - run.splits[i]) < 0.011));
  assert.equal(back.trace.length, run.trace.length);
  back.trace.forEach(([x, z], i) => assert.ok(Math.hypot(x - run.trace[i][0], z - run.trace[i][1]) < 0.15, `${i}`));
});

test('any length of run survives, and names in any alphabet', async () => {
  for (const n of [4, 5, 6, 7, 50]) {
    const back = await fromHash(await toHash('Größe 雪', { total: 9, splits: [0, 9], trace: trace(n) }));
    assert.equal(back.trace.length, n);
    assert.equal(back.run, 'Größe 雪');
  }
});

test('a link that is cut short, altered or something else is turned down quietly', async () => {
  const hash = await toHash('Ridge Run', run);
  assert.ok(holdsRace(`#${hash}`) && !holdsRace('#map') && !holdsRace(''));
  for (const bad of ['', '#', '#race=', '#race=abc', '#race=%%%', `#${hash.slice(0, -20)}`, `#${hash.slice(0, 200)}`, `#race=${'A'.repeat(20000)}`, '#map']) assert.equal(await fromHash(bad), null, bad.slice(0, 30));
  // Whatever a changed letter does, nothing is thrown and nothing but whole numbers comes back.
  for (let k = 6; k < hash.length; k += 37) {
    const back = await fromHash(`#${hash.slice(0, k)}${hash[k] === 'A' ? 'B' : 'A'}${hash.slice(k + 1)}`);
    if (back) assert.ok(back.trace.flat().every(Number.isFinite) && back.splits.every(Number.isFinite));
  }
});

test('a small link cannot unzip into something huge', async () => {
  const stream = new Blob([new Uint8Array(5e6)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const zipped = new Uint8Array(await new Response(stream).arrayBuffer());
  const text = Buffer.from(zipped).toString('base64url');
  assert.ok(text.length < 12000);
  assert.equal(await fromHash(`#race=${text}`), null);
});

test('a link says whether the run was on a snowboard, and older links still count as skis', async () => {
  assert.equal((await fromHash(await toHash('Ridge Run', run, true))).board, true);
  assert.equal((await fromHash(await toHash('Ridge Run', run))).board, false);
});
