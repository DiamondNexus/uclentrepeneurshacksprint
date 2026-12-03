import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPreferencesFallback as parse } from '../src/ai/fallback.js';

const cases = [
  ['Walking home from UCL to Angel late at night alone, I want well-lit busy streets', { origin: 'UCL', destination: 'Angel', mode: 'walking' }],
  ['cycle from Brixton to Bank using cycle lanes, avoiding main roads', { origin: 'Brixton', destination: 'Bank', mode: 'cycling' }],
  ['I need to get to Canary Wharf from Liverpool Street by tube', { origin: 'Liverpool Street', destination: 'Canary Wharf', mode: 'transit' }],
  ['Kings Cross to Soho in a wheelchair', { origin: 'Kings Cross', destination: 'Soho', mode: 'walking' }],
  ['take me to Covent Garden', { origin: null, destination: 'Covent Garden', mode: 'walking' }],
  ['drive from Paddington to Victoria', { origin: 'Paddington', destination: 'Victoria', mode: 'driving' }],
];

for (const [q, want] of cases) {
  test(`parses: ${q}`, () => {
    const p = parse(q);
    assert.equal(p.origin, want.origin);
    assert.equal(p.destination, want.destination);
    assert.equal(p.mode, want.mode);
  });
}

test('night + alone raises safety, lighting and busy-street priorities', () => {
  const p = parse('walking from UCL to Angel at night alone');
  assert.ok(p.priorities.safety >= 4 && p.priorities.lighting >= 4 && p.priorities.busyStreets >= 3);
  assert.equal(p.timeOfDay, 'night');
});

test('wheelchair implies step-free', () => {
  assert.equal(parse('Kings Cross to Soho in a wheelchair').constraints.stepFree, true);
});

test('"avoiding main roads" raises the quiet-roads priority', () => {
  assert.ok(parse('cycle from Brixton to Bank, avoiding main roads').priorities.quietRoads >= 4);
});
