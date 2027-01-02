import assert from 'node:assert/strict';
import test from 'node:test';
import { KINDS, treeShape } from '../src/foliage.js';

test('every tree stays within its picture, seen near and further off', () => {
  for (const kind of KINDS)
    for (const [pieces, fewer] of [[2, 0], [0, 0], [1, 1], [0, 1]]) { // near and far, on a desktop and on a phone
      const g = treeShape(kind, pieces, fewer);
      const p = g.getAttribute('position');
      let [out, top] = [0, 0];
      for (let i = 0; i < p.count; i++) {
        assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)));
        out = Math.max(out, Math.hypot(p.getX(i), p.getZ(i)));
        top = Math.max(top, p.getY(i));
      }
      assert.ok(out < 1.5 && out > 0.5, `reaches ${out}`);
      assert.ok(top < 1.01, `as high as ${top}`); // the top of its board is left empty
      const index = g.getIndex().array;
      assert.ok(index.every((i) => i < p.count));
    }
});

test('the shape for further off has far fewer faces', () => {
  for (const kind of KINDS.filter((k) => !k.dead)) assert.ok(treeShape(kind, 0).getIndex().count < treeShape(kind).getIndex().count * 0.45);
});
