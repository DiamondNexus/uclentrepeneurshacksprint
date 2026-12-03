import { config } from '../config.js';
import { fetchJson, mapLimit } from '../lib/http.js';
import { bbox, padBbox, resample } from '../lib/geo.js';
import { mockCrimes } from './mock.js';

const BASE = 'https://data.police.uk/api';
const TILE_DEG_LAT = 0.009; // ~1 km
const MAX_TILES = 60;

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
 * The area is split into ~1 km tiles and only tiles the routes pass through are fetched.
 * A tile that fails (or holds more than the API's 10,000-crime cap) is split once and
 * retried; anything still missing is returned in `uncovered` so the evaluation can mark
 * affected routes as "no crime data" rather than "no crime".
 * Returns { month, crimes:[{ id, category, lng, lat, street }], uncovered:[[w,s,e,n]], tiles }.
 */
export async function getCrimesNearRoutes(routes) {
  const month = await latestCrimeMonth();
  if (!month) throw new Error('Police.uk returned no available months');
  if (config.demo) return { month, crimes: mockCrimes(routes), uncovered: [], tiles: 0 };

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
      const tw = w + x * dLng, ts = s + y * dLat;
      tiles.set(`${x}:${y}`, [tw, ts, tw + dLng, ts + dLat]);
    }
  }
  const all = [...tiles.values()];
  const tileList = all.slice(0, MAX_TILES);
  const uncovered = all.slice(MAX_TILES); // too many tiles: explicitly uncovered, never silently empty

  const fetchTile = async ([tw, ts, te, tn], depth = 0) => {
    const poly = [[tn, tw], [tn, te], [ts, te], [ts, tw]].map(([la, lo]) => `${la.toFixed(5)},${lo.toFixed(5)}`).join(':');
    try {
      return await fetchJson(`${BASE}/crimes-street/all-crime?poly=${poly}&date=${month}`, { ttlMs: 24 * 3600e3, timeoutMs: 20000 });
    } catch (err) {
      // 503 here usually means "more than 10,000 crimes": split into quarters once.
      if (depth === 0 && err.status === 503) {
        const mx = (tw + te) / 2, my = (ts + tn) / 2;
        const parts = await Promise.all([[tw, ts, mx, my], [mx, ts, te, my], [tw, my, mx, tn], [mx, my, te, tn]].map((b) => fetchTile(b, 1)));
        return parts.flat();
      }
      console.warn('[police] tile failed:', err.message);
      uncovered.push([tw, ts, te, tn]);
      return [];
    }
  };
  const results = await mapLimit(tileList, 3, (t) => fetchTile(t));
  if (uncovered.length === all.length) throw new Error('Police.uk: every crime-data request failed');

  const seen = new Set();
  const crimes = [];
  for (const list of results) {
    for (const c of list) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      const lng = Number(c.location?.longitude);
      const lat = Number(c.location?.latitude);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      crimes.push({ id: c.id, category: c.category, lng, lat, street: c.location.street?.name ?? '' });
    }
  }
  return { month, crimes, uncovered, tiles: all.length };
}
