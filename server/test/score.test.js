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
].map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes, osm: { ways, pois } }) }));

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
  const rs = routes.map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes: [], osm: { ways: steps, pois: [] } }) }));
  const out = scoreRoutes(rs, { mode: 'walking', priorities: {}, constraints: { stepFree: true } });
  const a = out.routes.find((r) => r.id === 'r1');
  assert.ok(a.flags.some((f) => f.type === 'constraint'));
  assert.equal(out.routes.find((r) => r.rank === 1).id, 'r2');
});

// --- Missing data must never look like good news ------------------------------------

test('unavailable crime data gives no safety score, not a perfect one', () => {
  const rs = routes.map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes: null, osm: { ways, pois } }) }));
  const out = scoreRoutes(rs, { mode: 'walking', priorities: { safety: 5 } });
  for (const r of out.routes) {
    assert.equal(r.scores.safety, null);
    assert.match(r.missing.safety, /unavailable/);
    assert.ok(r.flags.some((f) => f.type === 'data'));
  }
  assert.deepEqual(out.unscoredPriorities.map((u) => u.dimension), ['safety']);
});

test('crime data missing for part of a route makes its safety score unknown', () => {
  const uncovered = [[-0.131, 51.519, -0.12, 51.521]]; // covers route A only
  const rs = routes.map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes: [], crimeUncovered: uncovered, osm: { ways, pois } }) }));
  const [a, b] = rs.map((r) => r.metrics.crime);
  assert.equal(a.complete, false);
  assert.equal(b.complete, true);
  const out = scoreRoutes(rs, { mode: 'walking', priorities: { safety: 5 } });
  assert.equal(out.routes[0].scores.safety, null);
  assert.ok(out.routes[1].scores.safety > 0);
});

test('unavailable OSM data gives no lighting, busy-street or step-free score', () => {
  const rs = routes.map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes, osm: null }) }));
  const out = scoreRoutes(rs, { mode: 'walking', priorities: { lighting: 5, busyStreets: 5 } });
  for (const r of out.routes) {
    for (const k of ['lighting', 'busyStreets', 'quietRoads', 'accessibility']) assert.equal(r.scores[k], null, k);
  }
});

test('unknown lighting earns no credit, and mostly-unknown lighting is not scored', () => {
  const untagged = [{ id: 3, tags: { highway: 'residential' }, coords: lineA }];
  const [m] = [routes[0]].map((r) => evaluateRoute(r, { crimes: [], osm: { ways: untagged, pois: [] } }));
  assert.equal(m.lighting.litFraction, 0);
  assert.equal(m.lighting.unknownFraction, 1);
  const out = scoreRoutes([{ ...routes[0], metrics: m }], { mode: 'walking', priorities: { lighting: 5 } });
  assert.equal(out.routes[0].scores.lighting, null);
});

test('a separately mapped lit pavement next to an unlit-tagged road counts as lit and not as an isolated path', () => {
  const sidewalk = [
    { id: 4, tags: { highway: 'residential', name: 'Some Road' }, coords: lineA },
    { id: 5, tags: { highway: 'footway', footway: 'sidewalk', lit: 'yes' }, coords: lineA.map(([x, y]) => [x, y + 0.00008]) },
  ];
  const m = evaluateRoute(routes[0], { crimes: [], osm: { ways: sidewalk, pois: [] } });
  assert.equal(m.lighting.litFraction, 1);
  assert.equal(m.streets.isolatedPathFraction, 0);
  assert.deepEqual(m.streets.mainStreets, ['Some Road']);
});

test('unavailable TfL status is not treated as "no disruptions"', () => {
  const t = { id: 't1', mode: 'transit', coords: lineA, distance: 1000, duration: 600, lines: ['central'], legs: [{ mode: 'tube', line: 'Central', lineIds: ['central'], duration: 600, coords: lineA, disruptions: [] }] };
  const rs = [{ ...t, metrics: evaluateRoute(t, { crimes: [], osm: { ways, pois }, disruptions: null }) }];
  const out = scoreRoutes(rs, { mode: 'transit', priorities: { reliability: 5 } });
  assert.equal(out.routes[0].scores.reliability, null);
  const ok = scoreRoutes([{ ...t, metrics: evaluateRoute(t, { crimes: [], osm: { ways, pois }, disruptions: [] }) }], { mode: 'transit', priorities: {} });
  assert.equal(ok.routes[0].scores.reliability, 100);
});

test('a route missing data is ranked on the worst alternative, never lifted by the gap', () => {
  // r1 has no OSM data; r2 has OSM data with poor busy-street/lighting scores.
  const poor = { ways: [{ id: 7, tags: { highway: 'footway', lit: 'no' }, coords: lineB }], pois: [] };
  const rs = [
    { ...routes[0], metrics: evaluateRoute(routes[0], { crimes: [], osm: null }) },
    { ...routes[1], metrics: evaluateRoute(routes[1], { crimes: [], osm: poor }) },
  ];
  rs[1].metrics.duration = rs[0].metrics.duration; // equal speed, so only the gap could separate them
  const out = scoreRoutes(rs, { mode: 'walking', priorities: { speed: 3, lighting: 5, busyStreets: 5 } });
  const [a, b] = out.routes;
  assert.equal(a.scores.lighting, null);
  for (const k of ['busyStreets', 'lighting']) assert.ok(a.rankedOnWorstCase.includes(k), k);
  assert.ok(a.overall <= b.overall, `missing-data route scored ${a.overall} vs ${b.overall}`);
});
