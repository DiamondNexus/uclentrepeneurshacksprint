import { config } from '../config.js';
import { fetchJson, mapLimit } from '../lib/http.js';
import { haversine, lineLength, offsetPoint, overlapFraction } from '../lib/geo.js';
import { mockRoute } from './mock.js';

// Modes Wayfinder understands. "transit" is handled by the TfL provider.
export const MODES = ['walking', 'cycling', 'driving', 'transit'];

const OSRM_PROFILE = { walking: 'routed-foot', cycling: 'routed-bike', driving: 'routed-car' };
const ORS_PROFILE = { walking: 'foot-walking', cycling: 'cycling-regular', driving: 'driving-car' };

/**
 * Generate up to `max` meaningfully different routes between two points.
 * Each route: { id, mode, coords:[[lng,lat]...], distance (m), duration (s), source }.
 */
export async function getRoutes(origin, destination, mode, { max = 4 } = {}) {
  if (mode === 'transit') throw new Error('Use getTransitRoutes for public transport');
  const from = [origin.lng, origin.lat];
  const to = [destination.lng, destination.lat];

  let routes = [];
  if (config.demo) {
    routes = [mockRoute(from, to, mode, 0)];
  } else if (config.orsApiKey) {
    routes = await orsRoutes(from, to, mode).catch((e) => (console.warn('[routing] ORS failed:', e.message), []));
  }
  if (!routes.length && !config.demo) routes = await osrmRoutes([from, to], mode);
  if (!routes.length) throw Object.assign(new Error('No route found between those places.'), { status: 422 });

  // Routing engines often return only one or two alternatives for short urban trips.
  // Diversify by forcing the route through points offset either side of the midpoint.
  if (routes.length < max) {
    const base = routes[0].coords;
    const straight = haversine(from, to);
    const offset = Math.min(1200, Math.max(150, straight * 0.2));
    const vias = [
      offsetPoint(base, 0.5, offset),
      offsetPoint(base, 0.5, -offset),
      offsetPoint(base, 0.35, offset * 0.6),
      offsetPoint(base, 0.65, -offset * 0.6),
    ];
    const extra = await mapLimit(vias, 2, async (via, i) => {
      try {
        if (config.demo) return mockRoute(from, to, mode, i + 1, via);
        const [r] = await osrmRoutes([from, via, to], mode, { alternatives: false });
        return r ?? null;
      } catch {
        return null;
      }
    });
    for (const r of extra) {
      if (!r || routes.length >= max) continue;
      // Reject near-duplicates and silly detours (> 60% longer than the shortest).
      if (r.distance > routes[0].distance * 1.6) continue;
      if (routes.some((x) => overlapFraction(r.coords, x.coords) > 0.85)) continue;
      routes.push(r);
    }
  }
  return routes.slice(0, max).map((r, i) => ({ ...r, id: `r${i + 1}`, mode }));
}

async function osrmRoutes(points, mode, { alternatives = true } = {}) {
  const coordStr = points.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const url = `${config.osrmBase}/${OSRM_PROFILE[mode]}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=false&alternatives=${alternatives ? 3 : 'false'}`;
  const data = await fetchJson(url, { ttlMs: 3600e3, timeoutMs: 12000 });
  if (data.code !== 'Ok') throw new Error(`OSRM: ${data.code} ${data.message ?? ''}`);
  return data.routes.map((r) => ({
    coords: r.geometry.coordinates,
    distance: r.distance,
    duration: r.duration,
    source: 'osrm',
  }));
}

async function orsRoutes(from, to, mode) {
  const url = `https://api.openrouteservice.org/v2/directions/${ORS_PROFILE[mode]}/geojson`;
  const body = JSON.stringify({
    coordinates: [from, to],
    alternative_routes: { target_count: 3, weight_factor: 1.6, share_factor: 0.6 },
  });
  const data = await fetchJson(url, {
    method: 'POST',
    body,
    headers: { Authorization: config.orsApiKey, 'Content-Type': 'application/json' },
    ttlMs: 3600e3,
  });
  return data.features.map((f) => ({
    coords: f.geometry.coordinates,
    distance: f.properties.summary.distance,
    duration: f.properties.summary.duration,
    source: 'openrouteservice',
  }));
}

/** Total length helper re-exported for callers that build routes themselves. */
export { lineLength };
