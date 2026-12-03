import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corsSettings } from '../src/lib/cors.js';

test('localhost is allowed in development by default', () => {
  const { isAllowed } = corsSettings({});
  assert.ok(isAllowed('http://localhost:5173'));
  assert.ok(isAllowed('http://127.0.0.1:8080'));
  assert.ok(!isAllowed('https://evil.example'));
  assert.ok(!isAllowed(undefined));
});

test('production: localhost off by default, configured origins only', () => {
  const { isAllowed } = corsSettings({ NODE_ENV: 'production', CORS_ORIGINS: 'https://wayfinder.lovable.app' });
  assert.ok(isAllowed('https://wayfinder.lovable.app'));
  assert.ok(isAllowed('https://Wayfinder.Lovable.app'));
  assert.ok(!isAllowed('http://localhost:5173'));
  assert.ok(!isAllowed('https://other.lovable.app'));
});

test('production refuses a bare "*"', () => {
  const s = corsSettings({ NODE_ENV: 'production', CORS_ORIGINS: '*' });
  assert.equal(s.allowAll, false);
  assert.ok(!s.isAllowed('https://anything.example'));
  assert.match(s.warnings[0], /not allowed in production/);
});

test('subdomain wildcard matches only that domain', () => {
  const { isAllowed } = corsSettings({ NODE_ENV: 'production', CORS_ORIGINS: 'https://*.lovable.app, https://*.lovableproject.com' });
  assert.ok(isAllowed('https://abc-123.lovable.app'));
  assert.ok(isAllowed('https://preview.abc.lovableproject.com'));
  assert.ok(!isAllowed('https://lovable.app.evil.com'));
  assert.ok(!isAllowed('https://evil-lovable.app'));
  assert.ok(!isAllowed('http://abc.lovable.app'), 'scheme must match');
});

test('trailing slashes are tolerated; junk entries are ignored with a warning', () => {
  const s = corsSettings({ CORS_ORIGINS: 'https://app.example.com/, not-an-origin', CORS_ALLOW_LOCALHOST: '0' });
  assert.ok(s.isAllowed('https://app.example.com'));
  assert.ok(!s.isAllowed('http://localhost:5173'));
  assert.equal(s.warnings.length, 1);
});
