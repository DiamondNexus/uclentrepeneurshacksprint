import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDarkAt, sunElevation } from '../src/lib/sun.js';

const london = [51.5074, -0.1278];

test('London: dark at 18:00 GMT in December, light at noon', () => {
  assert.equal(isDarkAt(new Date('2026-12-03T18:00:00Z'), ...london), true);
  assert.equal(isDarkAt(new Date('2026-12-03T12:00:00Z'), ...london), false);
});

test('London: still light at 20:30 BST in June', () => {
  assert.equal(isDarkAt(new Date('2026-06-21T19:30:00Z'), ...london), false);
  assert.equal(isDarkAt(new Date('2026-06-21T22:30:00Z'), ...london), true);
});

test('midsummer noon elevation is about 62°', () => {
  const el = sunElevation(new Date('2026-06-21T12:02:00Z'), ...london);
  assert.ok(Math.abs(el - 62) < 1, `got ${el}`);
});
