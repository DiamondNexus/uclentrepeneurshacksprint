import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversine, lineLength, overlapFraction, projector, resample, SegmentGrid } from '../src/lib/geo.js';

const kingsCross = [-0.124, 51.5308];
const angel = [-0.1057, 51.5322];

test('haversine gives the right order of magnitude for King’s Cross → Angel', () => {
  const d = haversine(kingsCross, angel);
  assert.ok(d > 1200 && d < 1350, `got ${d}`);
});

test('resample keeps endpoints and spaces points evenly', () => {
  const pts = resample([kingsCross, angel], 100);
  assert.deepEqual(pts[0], kingsCross);
  assert.deepEqual(pts.at(-1), angel);
  for (let i = 1; i < pts.length - 1; i++) assert.ok(Math.abs(haversine(pts[i - 1], pts[i]) - 100) < 1);
  assert.ok(Math.abs(lineLength(pts) - haversine(kingsCross, angel)) < 1);
});

test('SegmentGrid.nearest finds segments within range only', () => {
  const proj = projector(51.53);
  const g = new SegmentGrid(50);
  g.insert(proj.toXY(kingsCross), proj.toXY(angel), 'road');
  const near = proj.toXY([-0.115, 51.5317]);
  const hit = g.nearest(near, 30);
  assert.equal(hit?.item.data, 'road');
  assert.equal(g.nearest(proj.toXY([-0.115, 51.535]), 30), null);
});

test('overlapFraction distinguishes identical and separate lines', () => {
  const a = [kingsCross, angel];
  const b = [[-0.124, 51.535], [-0.1057, 51.536]];
  assert.ok(overlapFraction(a, a) > 0.99);
  assert.equal(overlapFraction(a, b), 0);
});
