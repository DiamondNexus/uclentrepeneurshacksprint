import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRoute } from '../src/evaluate/metrics.js';
import { scoreRoutes } from '../src/evaluate/score.js';

// Two parallel 1 km routes: A is fast but unlit with crime, B is longer, lit and quiet.
const lineA = [[-0.13, 51.52], [-0.1156, 51.52]];
const lineB = [[-0.13, 51.523], [-0.1156, 51.523]];
const ways = [
  { id: 1, tags: { highway: 'footway', lit: 'no' }, coords: lineA },
  { id: 2, tags: { highway: 'secondary', lit: 'yes', name: 'Lit Road' }, coords: lineB },
];
const crimes = Array.from({ length: 20 }, (_, i) => ({ id: i, category: 'violent-crime', lng: -0.129 + i * 0.0006, lat: 51.5201, street: 'On or near Dark Path' }));
const pois = Array.from({ length: 15 }, (_, i) => ({ id: i, lng: -0.129 + i * 0.0008, lat: 51.5232, kind: 'shop', tags: {} }));

const routes = [
  { id: 'r1', mode: 'walking', coords: lineA, distance: 1000, duration: 720 },
  { id: 'r2', mode: 'walking', coords: lineB, distance: 1100, duration: 900 },
].map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes, ways, pois }) }));

test('metrics pick up lighting, crime and amenities', () => {
  const [a, b] = routes.map((r) => r.metrics);
  assert.equal(a.lighting.unlitFraction, 1);
  assert.equal(b.lighting.litFraction, 1);
  assert.equal(a.crime.personalSafety, 20);
  assert.equal(b.crime.personalSafety, 0);
  assert.equal(b.amenities.count, 15);
  assert.equal(a.streets.isolatedPathFraction, 1);
  assert.deepEqual(b.streets.mainStreets, ['Lit Road']);
});

test('a speed-focused user gets the fast route; a night-time walker gets the lit one', () => {
  const fast = scoreRoutes(routes, { mode: 'walking', priorities: { speed: 5, safety: 0, lighting: 0, busyStreets: 0, quietRoads: 0, accessibility: 0 } });
  assert.equal(fast.routes.find((r) => r.rank === 1).id, 'r1');

  const night = scoreRoutes(routes, { mode: 'walking', priorities: { speed: 2, safety: 5, lighting: 5, busyStreets: 4 } }, { isDark: true });
  assert.equal(night.routes.find((r) => r.rank === 1).id, 'r2');
  assert.ok(night.notes.some((n) => /dark/.test(n)));
});

test('dimensions irrelevant to the mode get zero weight', () => {
  const { weights } = scoreRoutes(routes, { mode: 'walking', priorities: { cycleInfrastructure: 5, reliability: 5 } });
  assert.equal(weights.cycleInfrastructure, 0);
  assert.equal(weights.reliability, 0);
});

test('step-free constraint penalises routes with steps', () => {
  const steps = [{ id: 9, tags: { highway: 'steps' }, coords: lineA }];
  const rs = routes.map((r) => ({ ...r, metrics: evaluateRoute(r, { ways: steps }) }));
  const out = scoreRoutes(rs, { mode: 'walking', priorities: {}, constraints: { stepFree: true } });
  const a = out.routes.find((r) => r.id === 'r1');
  assert.ok(a.flags.some((f) => f.type === 'constraint'));
  assert.equal(out.routes.find((r) => r.rank === 1).id, 'r2');
});
