// The Wayfinder pipeline:
// 1 input → 2 preference extraction → 3 data retrieval → 4 route generation
// → 5 deterministic evaluation → 6 AI analysis.
import { config } from './config.js';
import { geocode, isInLondon } from './providers/geocode.js';
import { getRoutes, MODES } from './providers/routing.js';
import { getLineDisruptions, getTransitRoutes } from './providers/tfl.js';
import { getCrimesNearRoutes } from './providers/police.js';
import { getOsmNearRoutes } from './providers/osm.js';
import { getWeather } from './providers/weather.js';
import { isDarkAt } from './lib/sun.js';
import { evaluateRoute } from './evaluate/metrics.js';
import { DEFAULT_PRIORITIES, scoreRoutes } from './evaluate/score.js';
import { describeAiError, explainWithClaude, extractPreferencesWithClaude } from './ai/claude.js';
import { explainFallback, extractPreferencesFallback } from './ai/fallback.js';

const londonTime = () =>
  new Date().toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'long', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'long' });

export function normalisePreferences(raw = {}) {
  const priorities = { ...DEFAULT_PRIORITIES };
  for (const [k, v] of Object.entries(raw.priorities ?? {})) {
    if (k in priorities && Number.isFinite(Number(v))) priorities[k] = Math.max(0, Math.min(5, Math.round(Number(v))));
  }
  const max = raw.constraints?.maxDurationMinutes;
  return {
    origin: raw.origin?.trim?.() || null,
    destination: raw.destination?.trim?.() || null,
    mode: MODES.includes(raw.mode) ? raw.mode : 'walking',
    timeOfDay: raw.timeOfDay ?? 'now',
    priorities,
    constraints: {
      stepFree: Boolean(raw.constraints?.stepFree),
      maxDurationMinutes: Number.isFinite(Number(max)) && Number(max) > 0 ? Number(max) : null,
    },
    summary: raw.summary ?? '',
  };
}

class Trace {
  steps = [];
  async run(step, fn) {
    const t = performance.now();
    try {
      const out = await fn();
      this.steps.push({ step, ms: Math.round(performance.now() - t), status: 'ok', detail: out?.__detail });
      return out;
    } catch (err) {
      this.steps.push({ step, ms: Math.round(performance.now() - t), status: 'error', detail: err.message });
      throw err;
    }
  }
}

const settle = async (name, promise, describe = () => 'ok') => {
  try {
    const value = await promise;
    return { value, source: { name, status: 'ok', detail: describe(value) } };
  } catch (err) {
    console.warn(`[${name}]`, err.message);
    return { value: null, source: { name, status: 'unavailable', detail: err.message } };
  }
};

/**
 * @param {object} input
 * @param {string} input.query                 natural-language request
 * @param {{lat:number,lng:number}} [input.userLocation]  device location, used when no origin given
 * @param {object} [input.preferences]          skip extraction and use these (e.g. after the user tweaks sliders)
 */
