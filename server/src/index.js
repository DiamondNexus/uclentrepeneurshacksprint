import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { planJourney } from './pipeline.js';
import { GAZETTEER } from './providers/gazetteer.js';
import { corsMiddleware } from './lib/cors.js';

const app = express();
const { middleware: cors, settings: corsInfo } = corsMiddleware();
// Before every route, so OPTIONS preflights are answered for all /api endpoints.
app.use('/api', cors);
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, demo: config.demo, ai: config.aiEnabled, model: config.aiEnabled ? config.anthropicModel : null, ors: Boolean(config.orsApiKey) });
});

app.get('/api/places', (_req, res) => {
  res.json(GAZETTEER.map(([name, [lng, lat]]) => ({ name, lng, lat })));
});

app.post('/api/plan', async (req, res) => {
  const { query, userLocation, preferences } = req.body ?? {};
  if (typeof query !== 'string' && !preferences) return res.status(400).json({ error: 'Send { query: "..." }' });
  if (typeof query === 'string' && query.length > 1000) return res.status(400).json({ error: 'Request is too long.' });
  const loc = userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng) ? userLocation : undefined;
  try {
    res.json(await planJourney({ query, userLocation: loc, preferences }));
  } catch (err) {
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? `Something went wrong: ${err.message}` : err.message, preferences: err.preferences });
  }
});

// In production, serve the built React app from the same origin.
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(config.port, () => {
  console.log(`Wayfinder API on http://localhost:${config.port}  (demo: ${config.demo}, AI: ${config.aiEnabled ? config.anthropicModel : 'off — rule-based fallback'})`);
  console.log(`CORS: ${corsInfo.allowAll ? 'any origin (development only)' : [...corsInfo.exact, ...(corsInfo.patterns ? [`${corsInfo.patterns} wildcard pattern(s)`] : []), ...(corsInfo.allowLocalhost ? ['localhost'] : [])].join(', ') || 'same-origin only'}`);
});
