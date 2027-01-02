import assert from 'node:assert/strict';
import test from 'node:test';
import { listOf, sent } from '../src/painted.js';

test('only what changed in a list is sent, and nothing when nothing is used', () => {
  const list = listOf(10, 4);
  const { version } = list;
  sent(list, 0);
  assert.equal(list.version, version);
  sent(list, 3);
  assert.equal(list.version, version + 1);
  assert.deepEqual(list.updateRanges, [{ start: 0, count: 12 }]);
  sent(list, 2); // what was asked for before doesn't pile up
  assert.deepEqual(list.updateRanges, [{ start: 0, count: 8 }]);
});

test('a list has room for one even if there are none', () => assert.equal(listOf(0, 3).count, 1));