export async function planJourney({ query, userLocation, preferences: given }) {
  const trace = new Trace();
  const ai = { extraction: null, explanation: null, errors: [] };

  // 2. Preference extraction ----------------------------------------------------------
  let prefs = await trace.run('Understand request', async () => {
    if (given) {
      ai.extraction = 'user';
      return normalisePreferences(given);
    }
    if (!query?.trim()) throw Object.assign(new Error('Tell Wayfinder where you want to go.'), { status: 400 });
    if (config.aiEnabled) {
      try {
        const p = await extractPreferencesWithClaude(query, { now: londonTime(), hasUserLocation: Boolean(userLocation) });
        ai.extraction = 'claude';
        return normalisePreferences(p);
      } catch (err) {
        ai.errors.push(`extraction: ${describeAiError(err)}`);
      }
    }
    ai.extraction = 'rules';
    return normalisePreferences(extractPreferencesFallback(query));
  });

  if (!prefs.destination) throw Object.assign(new Error("I couldn't tell where you want to go. Try something like “from King's Cross to Soho”."), { status: 422, preferences: prefs });

  // Geocode ---------------------------------------------------------------------------
  const [origin, destination] = await trace.run('Find places', async () => {
    const o = prefs.origin
      ? await geocode(prefs.origin)
      : userLocation
        ? { name: 'Your location', lat: userLocation.lat, lng: userLocation.lng, source: 'device' }
        : null;
    if (!o) throw Object.assign(new Error('Where are you starting from? Add “from …” or share your location.'), { status: 422, preferences: prefs });
    const d = await geocode(prefs.destination);
    for (const p of [o, d]) {
      if (!isInLondon(p)) throw Object.assign(new Error(`${p.name} is outside London. Wayfinder currently covers Greater London only.`), { status: 422 });
    }
    return [o, d];
  });

  // 4. Route generation -----------------------------------------------------------------
  const routes = await trace.run('Generate routes', () =>
    prefs.mode === 'transit'
      ? getTransitRoutes(origin, destination, { stepFree: prefs.constraints.stepFree })
      : getRoutes(origin, destination, prefs.mode),
  );

  // 3. Data retrieval (in parallel; each source can fail independently) -----------------
  const needsStreetData = prefs.mode !== 'driving';
  const [crimeRes, osmRes, tflRes, weatherRes] = await trace.run('Gather evidence', () =>
    Promise.all([
      needsStreetData
        ? settle('Police.uk crime data', getCrimesNearRoutes(routes), (v) =>
            `${v.crimes.length} crimes in ${v.month}${v.uncovered.length ? `; ${v.uncovered.length} of ${v.tiles} areas could not be fetched` : ''}`)
        : null,
      settle('OpenStreetMap streets & amenities', getOsmNearRoutes(routes), (v) => {
        const got = Object.values(v.byRoute).filter(Boolean);
        return `${got.reduce((n, o) => n + o.ways.length, 0)} street segments, ${got.reduce((n, o) => n + o.pois.length, 0)} places for ${got.length}/${routes.length} routes (via ${v.endpoints.join(', ')})${v.errors.length ? `; failed: ${v.errors.join(' | ')}` : ''}`;
      }),
      prefs.mode === 'transit' ? settle('TfL line status', getLineDisruptions(), (v) => `${v.length} line(s) disrupted`) : null,
      settle('Open-Meteo weather', getWeather(origin), (v) => `${v.description}, ${v.temperature}°C`),
    ]),
  );
  if (crimeRes?.value?.uncovered.length) crimeRes.source.status = 'partial';
  if (osmRes.value?.errors.length) osmRes.source.status = 'partial';
  const dataSources = [
    { name: 'Routing', status: 'ok', detail: `${routes.length} route(s) from ${routes[0].source}` },
    ...[crimeRes, osmRes, tflRes, weatherRes].filter(Boolean).map((r) => r.source),
  ];
  // null = unavailable. Never substitute an empty list: that would read as "no crime",
  // "no unlit streets" or "no disruptions".
  const crimes = crimeRes?.value?.crimes ?? null;
  const crimeUncovered = crimeRes?.value?.uncovered ?? [];
  const osmByRoute = osmRes.value?.byRoute ?? {};
  const disruptions = tflRes ? tflRes.value : null;
  const weather = weatherRes.value;

  // Darkness comes from the sun's position, so it doesn't depend on the weather API.
  const isDark = ['evening', 'night'].includes(prefs.timeOfDay)
    ? true
    : ['morning', 'daytime'].includes(prefs.timeOfDay)
      ? false
      : isDarkAt(new Date(), origin.lat, origin.lng);
  const raining = weather ? weather.precipitation > 0.3 || /rain|shower|drizzle|thunder/.test(weather.description) : false;

  // 5. Deterministic evaluation ---------------------------------------------------------
  const scored = await trace.run('Evaluate routes', () => {
    const withMetrics = routes.map((r) => ({ ...r, metrics: evaluateRoute(r, { crimes, crimeUncovered, osm: osmByRoute[r.id] ?? null, disruptions }) }));
    return scoreRoutes(withMetrics, prefs, { isDark, raining });
  });

  // 6. AI analysis ------------------------------------------------------------------------
  const context = {
    londonTime: londonTime(),
    isDark,
    weather,
    weatherUnavailable: weather ? null : weatherRes.source.detail,
    crimeMonth: crimeRes?.value?.month ?? null,
    disruptions,
    adjustments: scored.notes,
    unscoredPriorities: scored.unscoredPriorities,
    dataSources: dataSources.map((d) => `${d.name}: ${d.status}${d.status === 'ok' ? '' : ` (${d.detail})`}`),
  };
  const evidence = {
    preferences: { ...prefs, weights: scored.weights },
    context,
    routes: scored.routes.map((r) => ({
      id: r.id,
      overall: r.overall,
      rank: r.rank,
      scores: r.scores,
      noScore: r.missing,
      flags: r.flags.map((f) => f.text),
      metrics: compactMetrics(r.metrics),
      legs: r.legs?.map((l) => ({ mode: l.mode, line: l.line, summary: l.summary, minutes: Math.round(l.duration / 60) })),
    })),
  };
  const explanation = await trace.run('Explain trade-offs', async () => {
    if (config.aiEnabled) {
      try {
        const out = await explainWithClaude(evidence);
        if (!scored.routes.some((r) => r.id === out.recommendedRouteId)) out.recommendedRouteId = scored.routes.find((r) => r.rank === 1).id;
        ai.explanation = 'claude';
        return out;
      } catch (err) {
        ai.errors.push(`explanation: ${describeAiError(err)}`);
      }
    }
    ai.explanation = 'rules';
    return explainFallback({ preferences: evidence.preferences, routes: scored.routes, context });
  });

  // Crimes worth drawing on the map: those near at least one route.
  const nearIds = new Set(scored.routes.flatMap((r) => r.metrics.crime.ids ?? []));
  const mapCrimes = (crimes ?? []).filter((c) => nearIds.has(c.id)).slice(0, 600).map(({ id, category, lng, lat, street }) => ({ id, category, lng, lat, street }));

  return {
    query,
    preferences: { ...prefs, weights: scored.weights },
    origin,
    destination,
    context,
    routes: scored.routes.map((r) => ({ ...r, metrics: { ...r.metrics, crime: { ...r.metrics.crime, ids: undefined } } })),
    crimes: mapCrimes,
    explanation,
    ai,
    dataSources,
    trace: trace.steps,
    demo: config.demo,
  };
}

