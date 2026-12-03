import { config } from '../config.js';
import { fetchJson, mapLimit } from '../lib/http.js';
import { lineLength, resample } from '../lib/geo.js';
import { mockOsm } from './mock.js';
import { streetLevelParts } from '../evaluate/metrics.js';

const HIGHWAY_RE = '^(trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|pedestrian|footway|path|cycleway|steps|track|bridleway|corridor)$';
const AMENITY_RE = '^(restaurant|cafe|pub|bar|fast_food|pharmacy|police|hospital|clinic|fuel|cinema|theatre|nightclub|bank|atm|library|community_centre|toilets)$';

/**
 * Street segments and points of interest within `radius` metres of each route,
 * using one Overpass `around` query per route (small queries succeed far more
 * often on the public servers than one big one, and a failure only affects that route).
 * Returns { byRoute: { [routeId]: { ways, pois } | null }, errors, endpoints }.
 * A null entry means "no OSM data for this route", never "no streets / no shops".
 */
export async function getOsmNearRoutes(routes, { radius = 25, withPois = true, budgetMs = 60000 } = {}) {
  if (config.demo) {
    const all = mockOsm(routes);
    return { byRoute: Object.fromEntries(routes.map((r) => [r.id, all])), errors: [], endpoints: ['demo'] };
  }
  const byRoute = {};
  const errors = [];
  const endpoints = new Set();
  const deadline = Date.now() + budgetMs;
  // At most two queries at a time: public Overpass servers allow very few slots per client.
  await mapLimit(routes, 2, async (route) => {
    const parts = streetLevelParts(route);
    if (!parts.length) {
      byRoute[route.id] = { ways: [], pois: [] };
      return;
    }
    if (Date.now() > deadline) {
      byRoute[route.id] = null;
      errors.push(`${route.id}: skipped, OSM time budget used up`);
      return;
    }
    try {
      const { data, endpoint } = await queryOverpass(buildQuery(parts, radius, withPois), deadline);
      endpoints.add(endpoint);
      byRoute[route.id] = parse(data);
    } catch (err) {
      byRoute[route.id] = null;
      errors.push(`${route.id}: ${err.message}`);
    }
  });
  if (Object.values(byRoute).every((v) => v === null)) throw new Error(errors[0] ?? 'Overpass failed');
  return { byRoute, errors, endpoints: [...endpoints] };
}

function buildQuery(parts, radius, withPois) {
  const lines = parts.map((coords) => {
    const len = lineLength(coords);
    // ≤ ~80 vertices per line keeps the query cheap; `around` follows the polyline.
    const pts = resample(coords, Math.max(30, len / 80));
    return pts.map(([lng, lat]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join(',');
  });
  const wayClauses = lines.map((l) => `way["highway"~"${HIGHWAY_RE}"](around:${radius},${l});`).join('\n');
  const poiClauses = withPois
    ? lines.map((l) => `node["amenity"~"${AMENITY_RE}"](around:60,${l});node["shop"](around:60,${l});`).join('\n')
    : '';
  // Note: nodes need `out body` (the default); `out tags` would drop their coordinates.
  return `[out:json][timeout:25];
(
${wayClauses}
);
out tags geom;
(
${poiClauses}
);
out body;`;
}

function parse(data) {
  const ways = [];
  const pois = [];
  for (const el of data.elements ?? []) {
    if (el.type === 'way' && el.geometry) {
      ways.push({ id: el.id, tags: el.tags ?? {}, coords: el.geometry.map((g) => [g.lon, g.lat]) });
    } else if (el.type === 'node' && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
      const t = el.tags ?? {};
      pois.push({ id: el.id, lng: el.lon, lat: el.lat, kind: t.amenity || (t.shop ? 'shop' : 'other'), name: t.name ?? '', tags: t });
    }
  }
  return { ways, pois };
}

/**
 * Try each configured Overpass endpoint in turn. A response only counts if it is
 * JSON *and* carries no runtime-error remark: Overpass reports timeouts and
 * out-of-memory as HTTP 200 with a `remark` and partial (or no) elements, and
 * some mirrors serve HTML error pages with HTTP 200.
 */
// Endpoints that just failed are skipped for a few minutes instead of being retried
// for every route of every request.
const COOLDOWN_MS = 5 * 60e3;
const coolingUntil = new Map();

async function queryOverpass(query, deadline = Infinity) {
  const errors = [];
  const now = Date.now();
  const candidates = config.overpassUrls.filter((u) => (coolingUntil.get(u) ?? 0) <= now);
  // If everything is cooling down, try them all anyway rather than giving up.
  for (const url of candidates.length ? candidates : config.overpassUrls) {
    const remaining = deadline - Date.now();
    if (remaining < 3000) {
      errors.push('time budget used up');
      break;
    }
    try {
      const data = await fetchJson(url, {
        method: 'POST',
        body: new URLSearchParams({ data: query }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeoutMs: Math.min(40000, remaining),
        ttlMs: 6 * 3600e3,
        retries: 0, // fail over to the next mirror instead
      });
      if (!Array.isArray(data.elements)) throw new Error('response has no elements');
      if (data.remark && /error|timed out|out of memory/i.test(data.remark)) throw new Error(`Overpass: ${data.remark.slice(0, 160)}`);
      coolingUntil.delete(url);
      return { data, endpoint: new URL(url).host };
    } catch (err) {
      coolingUntil.set(url, Date.now() + COOLDOWN_MS);
      errors.push(err.message);
      console.warn(`[osm] ${new URL(url).host} failed: ${err.message}`);
    }
  }
  throw new Error(`All Overpass endpoints failed: ${errors.join(' | ')}`);
}
