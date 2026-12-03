// Live integration check: calls every external service through Wayfinder's own
// provider code, one at a time, and reports what came back.
//   npm run check:live            (from the repo root)
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../src/config.js';
import { geocode } from '../src/providers/geocode.js';
import { getRoutes } from '../src/providers/routing.js';
import { getLineDisruptions, getTransitRoutes } from '../src/providers/tfl.js';
import { getCrimesNearRoutes, latestCrimeMonth } from '../src/providers/police.js';
import { getOsmNearRoutes } from '../src/providers/osm.js';
import { getWeather } from '../src/providers/weather.js';
import { explainWithClaude, extractPreferencesWithClaude } from '../src/ai/claude.js';
import { PREFERENCES_SCHEMA } from '../src/ai/schemas.js';

if (config.demo) {
  console.error('WAYFINDER_DEMO is set: unset it to check live integrations.');
  process.exit(1);
}

const results = [];
async function check(name, fn) {
  const t = performance.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Math.round(performance.now() - t), detail });
    console.log(`✔ ${name} (${Math.round(performance.now() - t)} ms): ${detail}`);
  } catch (err) {
    results.push({ name, ok: false, ms: Math.round(performance.now() - t), detail: err.message });
    console.log(`✘ ${name}: ${err.message}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const ucl = { lat: 51.5246, lng: -0.134 };
const angel = { lat: 51.5322, lng: -0.1057 };
let walkRoutes = [];

await check('Nominatim geocoding', async () => {
  const a = await geocode('Angel');
  const b = await geocode('British Museum');
  assert(a.source === 'nominatim' && b.source === 'nominatim', `fell back to ${a.source}/${b.source}`);
  return `Angel → ${a.lat.toFixed(4)},${a.lng.toFixed(4)}; British Museum → ${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;
});

await check('OSRM routing (foot)', async () => {
  walkRoutes = await getRoutes(ucl, angel, 'walking');
  assert(walkRoutes.every((r) => r.source === 'osrm' && r.coords.length > 10), 'unexpected route shape');
  return `${walkRoutes.length} routes: ${walkRoutes.map((r) => `${Math.round(r.distance)} m / ${Math.round(r.duration / 60)} min`).join(', ')}`;
});

await check('OSRM routing (bike)', async () => {
  const r = await getRoutes({ lat: 51.4627, lng: -0.1145 }, { lat: 51.5133, lng: -0.0886 }, 'cycling');
  return `${r.length} routes: ${r.map((x) => `${(x.distance / 1000).toFixed(1)} km / ${Math.round(x.duration / 60)} min`).join(', ')}`;
});

await check('Police.uk street crime', async () => {
  const month = await latestCrimeMonth();
  const { crimes, uncovered, tiles } = await getCrimesNearRoutes(walkRoutes.length ? walkRoutes : [{ coords: [[ucl.lng, ucl.lat], [angel.lng, angel.lat]] }]);
  assert(crimes.length > 0, 'no crimes returned for central London (suspicious)');
  return `month ${month}; ${crimes.length} crimes from ${tiles} tiles; ${uncovered.length} tiles failed`;
});

await check('Overpass (OSM streets & amenities)', async () => {
  const { byRoute, endpoints, errors } = await getOsmNearRoutes(walkRoutes.slice(0, 1));
  const { ways, pois } = Object.values(byRoute)[0] ?? { ways: [], pois: [] };
  const lit = ways.filter((w) => w.tags.lit).length;
  assert(ways.length > 0, `no ways returned ${errors.join(' | ')}`);
  assert(pois.length > 0 && pois.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)), 'POIs missing or without coordinates');
  return `via ${endpoints.join(', ')}: ${ways.length} ways (${Math.round((100 * lit) / ways.length)}% with a lit tag), ${pois.length} POIs with coordinates`;
});

await check('TfL line status', async () => {
  const d = await getLineDisruptions();
  return `${d.length} disrupted: ${d.map((x) => `${x.name} (${x.severity})`).join(', ') || 'none'}`;
});

await check('TfL Journey Planner', async () => {
  const r = await getTransitRoutes({ lat: 51.5178, lng: -0.0817 }, { lat: 51.5054, lng: -0.0195 });
  return `${r.length} distinct journeys: ${r.map((x) => `${x.legs.map((l) => l.line ?? l.mode).join('→')} ${Math.round(x.duration / 60)} min`).join('; ')}`;
});

await check('TfL Journey Planner (step-free)', async () => {
  const r = await getTransitRoutes({ lat: 51.5308, lng: -0.124 }, { lat: 51.5117, lng: -0.124 }, { stepFree: true });
  return `${r.length} journeys; stairs reported: ${r.map((x) => x.stairs).join(', ')}`;
});

await check('Open-Meteo weather', async () => {
  const w = await getWeather(ucl);
  return `${w.description}, ${w.temperature}°C, precipitation ${w.precipitation} mm`;
});

// --- Claude -------------------------------------------------------------------------
if (!config.aiEnabled) {
  results.push({ name: 'Claude API', ok: false, detail: 'skipped: ANTHROPIC_API_KEY not set' });
  console.log('– Claude API: skipped (ANTHROPIC_API_KEY not set)');
} else {
  await check('Claude model identifier', async () => {
    const m = await new Anthropic().models.retrieve(config.anthropicModel);
    return `${m.id} (${m.display_name}), context ${m.max_input_tokens ?? '?'} tokens`;
  });
  await check('Claude structured output: preference extraction', async () => {
    const p = await extractPreferencesWithClaude('Walking home from UCL to Angel late at night alone, I want well-lit busy streets', { now: 'Thursday 23:10', hasUserLocation: false });
    for (const k of PREFERENCES_SCHEMA.required) assert(k in p, `missing field ${k}`);
    assert(p.mode === 'walking', `mode was ${p.mode}`);
    assert(p.priorities.lighting >= 3 && p.priorities.safety >= 3, 'night-time priorities not raised');
    return `origin=${p.origin}, destination=${p.destination}, mode=${p.mode}, lighting=${p.priorities.lighting}, safety=${p.priorities.safety}`;
  });
  await check('Claude structured output: explanation (incl. missing data)', async () => {
    const out = await explainWithClaude({
      preferences: { mode: 'walking', weights: { speed: 3, safety: 5, lighting: 5 } },
      context: { isDark: true, unscoredPriorities: [{ dimension: 'lighting', label: 'Street lighting', reason: 'OpenStreetMap data unavailable' }], dataSources: ['OpenStreetMap: unavailable (all endpoints failed)'] },
      routes: [
        { id: 'r1', overall: 80, rank: 1, scores: { speed: 100, safety: 70, lighting: null }, noScore: { lighting: 'OpenStreetMap data unavailable' }, metrics: { durationMinutes: 30, crime: { personalSafetyIncidents: 20, complete: true } } },
        { id: 'r2', overall: 75, rank: 2, scores: { speed: 85, safety: 80, lighting: null }, noScore: { lighting: 'OpenStreetMap data unavailable' }, metrics: { durationMinutes: 35, crime: { personalSafetyIncidents: 12, complete: true } } },
      ],
    });
    assert(['r1', 'r2'].includes(out.recommendedRouteId), 'bad recommendedRouteId');
    assert(out.caveats.some((c) => /light/i.test(c)), 'missing-lighting caveat not mentioned');
    return `recommends ${out.recommendedRouteId}: "${out.headline}"; caveats: ${out.caveats.length}`;
  });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