function compactMetrics(m) {
  const pct = (f) => Math.round(f * 100);
  return {
    durationMinutes: Math.round(m.duration / 60),
    distanceKm: +(m.distance / 1000).toFixed(2),
    crime: m.crime.available
      ? {
          complete: m.crime.complete,
          coveragePercent: pct(m.crime.coverage),
          personalSafetyIncidents: m.crime.personalSafety,
          personalSafetyPerKm: m.crime.personalSafetyPerKm,
          allIncidents: m.crime.total,
          topCategories: Object.fromEntries(Object.entries(m.crime.byCategory).slice(0, 4)),
          hotspotStreets: m.crime.hotspotStreets,
        }
      : { available: false, reason: m.crime.reason },
    lighting: m.lighting.available
      ? { litPercent: pct(m.lighting.litFraction), unlitPercent: pct(m.lighting.unlitFraction), unknownPercent: pct(m.lighting.unknownFraction) }
      : { available: false, reason: m.lighting.reason },
    streets: m.streets.available ? { ...m.streets, coveragePercent: pct(m.streets.coverage) } : { available: false, reason: m.streets.reason },
    amenities: m.amenities,
    transit: m.transit && { ...m.transit, disruptedLines: m.transit.disruptedLines.map((d) => `${d.name}: ${d.severity}`) },
  };
}
