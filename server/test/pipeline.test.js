import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.WAYFINDER_DEMO = '1';
process.env.WAYFINDER_DISABLE_AI = '1';
const { planJourney } = await import('../src/pipeline.js');

for (const query of [
  'Walking from UCL to Angel at night, well-lit streets please',
  'cycle from Brixton to Bank on cycle lanes',
  'from Liverpool Street to Canary Wharf by tube',
  'drive from Paddington to Victoria',
]) {
  test(`demo pipeline end-to-end: ${query}`, async () => {
    const out = await planJourney({ query });
    assert.ok(out.routes.length >= 2, 'several alternatives');
    assert.equal(new Set(out.routes.map((r) => r.rank)).size, out.routes.length);
    assert.ok(out.routes.some((r) => r.id === out.explanation.recommendedRouteId));
    assert.equal(out.trace.length, 6);
    assert.ok(out.trace.every((s) => s.status === 'ok'));
    for (const r of out.routes) {
      assert.ok(r.overall >= 0 && r.overall <= 100);
      assert.ok(r.coords.length > 1);
    }
  });
}

test('missing origin without device location is a helpful 422', async () => {
  await assert.rejects(planJourney({ query: 'take me to Soho' }), (e) => e.status === 422 && /starting from/.test(e.message));
});

test('device location is used when no origin is given', async () => {
  const out = await planJourney({ query: 'take me to Soho', userLocation: { lat: 51.5246, lng: -0.134 } });
  assert.equal(out.origin.source, 'device');
});

test('places outside London are rejected', async () => {
  await assert.rejects(planJourney({ query: 'from UCL to 53.48,-2.24' }), (e) => e.status === 422 && /outside London/.test(e.message));
});

test('preferences can be supplied directly (re-ranking)', async () => {
  const first = await planJourney({ query: 'from UCL to Angel' });
  const prefs = { ...first.preferences, priorities: { ...first.preferences.priorities, speed: 0, lighting: 5 } };
  const again = await planJourney({ preferences: prefs });
  assert.equal(again.ai.extraction, 'user');
  assert.equal(again.preferences.priorities.lighting, 5);
});
