import { config } from '../config.js';
import { fetchJson } from '../lib/http.js';
import { lineLength } from '../lib/geo.js';
import { mockLineStatus, mockTransitRoutes } from './mock.js';

const BASE = 'https://api.tfl.gov.uk';
const RAIL_MODES = 'tube,overground,elizabeth-line,dlr,tram';

function withKey(url) {
  if (!config.tflAppKey) return url;
  return `${url}${url.includes('?') ? '&' : '?'}app_key=${encodeURIComponent(config.tflAppKey)}`;
}

/**
 * Current status of TfL rail lines. Returns only lines with a problem:
 * [{ id, name, mode, severity, description }]
 */
export async function getLineDisruptions() {
  if (config.demo) return mockLineStatus();
  const lines = await fetchJson(withKey(`${BASE}/Line/Mode/${RAIL_MODES}/Status`), { ttlMs: 120e3 });
  const out = [];
  for (const line of lines) {
    for (const s of line.lineStatuses ?? []) {
      if (s.statusSeverity === 10) continue; // 10 = Good Service
      out.push({
        id: line.id,
        name: line.name,
        mode: line.modeName,
        severity: s.statusSeverityDescription,
        description: s.reason || s.statusSeverityDescription,
      });
    }
  }
  return out;
}

/**
 * Public transport journeys from the TfL Journey Planner, normalised to Wayfinder routes.
 * Each route also carries `legs` and `lines` (TfL line ids used).
 */
export async function getTransitRoutes(origin, destination, { max = 4 } = {}) {
  if (config.demo) return mockTransitRoutes([origin.lng, origin.lat], [destination.lng, destination.lat]);
  const from = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`;
  const to = `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;
  const url = withKey(`${BASE}/Journey/JourneyResults/${from}/to/${to}?mode=tube,bus,overground,elizabeth-line,dlr,tram,national-rail,walking&walkingSpeed=Average`);
  const data = await fetchJson(url, { ttlMs: 60e3, timeoutMs: 15000 });
  const journeys = (data.journeys ?? []).slice(0, max);
  if (!journeys.length) throw Object.assign(new Error('TfL found no public transport journey.'), { status: 422 });

  return journeys.map((j, i) => {
    const legs = j.legs.map((leg) => {
      let coords = [];
      try {
        coords = JSON.parse(leg.path?.lineString ?? '[]').map(([lat, lng]) => [lng, lat]);
      } catch {
        /* some legs have no geometry */
      }
      if (coords.length < 2) {
        coords = [
          [leg.departurePoint.lon, leg.departurePoint.lat],
          [leg.arrivalPoint.lon, leg.arrivalPoint.lat],
        ];
      }
      const lineIds = (leg.routeOptions ?? []).map((o) => o.lineIdentifier?.id).filter(Boolean);
      return {
        mode: leg.mode?.id ?? 'walking',
        line: leg.routeOptions?.[0]?.name || null,
        lineIds,
        summary: leg.instruction?.summary ?? '',
        duration: leg.duration * 60,
        coords,
        disruptions: (leg.disruptions ?? []).map((d) => d.description).filter(Boolean).slice(0, 3),
      };
    });
    const coords = legs.flatMap((l) => l.coords);
    return {
      id: `r${i + 1}`,
      mode: 'transit',
      coords,
      distance: lineLength(coords),
      duration: j.duration * 60,
      legs,
      lines: [...new Set(legs.flatMap((l) => l.lineIds))],
      source: 'tfl',
    };
  });
}
