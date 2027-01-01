import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('a hidden panel stays hidden, though some are laid out by a stronger rule', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
});

test('no two things on the page share a name', () => {
  const ids = [...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});
