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

const MODES_ALL = 'tube,bus,overground,elizabeth-line,dlr,tram,national-rail,walking';
// TfL's step-free journey planning options.
const STEP_FREE = 'NoSolidStairs,NoEscalators,StepFreeToVehicle,StepFreeToPlatform';

/**
 * Public transport journeys from the TfL Journey Planner, normalised to Wayfinder routes.
 * Each route also carries `legs`, `lines` (TfL line ids used) and `stairs` (stair obstacles
 * TfL reports along the journey).
 */
export async function getTransitRoutes(origin, destination, { max = 4, stepFree = false } = {}) {
  if (config.demo) return mockTransitRoutes([origin.lng, origin.lat], [destination.lng, destination.lat]);
  const from = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`;
  const to = `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;
  const base = `${BASE}/Journey/JourneyResults/${from}/to/${to}?walkingSpeed=Average${stepFree ? `&accessibilityPreference=${STEP_FREE}` : ''}`;
  const query = (modes) => fetchJson(withKey(`${base}&mode=${modes}`), { ttlMs: 60e3, timeoutMs: 20000 }).then((d) => d.journeys ?? []);

  let journeys = await query(MODES_ALL);
  // TfL often returns the same itinerary several times (just different departure
  // times). Keep one per distinct sequence of legs.
  const signature = (j) => j.legs.map((l) => `${l.mode?.id}:${l.routeOptions?.[0]?.lineIdentifier?.id ?? ''}`).join('>');
  const distinct = (list) => {
    const seen = new Set();
    return list.filter((j) => (seen.has(signature(j)) ? false : seen.add(signature(j))));
  };
  journeys = distinct(journeys);
  if (journeys.length < 2) {
    // Ask for a bus-only alternative so the user has a real choice.
    const bus = await query('bus,walking').catch(() => []);
    journeys = distinct([...journeys, ...bus]);
  }
  if (!journeys.length) throw Object.assign(new Error('TfL found no public transport journey.'), { status: 422 });

  return journeys.slice(0, max).map((j, i) => {
    let stairs = 0;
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
      stairs += (leg.obstacles ?? []).filter((o) => o.type === 'STAIRS').length;
      const lineIds = (leg.routeOptions ?? []).map((o) => o.lineIdentifier?.id).filter(Boolean);
      return {
        mode: leg.mode?.id ?? 'walking',
        line: leg.routeOptions?.[0]?.name || null,
        lineIds,
        summary: leg.instruction?.summary ?? '',
        duration: leg.duration * 60,
        coords,
        isDisrupted: Boolean(leg.isDisrupted),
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
      stairs,
      stepFreeRequested: stepFree,
      source: 'tfl',
    };
  });
}
