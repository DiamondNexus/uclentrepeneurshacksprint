import { config, LONDON_BBOX } from '../config.js';
import { fetchJson } from '../lib/http.js';
import { inBbox } from '../lib/geo.js';
import { lookupGazetteer } from './gazetteer.js';

const COORD_RE = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/;

/**
 * Resolve a free-text place (or "lat,lng") to { name, lat, lng, source }.
 * Order: explicit coordinates → Nominatim (biased to London) → offline gazetteer.
 */
export async function geocode(text) {
  if (!text) throw new Error('Missing place name');
  const m = COORD_RE.exec(text);
  if (m) return { name: text.trim(), lat: Number(m[1]), lng: Number(m[2]), source: 'coordinates' };

  if (!config.demo) {
    try {
      const [w, s, e, n] = LONDON_BBOX;
      const url = new URL('/search', config.nominatimUrl);
      url.search = new URLSearchParams({
        q: /london/i.test(text) ? text : `${text}, London`,
        format: 'jsonv2',
        limit: '1',
        countrycodes: 'gb',
        viewbox: `${w},${n},${e},${s}`,
        bounded: '1',
      });
      const [hit] = await fetchJson(url.toString(), { ttlMs: 24 * 3600e3, timeoutMs: 8000 });
      if (hit) {
        return { name: hit.name || hit.display_name.split(',')[0], label: hit.display_name, lat: Number(hit.lat), lng: Number(hit.lon), source: 'nominatim' };
      }
    } catch (err) {
      console.warn(`[geocode] Nominatim failed for "${text}": ${err.message}`);
    }
  }

  const g = lookupGazetteer(text);
  if (g) return g;
  const e = new Error(`Couldn't find "${text}" in London. Try a station, landmark or postcode.`);
  e.status = 422;
  throw e;
}

export function isInLondon({ lng, lat }) {
  return inBbox([lng, lat], LONDON_BBOX);
}
