// Verifies the exact request Wayfinder sends to the Claude API, and how responses
// are handled, using the real SDK with a stubbed fetch (no network, no key needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { explainWithClaude, extractPreferencesWithClaude, setClientForTesting } from '../src/ai/claude.js';
import { PREFERENCES_SCHEMA } from '../src/ai/schemas.js';

function stubClient(responseBody, status = 200) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), headers: Object.fromEntries(new Headers(init.headers)), body: JSON.parse(init.body) });
    return new Response(JSON.stringify(responseBody), { status, headers: { 'content-type': 'application/json' } });
  };
  setClientForTesting(new Anthropic({ apiKey: 'test-key', fetch, maxRetries: 0 }));
  return calls;
}

const message = (text, extra = {}) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_details: null,
  usage: { input_tokens: 10, output_tokens: 10 }, ...extra,
});

const prefs = {
  origin: 'UCL', destination: 'Angel', mode: 'walking', timeOfDay: 'night',
  priorities: { speed: 2, safety: 5, lighting: 5, busyStreets: 4, cycleInfrastructure: 0, quietRoads: 1, accessibility: 1, reliability: 0, simplicity: 0 },
  constraints: { stepFree: false, maxDurationMinutes: null }, summary: 'You want to walk home.',
};

test('request: model id, structured output schema, effort, server-side fallback beta', async () => {
  const calls = stubClient(message(JSON.stringify(prefs)));
  const out = await extractPreferencesWithClaude('walk from UCL to Angel at night', { now: 'Thu 23:00', hasUserLocation: false });
  assert.deepEqual(out, prefs);
  const [{ url, headers, body }] = calls;
  assert.match(url, /\/v1\/messages(\?beta=true)?$/);
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.deepEqual(body.output_config.format.schema, PREFERENCES_SCHEMA);
  assert.equal(body.output_config.effort, 'low');
  assert.equal(body.fallbacks, 'default');
  assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(body.thinking, undefined, 'thinking must be omitted on Opus 5.5 (disabling it is a 400)');
  assert.equal(body.temperature, undefined);
});

test('schemas only use features structured outputs accept', () => {
  const walk = (node, path = '$') => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`));
    if (!node || typeof node !== 'object') return;
    for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'format']) assert.ok(!(k in node && typeof node[k] !== 'object'), `${path} uses unsupported "${k}"`);
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false, `${path} needs additionalProperties:false`);
      assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort(), `${path} must require every property`);
    }
    Object.entries(node).forEach(([k, v]) => walk(v, `${path}.${k}`));
  };
  walk(PREFERENCES_SCHEMA);
});

test('a refusal (whole fallback chain declined) raises, so the pipeline uses the rule-based fallback', async () => {
  stubClient(message('', { content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: 'x' } }));
  await assert.rejects(explainWithClaude({}), /declined: cyber/);
});

test('a truncated response raises instead of returning partial JSON', async () => {
  stubClient(message('{"recommendedRouteId": "r1", "head', { stop_reason: 'max_tokens' }));
  await assert.rejects(explainWithClaude({}), /truncated/);
});

test('a response served by a fallback model is accepted', async () => {
  const calls = stubClient(message(JSON.stringify(prefs), { model: 'claude-opus-4-8', usage: { input_tokens: 1, output_tokens: 1, iterations: [{ type: 'fallback_message' }] } }));
  const out = await extractPreferencesWithClaude('x', { now: 'now', hasUserLocation: false });
  assert.equal(out.mode, 'walking');
  assert.equal(calls.length, 1, 'fallback happens server-side in the same call');
});

test('API errors surface as typed SDK errors (pipeline falls back on them)', async () => {
  stubClient({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
  await assert.rejects(extractPreferencesWithClaude('x', { now: 'now', hasUserLocation: false }), Anthropic.AuthenticationError);
});
