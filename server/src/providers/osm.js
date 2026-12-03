import { config } from '../config.js';
import { fetchJson } from '../lib/http.js';
import { lineLength, resample } from '../lib/geo.js';
import { mockOsm } from './mock.js';

const HIGHWAY_RE = '^(trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|pedestrian|footway|path|cycleway|steps|track|bridleway|corridor)$';
const AMENITY_RE = '^(restaurant|cafe|pub|bar|fast_food|pharmacy|police|hospital|clinic|fuel|cinema|theatre|nightclub|bank|atm|library|community_centre|toilets)$';

/**
 * Street segments and points of interest within `radius` metres of the routes,
 * using Overpass `around` queries along each route's (simplified) polyline.
 * Returns { ways:[{ id, tags, coords }], pois:[{ id, lng, lat, kind, name, tags }] }.
 */
export async function getOsmNearRoutes(routes, { radius = 40 } = {}) {
  if (config.demo) return mockOsm(routes);

  const lines = routes.map((r) => {
    const len = lineLength(r.coords);
    const pts = resample(r.coords, Math.max(40, len / 120));
    return pts.map(([lng, lat]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join(',');
  });
  const wayClauses = lines.map((l) => `way["highway"~"${HIGHWAY_RE}"](around:${radius},${l});`).join('\n');
  const poiRadius = radius + 30;
  const poiClauses = lines
    .map((l) => `node["amenity"~"${AMENITY_RE}"](around:${poiRadius},${l});node["shop"](around:${poiRadius},${l});`)
    .join('\n');

  const query = `[out:json][timeout:40];
(
${wayClauses}
);
out tags geom;
(
${poiClauses}
);
out tags;`;

  const data = await fetchJson(config.overpassUrl, {
    method: 'POST',
    body: new URLSearchParams({ data: query }).toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeoutMs: 45000,
    ttlMs: 6 * 3600e3,
  });

  const ways = [];
  const pois = [];
  for (const el of data.elements ?? []) {
    if (el.type === 'way' && el.geometry) {
      ways.push({ id: el.id, tags: el.tags ?? {}, coords: el.geometry.map((g) => [g.lon, g.lat]) });
    } else if (el.type === 'node') {
      const t = el.tags ?? {};
      pois.push({ id: el.id, lng: el.lon, lat: el.lat, kind: t.amenity || (t.shop ? 'shop' : 'other'), name: t.name ?? '', tags: t });
    }
  }
  return { ways, pois };
}
