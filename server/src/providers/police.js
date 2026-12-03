import { config } from '../config.js';
import { fetchJson, mapLimit } from '../lib/http.js';
import { bbox, padBbox, resample } from '../lib/geo.js';
import { mockCrimes } from './mock.js';

const BASE = 'https://data.police.uk/api';
const TILE_DEG_LAT = 0.009; // ~1 km
const MAX_TILES = 24;

// Categories most relevant to personal safety while travelling.
export const PERSONAL_SAFETY_CATEGORIES = new Set([
  'violent-crime',
  'robbery',
  'theft-from-the-person',
  'public-order',
  'possession-of-weapons',
  'anti-social-behaviour',
]);

let latestMonthCache = null;

export async function latestCrimeMonth() {
  if (config.demo) return '2026-09';
  if (latestMonthCache && latestMonthCache.expires > Date.now()) return latestMonthCache.value;
  const dates = await fetchJson(`${BASE}/crimes-street-dates`, { ttlMs: 6 * 3600e3 });
  const value = dates[0]?.date;
  latestMonthCache = { value, expires: Date.now() + 6 * 3600e3 };
  return value;
}

/**
 * Street-level crimes near any of the given routes for the latest published month.
 * The area is split into ~1 km tiles and only tiles the routes pass through are fetched,
 * which keeps each request under the API's 10,000-crime cap.
 * Returns { month, crimes:[{ id, category, lng, lat, street }] }.
 */
export async function getCrimesNearRoutes(routes) {
  const month = await latestCrimeMonth();
  if (config.demo) return { month, crimes: mockCrimes(routes) };

  const [w, s, e, n] = padBbox(bbox(routes.map((r) => r.coords)), 80);
  const dLat = TILE_DEG_LAT;
  const dLng = TILE_DEG_LAT / Math.cos(((s + n) / 2) * (Math.PI / 180));
  const samples = routes.flatMap((r) => resample(r.coords, 100));
  const tiles = new Map();
  for (const [lng, lat] of samples) {
    const ix = Math.floor((lng - w) / dLng);
    const iy = Math.floor((lat - s) / dLat);
    // include neighbours so crimes just across a tile edge are still captured
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = ix + dx, y = iy + dy;
      if (x < 0 || y < 0 || w + x * dLng > e || s + y * dLat > n) continue;
      tiles.set(`${x}:${y}`, [x, y]);
    }
  }
  const tileList = [...tiles.values()].slice(0, MAX_TILES);

  const results = await mapLimit(tileList, 4, async ([x, y]) => {
    const tw = w + x * dLng, ts = s + y * dLat, te = tw + dLng, tn = ts + dLat;
    const poly = [[tn, tw], [tn, te], [ts, te], [ts, tw]].map(([la, lo]) => `${la.toFixed(5)},${lo.toFixed(5)}`).join(':');
    try {
      return await fetchJson(`${BASE}/crimes-street/all-crime?poly=${poly}&date=${month}`, { ttlMs: 24 * 3600e3 });
    } catch (err) {
      console.warn('[police] tile failed:', err.message);
      return [];
    }
  });

  const seen = new Set();
  const crimes = [];
  for (const list of results) {
    for (const c of list) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      crimes.push({
        id: c.id,
        category: c.category,
        lng: Number(c.location.longitude),
        lat: Number(c.location.latitude),
        street: c.location.street?.name ?? '',
      });
    }
  }
  return { month, crimes };
}
