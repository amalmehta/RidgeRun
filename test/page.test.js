import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('a hidden panel stays hidden, though some are laid out by a stronger rule', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
});
